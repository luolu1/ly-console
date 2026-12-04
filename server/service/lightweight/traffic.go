package lightweight

import (
	"fmt"
	"strings"
	"sync"
	"time"

	"ly_console/logger"
	"ly_console/model"
	bw "ly_console/service/bandwidth"
	"ly_console/service/network"
	"ly_console/service/snapshot"
)

func aggregateLightweightVMMonthlyTrafficRaw(vmName string) (downBytes, upBytes int64) {
	vmName = strings.TrimSpace(vmName)
	if vmName == "" || model.DB == nil {
		return 0, 0
	}
	now := time.Now()
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	monthEnd := monthStart.AddDate(0, 1, 0)
	var records []model.VmStatsRecord
	model.DB.Where("vm_name = ? AND recorded_at >= ? AND recorded_at < ?", vmName, monthStart, monthEnd).
		Order("recorded_at ASC").
		Find(&records)
	for i := 1; i < len(records); i++ {
		if delta := records[i].NetRxBytes - records[i-1].NetRxBytes; delta > 0 {
			downBytes += delta
		}
		if delta := records[i].NetTxBytes - records[i-1].NetTxBytes; delta > 0 {
			upBytes += delta
		}
	}
	return downBytes, upBytes
}

func AggregateLightweightVMMonthlyTraffic(vmName string) (downBytes, upBytes int64) {
	rawDown, rawUp := aggregateLightweightVMMonthlyTrafficRaw(vmName)
	var record model.LightweightVMTrafficMonthly
	if err := model.DB.Where("vm_name = ? AND month = ?", strings.TrimSpace(vmName), HookCurrentTrafficMonth()).First(&record).Error; err != nil {
		return rawDown, rawUp
	}
	return HookClampTrafficBytes(rawDown - record.OffsetDown), HookClampTrafficBytes(rawUp - record.OffsetUp)
}

func getOrCreateLightweightVMTrafficMonthly(quota model.LightweightVMQuota, month string) model.LightweightVMTrafficMonthly {
	var record model.LightweightVMTrafficMonthly
	if err := model.DB.Where("vm_name = ? AND month = ?", quota.VMName, month).First(&record).Error; err == nil {
		return record
	}
	return model.LightweightVMTrafficMonthly{
		VMName:   quota.VMName,
		Username: quota.Username,
		Month:    month,
	}
}

func saveLightweightVMTrafficMonthly(record model.LightweightVMTrafficMonthly) error {
	if record.ID == 0 {
		return model.DB.Create(&record).Error
	}
	return model.DB.Save(&record).Error
}

func IsLightweightVMTrafficLimited(vmName string) (downLimited, upLimited bool) {
	if model.DB == nil || strings.TrimSpace(vmName) == "" {
		return false, false
	}
	var record model.LightweightVMTrafficMonthly
	if err := model.DB.Where("vm_name = ? AND month = ?", strings.TrimSpace(vmName), HookCurrentTrafficMonth()).First(&record).Error; err != nil {
		return false, false
	}
	return record.IsLimitedDown, record.IsLimitedUp
}

// evaluateLightweightVMTrafficLimit 按流量模式判断超限方向：单向模式各方向独立判断，双向总量模式合计超限后两个方向同时限速。
func evaluateLightweightVMTrafficLimit(quota model.LightweightVMQuota, effectiveDown, effectiveUp int64) (downLimited, upLimited bool) {
	if NormalizeLightweightTrafficMode(quota.TrafficMode) == LightweightTrafficModeTotal {
		limited := quota.TrafficTotalGB > 0 && float64(effectiveDown+effectiveUp) >= HookTrafficQuotaBytes(quota.TrafficTotalGB)
		return limited, limited
	}
	downLimited = quota.TrafficDownGB > 0 && float64(effectiveDown) >= HookTrafficQuotaBytes(quota.TrafficDownGB)
	upLimited = quota.TrafficUpGB > 0 && float64(effectiveUp) >= HookTrafficQuotaBytes(quota.TrafficUpGB)
	return downLimited, upLimited
}

