package user

import (
	"fmt"
	"strings"

	"gorm.io/gorm"

	"ly_console/logger"
	"ly_console/model"
)

// AssignVMsToUser 分配虚拟机给用户
func AssignVMsToUser(username string, vmNames []string) error {
	return AssignVMsToUserWithQuotas(username, vmNames, nil)
}

func AssignVMsToUserWithQuotas(username string, vmNames []string, lightweightQuotas []LightweightVMQuotaRequest) error {
	var user model.User
	if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
		return fmt.Errorf("用户不存在: %w", err)
	}

	vmNames = normalizeVMNames(vmNames)

	if err := writeUserVMAccessList(username, vmNames); err != nil {
		return err
	}
	if err := removeVMFromOtherUsers(username, vmNames); err != nil {
		return err
	}

	if err := regeneratePolkitRules(); err != nil {
		return err
	}
	defer HookSyncVMCacheOwnersForAssignment(username, vmNames)

	if !HookIsLightweightCloudType(user.CloudType) {
		for _, vmName := range vmNames {
			if HookIsLightweightCloudVM(vmName) {
				HookCleanupVMVPCBinding(vmName)
				HookCleanupLightweightVMResources(vmName)
				deleteLightweightVMQuotaIfNotRecycled(vmName)
			}
		}
		return nil
	}

	quotaByVM := make(map[string]LightweightVMQuotaRequest)
	for _, req := range lightweightQuotas {
		req = HookNormalizeLightweightVMQuotaRequest(req)
		if req.VMName != "" {
			quotaByVM[req.VMName] = req
		}
	}
	vmSet := make(map[string]bool)
	for _, vmName := range vmNames {
		vmSet[vmName] = true
		// 已有配额记录说明 VM 已按配置模板设置过配额：授权仅建立绑定关系，绝不重置原配额
		var existingQuota model.LightweightVMQuota
		if err := model.DB.Where("vm_name = ?", vmName).First(&existingQuota).Error; err == nil {
			if err := transferLightweightVMOwnership(vmName, existingQuota.Username, username); err != nil {
				return err
			}
			existingQuota.Username = username
			if err := HookEnsureLightweightVMNetwork(username, vmName); err != nil {
				return err
			}
			if err := HookEnsureLightweightVMRegistration(username, vmName, &existingQuota); err != nil {
				return fmt.Errorf("创建注册记录失败: %w", err)
			}
			continue
		}
		req, ok := quotaByVM[vmName]
		if !ok {
			req = HookDefaultLightweightVMQuota(vmName)
		}
		req.VMName = vmName
		quota, err := HookUpsertLightweightVMQuota(username, req)
		if err != nil {
			return err
		}
		if err := HookEnsureLightweightVMNetwork(username, vmName); err != nil {
			return err
		}

		// 创建或更新注册记录（status=active表示已开通）
		if err := HookEnsureLightweightVMRegistration(username, vmName, quota); err != nil {
			return fmt.Errorf("创建注册记录失败: %w", err)
		}
	}

	var existing []model.LightweightVMQuota
	model.DB.Where("username = ?", username).Find(&existing)
	for _, quota := range existing {
		if vmSet[quota.VMName] {
			continue
		}
		releaseStaleLightweightVMQuota(username, quota.VMName)
	}
	return nil
}

// releaseStaleLightweightVMQuota 收回用户名下已不在授权清单中的 VM 配额。
func releaseStaleLightweightVMQuota(username, vmName string) {
	if owner := FindVMOwner(vmName); owner != "" && owner != username {
		if err := transferLightweightVMOwnership(vmName, username, owner); err != nil {
			logger.App.Warn("转移遗留轻量云 VM 归属失败", "vm", vmName, "owner", owner, "error", err)
		}
		deleteLightweightVMQuotaIfNotRecycled(vmName)
		return
	}
	HookCleanupLightweightVMResources(vmName)
	deleteLightweightVMQuotaIfNotRecycled(vmName)
}

func normalizeVMNames(vmNames []string) []string {
	seen := make(map[string]struct{}, len(vmNames))
	result := make([]string, 0, len(vmNames))
	for _, vmName := range vmNames {
		vmName = strings.TrimSpace(vmName)
		if vmName == "" {
			continue
		}
		if _, exists := seen[vmName]; exists {
			continue
		}
		seen[vmName] = struct{}{}
		result = append(result, vmName)
	}
	return result
}

// transferLightweightVMOwnership 把单 VM 配额、注册记录与月度流量记录的归属
// 从旧用户迁移到新用户；回收站中的配额保持不变。
func transferLightweightVMOwnership(vmName, fromUsername, toUsername string) error {
	vmName = strings.TrimSpace(vmName)
	toUsername = strings.TrimSpace(toUsername)
	if vmName == "" || toUsername == "" || strings.TrimSpace(fromUsername) == toUsername {
		return nil
	}
	err := model.DB.Transaction(func(tx *gorm.DB) error {
		updates := map[string]interface{}{"username": toUsername}
		for _, target := range []interface{}{
			&model.LightweightVMQuota{},
			&model.LightweightVMRegistration{},
			&model.LightweightVMTrafficMonthly{},
		} {
			if err := tx.Model(target).Where("vm_name = ?", vmName).Updates(updates).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("转移轻量云 VM 归属失败: %w", err)
	}
	logger.App.Info("轻量云 VM 归属已转移", "vm", vmName, "from", fromUsername, "to", toUsername)
	return nil
}

// deleteLightweightVMQuotaIfNotRecycled 删除不再属于轻量云的 VM 配额。
// 回收站恢复流程依赖配额记录重建注册信息，因此存在回收站记录时保留。
func deleteLightweightVMQuotaIfNotRecycled(vmName string) {
	vmName = strings.TrimSpace(vmName)
	if vmName == "" {
		return
	}
	if model.HasActiveVMRecycleItem(vmName) {
		return
	}
	if err := model.DB.Where("vm_name = ?", vmName).Delete(&model.LightweightVMQuota{}).Error; err != nil {
		logger.App.Warn("清理轻量云 VM 配额失败", "vm", vmName, "error", err)
	}
}
