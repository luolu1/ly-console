package service

import (
	"fmt"
	"strings"
	"sync"
	"time"

	"ly_console/logger"
	"ly_console/model"
	"ly_console/utils"
)

const lightweightVMExpiryKey = "lightweight_vm_expiry_check"

var lightweightVMExpiryOnce sync.Once

func StartLightweightVMExpiryChecker() {
	RegisterScheduler(SchedulerDefinition{
		Key:         lightweightVMExpiryKey,
		Name:        "轻量云 VM 到期检查",
		Group:       "虚拟机维护",
		Description: "每 10 分钟检查轻量云 VM 授权到期时间，到期自动暂停（关机+仅管理员可操作）",
		Enabled:     func() bool { return true },
	})
	lightweightVMExpiryOnce.Do(func() {
		go func() {
			defer utils.RecoverAndLog("lightweight-vm-expiry-checker")
			for {
				if _, err := RunLightweightVMExpiryCheck("定时检查"); err != nil {
					logger.App.Warn("轻量云 VM 到期检查失败", "error", err)
				}
				time.Sleep(10 * time.Minute)
			}
		}()
	})
}

func RunLightweightVMExpiryCheck(triggerReason string) (string, error) {
	if triggerReason == "" {
		triggerReason = "轻量云 VM 到期检查"
	}
	event, _ := StartSchedulerEvent(SchedulerEventStartInput{
		SchedulerKey:   lightweightVMExpiryKey,
		SchedulerName:  "轻量云 VM 到期检查",
		SchedulerGroup: "虚拟机维护",
		TriggerReason:  triggerReason,
	})
	n, err := SweepExpiredLightweightVMs("system:scheduler")
	if event != nil {
		if err != nil {
			_ = FinishSchedulerEventFailed(event, err.Error())
			return "", err
		}
		_ = FinishSchedulerEventSuccess(event, fmt.Sprintf("提交到期删除任务 %d 个", n))
	}
	return fmt.Sprintf("提交到期删除任务 %d 个", n), nil
}

func SweepExpiredLightweightVMs(createdBy string) (int, error) {
	var quotas []model.LightweightVMQuota
	if err := model.DB.Where("expire_at IS NOT NULL AND expire_at <= ?", time.Now()).Find(&quotas).Error; err != nil {
		return 0, err
	}
	paused := 0
	for _, quota := range quotas {
		lock := model.GetVMLockOrNil(quota.VMName)
		if lock != nil && lock.Locked && strings.HasPrefix(strings.TrimSpace(lock.Reason), "quota_") {
			continue
		}
		if err := PauseLightweightVM(quota.VMName, "quota_expired"); err != nil {
			logger.App.Warn("到期 VM 暂停失败", "vm", quota.VMName, "error", err)
			continue
		}
		paused++
	}
	return paused, nil
}