func ApplyLightweightVMBandwidth(vmName string) error {
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", strings.TrimSpace(vmName)).First(&quota).Error; err != nil {
		return nil
	}
	downMbps := quota.BandwidthDownMbps
	upMbps := quota.BandwidthUpMbps
	downLimited, upLimited := IsLightweightVMTrafficLimited(quota.VMName)
	penaltyMbps := lightweightTrafficPenaltyMbps()
	if downLimited {
		downMbps = penaltyMbps
	}
	if upLimited {
		upMbps = penaltyMbps
	}
	if downMbps <= 0 && upMbps <= 0 {
		return HookClearVMBandwidth(quota.VMName)
	}
	downKB := bw.MbpsToKBps(downMbps)
	upKB := bw.MbpsToKBps(upMbps)
	return HookApplyVMNICBandwidth(quota.VMName, downKB, downKB, downKB*30, upKB, upKB, upKB*30)
}

func CheckAndApplyLightweightVMTrafficLimit(quota model.LightweightVMQuota) {
	if quota.VMName == "" || model.DB == nil {
		return
	}
	if maybeAdvanceTrafficResetCycle(&quota, time.Now()) {
		CheckLightweightVMTrafficAfterQuotaUpdate(quota.VMName)
		return
	}
	rawDown, rawUp := aggregateLightweightVMMonthlyTrafficRaw(quota.VMName)
	record := getOrCreateLightweightVMTrafficMonthly(quota, HookCurrentTrafficMonth())
	effectiveDown := HookClampTrafficBytes(rawDown - record.OffsetDown)
	effectiveUp := HookClampTrafficBytes(rawUp - record.OffsetUp)
	record.Username = quota.Username
	record.TrafficDown = effectiveDown
	record.TrafficUp = effectiveUp

	downLimited, upLimited := evaluateLightweightVMTrafficLimit(quota, effectiveDown, effectiveUp)
	changed := record.IsLimitedDown != downLimited || record.IsLimitedUp != upLimited
	record.IsLimitedDown = downLimited
	record.IsLimitedUp = upLimited
	if err := saveLightweightVMTrafficMonthly(record); err != nil {
		logger.App.Warn("保存 VM 月流量失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
		return
	}
	if changed {
		if err := ApplyLightweightVMBandwidth(quota.VMName); err != nil {
			logger.App.Warn("应用 VM 限速状态失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
		}
	}
	if (downLimited || upLimited) && changed {
		logger.App.Warn("VM 本月流量超限，已按超限方向强制限速",
			"component", "轻量云流量配额",
			"vm", quota.VMName,
			"penalty_mbps", lightweightTrafficPenaltyMbps(),
			"traffic_mode", NormalizeLightweightTrafficMode(quota.TrafficMode),
			"total_quota_gb", quota.TrafficTotalGB,
			"down", HookFormatTrafficBytes(effectiveDown),
			"down_quota_gb", quota.TrafficDownGB,
			"up", HookFormatTrafficBytes(effectiveUp),
			"up_quota_gb", quota.TrafficUpGB)
	}
}

func CheckAllLightweightVMTrafficQuota() {
	if model.DB == nil {
		return
	}
	var quotas []model.LightweightVMQuota
	model.DB.Find(&quotas)
	activeVMs, activeErr := HookGetRuntimeActiveVMSetFromHost()
	if activeErr != nil {
		logger.App.Warn("获取运行中虚拟机列表失败，本轮跳过流量停机强制", "component", "轻量云流量配额", "error", activeErr)
	}
	now := time.Now()
	for i := range quotas {
		CheckAndApplyLightweightVMTrafficLimit(quotas[i])
		if activeErr == nil {
			active := isRuntimeVMActive(quotas[i].VMName, activeVMs)
			// 带宽周期校准：运行中的配额 VM 每轮重应用带宽，避免漏配或被其它流程清除
			if active {
				if bwErr := ApplyLightweightVMBandwidth(quotas[i].VMName); bwErr != nil {
					logger.App.Warn("巡检时应用 VM 带宽失败", "component", "轻量云流量配额", "vm", quotas[i].VMName, "error", bwErr)
				}
			}
			maybeEnforceLightweightVMViolation(&quotas[i], active, now)
		}
	}
}

func CheckLightweightVMTrafficAfterQuotaUpdate(vmName string) {
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", strings.TrimSpace(vmName)).First(&quota).Error; err != nil {
		return
	}
	rawDown, rawUp := aggregateLightweightVMMonthlyTrafficRaw(quota.VMName)
	record := getOrCreateLightweightVMTrafficMonthly(quota, HookCurrentTrafficMonth())
	effectiveDown := HookClampTrafficBytes(rawDown - record.OffsetDown)
	effectiveUp := HookClampTrafficBytes(rawUp - record.OffsetUp)
	record.Username = quota.Username
	record.TrafficDown = effectiveDown
	record.TrafficUp = effectiveUp
	if !record.IsLimitedDown && !record.IsLimitedUp {
		if err := saveLightweightVMTrafficMonthly(record); err != nil {
			logger.App.Warn("轻量VM流量月度记录失败", "vm", quota.VMName, "error", err)
		}
		if err := ApplyLightweightVMBandwidth(quota.VMName); err != nil {
			logger.App.Warn("轻量VM带宽应用失败", "vm", quota.VMName, "error", err)
		}
		return
	}
	downLimited, upLimited := evaluateLightweightVMTrafficLimit(quota, effectiveDown, effectiveUp)
	record.IsLimitedDown = downLimited
	record.IsLimitedUp = upLimited
	if err := saveLightweightVMTrafficMonthly(record); err != nil {
		logger.App.Warn("保存 VM 配额调整状态失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
		return
	}
	if violated, _ := analyzeLightweightVMViolation(&quota, time.Now()); !violated {
		releaseLightweightViolationEnforcement(quota.VMName)
	}
	if err := ApplyLightweightVMBandwidth(quota.VMName); err != nil {
		logger.App.Warn("配额调整后应用 VM 带宽失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
	}
}

func ResetAllLightweightVMTraffic() {
	if model.DB == nil {
		return
	}
	lastMonth := time.Now().AddDate(0, -1, 0).Format("2006-01")
	var records []model.LightweightVMTrafficMonthly
	model.DB.Where("month = ? AND (is_limited_down = ? OR is_limited_up = ?)", lastMonth, true, true).Find(&records)
	for _, record := range records {
		if err := ApplyLightweightVMBandwidth(record.VMName); err != nil {
			logger.App.Warn("月重置后恢复 VM 带宽失败", "component", "轻量云流量配额", "vm", record.VMName, "error", err)
		}
	}
	cleanupMonth := time.Now().AddDate(0, -12, 0).Format("2006-01")
	model.DB.Where("month < ?", cleanupMonth).Delete(&model.LightweightVMTrafficMonthly{})
}

func GetLightweightVMPortForwardUsage(vmName string) int {
	rules, err := network.ListLivePortForwardsFromIPTables()
	if err != nil {
		return 0
	}
	count := 0
	for _, rule := range rules {
		if strings.TrimSpace(rule.VMName) == strings.TrimSpace(vmName) {
			count++
		}
	}
	return count
}

func CheckLightweightVMPortForwardQuota(username, vmName string, delta int) error {
	if delta <= 0 {
		return nil
	}
	var quota model.LightweightVMQuota
	if err := model.DB.Where("username = ? AND vm_name = ?", strings.TrimSpace(username), strings.TrimSpace(vmName)).First(&quota).Error; err != nil {
		return fmt.Errorf("当前轻量云服务器未配置端口转发配额")
	}
	if quota.MaxPortForwards <= 0 {
		return nil
	}
	used := GetLightweightVMPortForwardUsage(vmName)
	if used+delta > quota.MaxPortForwards {
		return fmt.Errorf("当前服务器端口转发数量超出配额限制（已用 %d / 上限 %d）", used, quota.MaxPortForwards)
	}
	return nil
}

func CheckLightweightVMSnapshotQuota(username, vmName string, delta int) error {
	if delta <= 0 {
		return nil
	}
	var quota model.LightweightVMQuota
	if err := model.DB.Where("username = ? AND vm_name = ?", strings.TrimSpace(username), strings.TrimSpace(vmName)).First(&quota).Error; err != nil {
		return fmt.Errorf("当前服务器未配置快照配额")
	}
	if quota.MaxSnapshots <= 0 {
		return nil
	}
	used := snapshot.CountVMSnapshots(vmName)
	if used+delta > quota.MaxSnapshots {
		return fmt.Errorf("当前服务器快照数量超出配额限制（已用 %d / 上限 %d）", used, quota.MaxSnapshots)
	}
	return nil
}

// ==================== 按开通时间的流量周期重置 ====================

func lightweightTrafficAnchor(quota *model.LightweightVMQuota) time.Time {
	if quota.ProvisionedAt != nil {
		return *quota.ProvisionedAt
	}
	if !quota.CreatedAt.IsZero() {
		return quota.CreatedAt
	}
	return time.Now()
}

// maybeAdvanceTrafficResetCycle 按开通时间（周年点）自动重置流量：到点后把当月基线偏移
// 设为当前原始计数，实现"每个开通月重置一次"；错过的周期直接前滚到最近一个已到期的周年点。
func maybeAdvanceTrafficResetCycle(quota *model.LightweightVMQuota, now time.Time) bool {
	if quota == nil || quota.VMName == "" || model.DB == nil {
		return false
	}
	last := lightweightTrafficAnchor(quota)
	if quota.TrafficResetAt != nil {
		last = *quota.TrafficResetAt
	}
	due := last.AddDate(0, 1, 0)
	if now.Before(due) {
		return false
	}
	for next := due.AddDate(0, 1, 0); !next.After(now); next = due.AddDate(0, 1, 0) {
		due = next
	}
	resetLightweightTrafficBaseline(*quota)
	if err := model.DB.Model(&model.LightweightVMQuota{}).Where("id = ?", quota.ID).Update("traffic_reset_at", due).Error; err != nil {
		logger.App.Warn("记录流量重置周期失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
	} else {
		quota.TrafficResetAt = &due
	}
	logger.App.Info("VM 流量已按开通时间周期自动重置", "component", "轻量云流量配额", "vm", quota.VMName, "cycle_start", due.Format(time.DateTime))
	return true
}

func resetLightweightTrafficBaseline(quota model.LightweightVMQuota) {
	rawDown, rawUp := aggregateLightweightVMMonthlyTrafficRaw(quota.VMName)
	record := getOrCreateLightweightVMTrafficMonthly(quota, HookCurrentTrafficMonth())
	record.Username = quota.Username
	record.OffsetDown = rawDown
	record.OffsetUp = rawUp
	record.TrafficDown = 0
	record.TrafficUp = 0
	record.IsLimitedDown = false
	record.IsLimitedUp = false
	if err := saveLightweightVMTrafficMonthly(record); err != nil {
		logger.App.Warn("重置 VM 流量基线失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
		return
	}
	if err := ApplyLightweightVMBandwidth(quota.VMName); err != nil {
		logger.App.Warn("重置流量后恢复 VM 带宽失败", "component", "轻量云流量配额", "vm", quota.VMName, "error", err)
	}
	releaseLightweightViolationEnforcement(quota.VMName)
}

// ResetLightweightVMTraffic 管理员手动重置单台 VM 的本期流量。
func ResetLightweightVMTraffic(vmName string) error {
	vmName = strings.TrimSpace(vmName)
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", vmName).First(&quota).Error; err != nil {
		return fmt.Errorf("轻量云 VM 配额不存在: %w", err)
	}
	resetLightweightTrafficBaseline(quota)
	return nil
}

// ==================== 流量 / 到期 停机断网强制 ====================

// analyzeLightweightVMViolation 返回 VM 是否处于"停机断网"强制状态及原因（到期优先）。
func analyzeLightweightVMViolation(quota *model.LightweightVMQuota, now time.Time) (bool, string) {
	if quota == nil {
		return false, ""
	}
	if quota.ExpireAt != nil && now.After(*quota.ExpireAt) {
		return true, fmt.Sprintf("轻量云服务器已于 %s 到期，已停机断网，请联系管理员续期或调整到期时间后使用", quota.ExpireAt.Format("2006-01-02 15:04"))
	}
	downLimited, upLimited := IsLightweightVMTrafficLimited(quota.VMName)
	if downLimited || upLimited {
		return true, "本月网络流量已达配额上限，已停机断网，请联系管理员增加或重置流量后使用"
	}
	return false, ""
}

var lightweightViolationEnforcementState = struct {
	sync.Mutex
	vms map[string]bool
}{vms: make(map[string]bool)}

func markLightweightViolationEnforcement(vmName string) bool {
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return false
	}
	lightweightViolationEnforcementState.Lock()
	defer lightweightViolationEnforcementState.Unlock()
	if lightweightViolationEnforcementState.vms[vmName] {
		return false
	}
	lightweightViolationEnforcementState.vms[vmName] = true
	return true
}

func releaseLightweightViolationEnforcement(vmName string) {
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return
	}
	lightweightViolationEnforcementState.Lock()
	delete(lightweightViolationEnforcementState.vms, vmName)
	lightweightViolationEnforcementState.Unlock()
}

// maybeEnforceLightweightVMViolation 对处于到期/流量超限状态的 VM 执行暂停：
// 关机 + 锁定（仅管理员可操作）+ 收回用户访问权限；违规解除后自动恢复。
func maybeEnforceLightweightVMViolation(quota *model.LightweightVMQuota, active bool, now time.Time) {
	if quota == nil || quota.VMName == "" {
		return
	}
	violated, reason := analyzeLightweightVMViolation(quota, now)
	if !violated {
		releaseLightweightViolationEnforcement(quota.VMName)
		resumeLightweightVMIfPausedByQuota(quota)
		return
	}
	if !active {
		return
	}
	if !markLightweightViolationEnforcement(quota.VMName) {
		return
	}
	go pauseLightweightVM(quota, reason)
}

// PauseLightweightVM 暂停轻量云 VM（管理员手动暂停或配额强制共用）。
func PauseLightweightVM(vmName, reason string) error {
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", strings.TrimSpace(vmName)).First(&quota).Error; err != nil {
		return fmt.Errorf("轻量云 VM 配额不存在: %w", err)
	}
	return pauseLightweightVM(&quota, reason)
}

func pauseLightweightVM(quota *model.LightweightVMQuota, reason string) error {
	vmName := strings.TrimSpace(quota.VMName)
	if vmName == "" {
		return nil
	}
	if err := HookShutdownVM(vmName); err != nil {
		logger.App.Warn("暂停时关机失败（可能已关机）", "component", "轻量云暂停", "vm", vmName, "error", err)
	}
	if err := model.UpsertVMLock(vmName, true, "system"); err != nil {
		releaseLightweightViolationEnforcement(vmName)
		return err
	}
	if err := model.DB.Model(&model.VMLock{}).Where("vm_name = ?", vmName).Update("reason", reason).Error; err != nil {
		releaseLightweightViolationEnforcement(vmName)
		return err
	}
	logger.App.Info("VM 已暂停（配额限制），用户仍可见但无法操作", "component", "轻量云暂停", "vm", vmName, "reason", reason)
	return nil
}

// resumeLightweightVMIfPausedByQuota 配额违规解除后自动恢复被暂停的 VM。
func resumeLightweightVMIfPausedByQuota(quota *model.LightweightVMQuota) {
	lock := model.GetVMLockOrNil(quota.VMName)
	if lock == nil || !lock.Locked || !strings.HasPrefix(strings.TrimSpace(lock.Reason), "quota_") {
		return
	}
	if err := model.UpsertVMLock(quota.VMName, false, "system"); err != nil {
		return
	}
	model.DB.Model(&model.VMLock{}).Where("vm_name = ?", quota.VMName).Update("reason", "")
	logger.App.Info("配额已恢复，VM 自动解除暂停", "component", "轻量云暂停", "vm", quota.VMName)
}

// CheckLightweightVMPortForwardQuotaByVM 按 VM 配额校验端口转发数量（管理员/用户一致）；
// 未配置配额或上限为 0 的 VM 不限制。
func CheckLightweightVMPortForwardQuotaByVM(vmName string, delta int) error {
	if delta <= 0 {
		return nil
	}
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return nil
	}
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", vmName).First(&quota).Error; err != nil {
		return nil
	}
	if quota.MaxPortForwards <= 0 {
		return nil
	}
	used := GetLightweightVMPortForwardUsage(vmName)
	if used+delta > quota.MaxPortForwards {
		return fmt.Errorf("当前服务器端口转发数量超出配额限制（已用 %d / 上限 %d）", used, quota.MaxPortForwards)
	}
	return nil
}

// ResumeLightweightVM 管理员恢复被暂停的轻量云 VM（解除锁定并恢复用户访问权限）。
func ResumeLightweightVM(vmName string) error {
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", strings.TrimSpace(vmName)).First(&quota).Error; err != nil {
		return fmt.Errorf("轻量云 VM 配额不存在: %w", err)
	}
	if err := model.UpsertVMLock(quota.VMName, false, "system"); err != nil {
		return err
	}
	model.DB.Model(&model.VMLock{}).Where("vm_name = ?", quota.VMName).Update("reason", "")
	return nil
}
