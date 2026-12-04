package vm

import (
	"strings"

	"ly_console/model"
)

// LockVM 锁定虚拟机
func LockVM(vmName, username string) error {
	return model.UpsertVMLock(vmName, true, username)
}

// UnlockVM 解锁虚拟机
func UnlockVM(vmName, username string) error {
	return model.UpsertVMLock(vmName, false, username)
}

// IsVMLocked 检查虚拟机是否已锁定
func IsVMLocked(vmName string) bool {
	lock := model.GetVMLockOrNil(vmName)
	return lock != nil && lock.Locked
}

// GetVMLockInfo 获取虚拟机锁定详情
func GetVMLockInfo(vmName string) *model.VMLock {
	return model.GetVMLockOrNil(vmName)
}

// PauseVM 暂停虚拟机：优雅关机（失败则强制断电），并锁定为仅管理员可操作。
func PauseVM(vmName, operator, reason string) error {
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return nil
	}
	if err := ShutdownVM(vmName); err != nil {
		_ = DestroyVM(vmName)
	}
	if err := model.UpsertVMLock(vmName, true, operator); err != nil {
		return err
	}
	return model.DB.Model(&model.VMLock{}).Where("vm_name = ?", vmName).Update("reason", reason).Error
}

// ResumePausedVM 恢复被暂停的虚拟机（解除锁定与暂停标记）。
func ResumePausedVM(vmName, operator string) error {
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return nil
	}
	if err := model.UpsertVMLock(vmName, false, operator); err != nil {
		return err
	}
	return model.DB.Model(&model.VMLock{}).Where("vm_name = ?", vmName).Update("reason", "").Error
}

// GetVMLockReason 返回虚拟机的暂停/锁定原因（空表示未暂停或无原因）。
func GetVMLockReason(vmName string) string {
	lock := model.GetVMLockOrNil(vmName)
	if lock == nil || !lock.Locked {
		return ""
	}
	return strings.TrimSpace(lock.Reason)
}
