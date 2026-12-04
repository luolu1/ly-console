package service

import (
	"fmt"
	"strings"
	"sync"
	"time"

	"ly_console/config"
	"ly_console/logger"
	"ly_console/model"
	"ly_console/taskqueue"
	"ly_console/utils"
)

const pausedVMRetentionKey = "paused_vm_retention_sweep"

var pausedVMRetentionOnce sync.Once

// StartPausedVMRetentionSweeper 启动暂停策略调度器：因配额暂停的 VM 超过保留天数后永久删除。
func StartPausedVMRetentionSweeper() {
	RegisterScheduler(SchedulerDefinition{
		Key:         pausedVMRetentionKey,
		Name:        "暂停虚拟机到期清理",
		Group:       "虚拟机维护",
		Description: "因配额限制被暂停的虚拟机超过保留天数后永久删除并清理磁盘（保留天数在系统设置-调度事件中调整，0 = 不自动删除）",
		Enabled: func() bool {
			return config.GlobalConfig != nil && config.GlobalConfig.PausedVMRetentionDays > 0
		},
	})
	pausedVMRetentionOnce.Do(func() {
		go func() {
			defer utils.RecoverAndLog("paused-vm-retention-sweeper")
			for {
				if config.GlobalConfig != nil && config.GlobalConfig.PausedVMRetentionDays > 0 {
					if _, err := RunPausedVMRetentionSweep("定时检查"); err != nil {
						logger.App.Warn("暂停虚拟机到期清理失败", "error", err)
					}
				}
				time.Sleep(30 * time.Minute)
			}
		}()
	})
}

// SweepExpiredPausedVMs 为超过保留天数的暂停 VM 提交永久删除任务，返回提交数量。
func SweepExpiredPausedVMs(createdBy string) (int, error) {
	retentionDays := 7
	if config.GlobalConfig != nil {
		retentionDays = config.GlobalConfig.PausedVMRetentionDays
	}
	if retentionDays <= 0 {
		return 0, nil
	}
	deadline := time.Now().AddDate(0, 0, -retentionDays)
	var locks []model.VMLock
	if err := model.DB.Where("locked = ? AND reason LIKE ? AND locked_at <= ?", true, "quota_%", deadline).Find(&locks).Error; err != nil {
		return 0, err
	}
	submitted := 0
	for _, lock := range locks {
		vmName := strings.TrimSpace(lock.VMName)
		if vmName == "" {
			continue
		}
		if taskqueue.HasActiveTask(model.TaskTypeDelete, func(raw string) bool {
			return strings.Contains(raw, fmt.Sprintf("\"%s\"", vmName))
		}) {
			continue
		}
		if _, err := taskqueue.SubmitWithStruct(model.TaskTypeDelete, map[string]interface{}{
			"name":           vmName,
			"skip_recycle":   true,
			"source":         "paused_retention",
			"expired_delete": true,
		}, createdBy); err != nil {
			logger.App.Warn("提交暂停到期删除任务失败", "vm", vmName, "error", err)
			continue
		}
		logger.App.Info("暂停超过保留期的 VM 已提交永久删除", "component", "暂停策略", "vm", vmName, "retention_days", retentionDays)
		submitted++
	}
	return submitted, nil
}

// RunPausedVMRetentionSweep 执行一次清理并记录调度事件。
func RunPausedVMRetentionSweep(triggerReason string) (string, error) {
	if triggerReason == "" {
		triggerReason = "暂停虚拟机到期清理"
	}
	event, _ := StartSchedulerEvent(SchedulerEventStartInput{
		SchedulerKey:   pausedVMRetentionKey,
		SchedulerName:  "暂停虚拟机到期清理",
		SchedulerGroup: "虚拟机维护",
		TriggerReason:  triggerReason,
	})
	n, err := SweepExpiredPausedVMs("system:scheduler")
	message := fmt.Sprintf("提交暂停到期删除任务 %d 个", n)
	if event != nil {
		if err != nil {
			_ = FinishSchedulerEventFailed(event, err.Error())
			return "", err
		}
		_ = FinishSchedulerEventSuccess(event, message)
	}
	return message, nil
}
