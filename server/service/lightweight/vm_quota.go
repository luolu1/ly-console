package lightweight

import (
	"fmt"
	"strings"
	"time"

	"ly_console/logger"
	"ly_console/model"
)

func UpdateVMQuotaByName(vmName, trafficMode string, trafficDownGB, trafficUpGB, trafficTotalGB float64,
	bandwidthDownMbps, bandwidthUpMbps, maxPortForwards, maxSnapshots, maxRuntimeHours int, expireAt *time.Time) (*model.LightweightVMQuota, error) {
	
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return nil, fmt.Errorf("虚拟机名称不能为空")
	}
	
	var quota model.LightweightVMQuota
	if err := model.DB.Where("vm_name = ?", vmName).First(&quota).Error; err != nil {
		return nil, fmt.Errorf("未找到虚拟机配额记录: %w", err)
	}
	
	if trafficMode != "" {
		quota.TrafficMode = trafficMode
	}
	quota.TrafficDownGB = trafficDownGB
	quota.TrafficUpGB = trafficUpGB
	quota.TrafficTotalGB = trafficTotalGB
	quota.BandwidthDownMbps = bandwidthDownMbps
	quota.BandwidthUpMbps = bandwidthUpMbps
	quota.MaxPortForwards = maxPortForwards
	quota.MaxSnapshots = maxSnapshots
	quota.MaxRuntimeHours = maxRuntimeHours
	quota.ExpireAt = expireAt
	
	if err := model.DB.Save(&quota).Error; err != nil {
		return nil, fmt.Errorf("保存配额失败: %w", err)
	}
	
	CheckLightweightVMTrafficAfterQuotaUpdate(vmName)
	SyncLightweightVMRuntimeQuotaState(vmName, time.Now())
	if err := ApplyLightweightVMBandwidth(vmName); err != nil {
		logger.App.Warn("应用带宽限制失败", "vm", vmName, "error", err)
	}
	
	var reg model.LightweightVMRegistration
	if err := model.DB.Where("vm_name = ?", vmName).First(&reg).Error; err == nil {
		reg.TrafficMode = quota.TrafficMode
		reg.TrafficDownGB = quota.TrafficDownGB
		reg.TrafficUpGB = quota.TrafficUpGB
		reg.TrafficTotalGB = quota.TrafficTotalGB
		reg.BandwidthDownMbps = quota.BandwidthDownMbps
		reg.BandwidthUpMbps = quota.BandwidthUpMbps
		reg.MaxPortForwards = quota.MaxPortForwards
		reg.MaxSnapshots = quota.MaxSnapshots
		reg.MaxRuntimeHours = quota.MaxRuntimeHours
		reg.ExpireAt = quota.ExpireAt
		model.DB.Save(&reg)
	}
	
	HookRefreshVMCacheByNameAsync(vmName)
	
	logger.App.Info("VM配额已更新并应用", "vm", vmName, "bandwidth_down", bandwidthDownMbps, "bandwidth_up", bandwidthUpMbps)
	
	return &quota, nil
}
