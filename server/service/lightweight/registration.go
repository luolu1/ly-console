package lightweight

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"

	"ly_console/logger"
	"ly_console/model"
	"ly_console/service/arch"
	clonepkg "ly_console/service/clone"
	qtpl "ly_console/service/quota_template"
	"ly_console/service/storage/disk"
	"ly_console/service/vm_xml"
)

const (
	LightweightVMRegistrationStatusPending      = "pending"
	LightweightVMRegistrationStatusProvisioning = "provisioning"
	LightweightVMRegistrationStatusActive       = "active"
	LightweightVMRegistrationStatusFailed       = "failed"
)

var lightweightVMNameRegexp = regexp.MustCompile(`^[a-zA-Z0-9]+$`)

func createJSONText(value interface{}) (string, error) {
	if value == nil {
		return "", nil
	}
	data, err := json.Marshal(value)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func parseJSONText(raw string, value interface{}) error {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	return json.Unmarshal([]byte(raw), value)
}

func NormalizeVMNicModel(value string) string {
	var normalized string
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "e1000e":
		normalized = "e1000e"
	case "rtl8139":
		normalized = "rtl8139"
	default:
		normalized = "virtio"
	}
	// ARM 架构只支持 virtio 网卡，降级 e1000e/rtl8139
	if arch.DetectHostArch() == arch.ArchAarch64 {
		switch normalized {
		case "e1000e", "rtl8139":
			return "virtio"
		}
	}
	return normalized
}

// memoryMBToGB 把 MB 内存换算为注册记录使用的 GB 内存。
// LightweightVMRegistration.RAM 与 CloneParams.RAM 的单位都是 GB，
// 而模板 ram_mb、VMCache.MemoryMB 的单位是 MB，两者不可直接赋值。
// 采用向上取整，保证开通出的虚拟机内存不低于模板配置。
func memoryMBToGB(memoryMB int) int {
	if memoryMB <= 0 {
		return 0
	}
	gb := memoryMB / 1024
	if memoryMB%1024 != 0 {
		gb++
	}
	return gb
}

// EnsureLightweightVMRegistration 确保已分配VM存在注册记录（用于分配已有VM或恢复VM场景）
func EnsureLightweightVMRegistration(username, vmName string, quota *model.LightweightVMQuota) error {
	if quota == nil {
		var q model.LightweightVMQuota
		if err := model.DB.Where("vm_name = ?", vmName).First(&q).Error; err != nil {
			return fmt.Errorf("未找到VM配额记录: %w", err)
		}
		quota = &q
	}

	var existingReg model.LightweightVMRegistration
	if err := model.DB.Where("vm_name = ?", vmName).First(&existingReg).Error; err == nil {
		if existingReg.Username != username {
			if err := model.DB.Model(&existingReg).Update("username", username).Error; err != nil {
				return fmt.Errorf("更新注册记录归属失败: %w", err)
			}
			logger.App.Info("轻量云VM注册记录归属已转移", "vm", vmName, "from", existingReg.Username, "to", username)
		}
		return nil
	}

	var cache model.VMCache
	if err := model.DB.Where("name = ?", vmName).First(&cache).Error; err != nil {
		return fmt.Errorf("未找到VM缓存记录: %w", err)
	}

	now := time.Now()
	registration := model.LightweightVMRegistration{
		Username:          username,
		VMName:            vmName,
		Template:          cache.Template,
		VCPU:              cache.VCPU,
		RAM:               memoryMBToGB(cache.MemoryMB),
		Status:            LightweightVMRegistrationStatusActive,
		TrafficMode:       quota.TrafficMode,
		TrafficDownGB:     quota.TrafficDownGB,
		TrafficUpGB:       quota.TrafficUpGB,
		TrafficTotalGB:    quota.TrafficTotalGB,
		BandwidthDownMbps: quota.BandwidthDownMbps,
		BandwidthUpMbps:   quota.BandwidthUpMbps,
		MaxPortForwards:   quota.MaxPortForwards,
		MaxSnapshots:      quota.MaxSnapshots,
		MaxRuntimeHours:   quota.MaxRuntimeHours,
		ExpireAt:          quota.ExpireAt,
		CreatedBy:         "system",
		ConfirmedAt:       &now,
	}

	if err := model.DB.Create(&registration).Error; err != nil {
		return fmt.Errorf("创建注册记录失败: %w", err)
	}

	logger.App.Info("已创建轻量云VM注册记录", "vm", vmName, "username", username)
	return nil
}

func validateLightweightVMRegistrationUser(user model.User) error {
	if user.Role != "user" {
		return fmt.Errorf("只能为普通用户注册轻量云服务器")
	}
	if !IsLightweightCloudType(user.CloudType) {
		return fmt.Errorf("当前用户不是轻量云用户")
	}
	// 如果用户没有配置专用VPC，跳过VPC检查（适用于选择已有VM的场景）
	if user.DedicatedVPCSwitchID == 0 {
		return nil
	}
	var count int64
	if err := model.DB.Model(&model.VPCSwitch{}).
		Where("id = ? AND (bridge_mode = '' OR bridge_mode = ? OR bridge_mode IS NULL)", user.DedicatedVPCSwitchID, BridgeModeNAT).
		Count(&count).Error; err != nil {
		return fmt.Errorf("检查专用 VPC 网络失败: %w", err)
	}
	if count == 0 {
		return fmt.Errorf("轻量云专用 VPC 必须是有效的 NAT VPC")
	}
	return nil
}

func normalizeLightweightVMRegistrationRequest(user model.User, req LightweightVMRegistrationRequest, createdBy string) (*model.LightweightVMRegistration, error) {
	req.VMName = strings.TrimSpace(req.VMName)
	req.Template = strings.TrimSpace(req.Template)
	req.TemplateType = strings.ToLower(strings.TrimSpace(req.TemplateType))
	req.Hostname = strings.TrimSpace(req.Hostname)
	req.RTCOffset = strings.TrimSpace(req.RTCOffset)
	req.RTCStartDate = strings.TrimSpace(req.RTCStartDate)
	req.VideoModel = strings.TrimSpace(req.VideoModel)

	if req.QuotaTemplateID > 0 {
		var template model.QuotaTemplate
		if err := model.DB.First(&template, req.QuotaTemplateID).Error; err != nil {
			return nil, fmt.Errorf("配额模板不存在: %w", err)
		}
		if !template.Enabled {
			return nil, fmt.Errorf("配额模板已禁用")
		}

		if req.VCPU <= 0 {
			req.VCPU = template.VCPU
		}
		if req.RAM <= 0 {
			req.RAM = memoryMBToGB(template.RAMMB)
		}
		if req.DiskSize <= 0 {
			req.DiskSize = template.DiskGB
		}
		if req.TrafficMode == "" {
			req.TrafficMode = template.TrafficMode
		}
		if req.TrafficDownGB <= 0 {
			req.TrafficDownGB = template.TrafficDownGB
		}
		if req.TrafficUpGB <= 0 {
			req.TrafficUpGB = template.TrafficUpGB
		}
		if req.TrafficTotalGB <= 0 {
			req.TrafficTotalGB = template.TrafficTotalGB
		}
		if req.BandwidthDownMbps <= 0 {
			req.BandwidthDownMbps = template.BandwidthDownMbps
		}
		if req.BandwidthUpMbps <= 0 {
			req.BandwidthUpMbps = template.BandwidthUpMbps
		}
		if req.MaxPortForwards <= 0 {
			req.MaxPortForwards = template.MaxPortForwards
		}
		if req.MaxSnapshots <= 0 {
			req.MaxSnapshots = template.MaxSnapshots
		}
		if req.MaxRuntimeHours <= 0 {
			req.MaxRuntimeHours = template.MaxRuntimeHours
		}
		if strings.TrimSpace(req.SourceQcow2Path) == "" {
			req.SourceQcow2Path = strings.TrimSpace(template.SourceQcow2Path)
		}
		if len(req.PCIDevices) == 0 && strings.TrimSpace(template.PCIDevices) != "" {
			var templateDevices []clonepkg.HostDeviceParam
			if err := parseJSONText(template.PCIDevices, &templateDevices); err != nil {
				return nil, fmt.Errorf("解析配额模板 PCI 直通设备配置失败: %w", err)
			}
			req.PCIDevices = templateDevices
		}
		if req.ExpireAt == nil && template.ActivationMonths > 0 {
			expireAt := time.Now().AddDate(0, template.ActivationMonths, 0)
			req.ExpireAt = &expireAt
		}
	}

	req.CPUTopologyMode = HookNormalizeVMCPUTopologyMode(req.CPUTopologyMode)
	req.CPULimitPercent = HookNormalizeVMCPULimitPercent(req.CPULimitPercent)
	req.FirstBootRebootMode = HookNormalizeVMFirstBootRebootMode(req.FirstBootRebootMode)
	req.DiskBus = disk.NormalizeVMDiskBus(req.DiskBus)
	req.NicModel = NormalizeVMNicModel(req.NicModel)
	req.StoragePoolID = strings.TrimSpace(req.StoragePoolID)
	if req.VMName == "" {
		return nil, fmt.Errorf("虚拟机名称不能为空")
	}
	if !lightweightVMNameRegexp.MatchString(req.VMName) {
		return nil, fmt.Errorf("虚拟机名称只能包含字母和数字")
	}
	if req.Template == "" {
		return nil, fmt.Errorf("请选择模板")
	}
	if req.VCPU <= 0 {
		return nil, fmt.Errorf("CPU 核心数必须大于 0")
	}
	if req.RAM <= 0 {
		return nil, fmt.Errorf("内存必须大于 0")
	}
	if err := HookValidateVMCPULimitPercent(req.CPULimitPercent); err != nil {
		return nil, err
	}
	if req.Hostname == "" {
		req.Hostname = HookGenerateRandomCloneHostname()
	}
	meta := HookGetTemplateMeta(req.Template)
	if req.TemplateType == "" {
		req.TemplateType = meta.Type
	}
	req.TemplateType = strings.ToLower(strings.TrimSpace(req.TemplateType))
	if req.TemplateType == "" {
		req.TemplateType = "linux"
	}
	if err := HookValidateCloneCredentialsForTemplate(req.TemplateType, req.Hostname, HookNormalizeCloneUsernameForTemplate(req.TemplateType, "admin"), "TempAa12345!", false); err != nil {
		return nil, err
	}
	if req.DiskSize < 0 {
		req.DiskSize = 0
	}
	req.TrafficMode = NormalizeLightweightTrafficMode(req.TrafficMode)
	req.TrafficDownGB = NormalizeLightweightVMQuotaRequest(LightweightVMQuotaRequest{TrafficDownGB: req.TrafficDownGB}).TrafficDownGB
	req.TrafficUpGB = NormalizeLightweightVMQuotaRequest(LightweightVMQuotaRequest{TrafficUpGB: req.TrafficUpGB}).TrafficUpGB
	req.TrafficTotalGB = NormalizeLightweightVMQuotaRequest(LightweightVMQuotaRequest{TrafficTotalGB: req.TrafficTotalGB}).TrafficTotalGB
	if req.ExpireAt != nil && req.ExpireAt.IsZero() {
		req.ExpireAt = nil
	}
	if req.BandwidthDownMbps < 0 {
		req.BandwidthDownMbps = 0
	}
	if req.BandwidthUpMbps < 0 {
		req.BandwidthUpMbps = 0
	}
	if req.MaxPortForwards < 0 {
		req.MaxPortForwards = 0
	}
	if req.MaxSnapshots < 0 {
		req.MaxSnapshots = 0
	}
	if req.MaxRuntimeHours < 0 {
		req.MaxRuntimeHours = 0
	}
	guestAgentJSON, err := createJSONText(req.GuestAgent)
	if err != nil {
		return nil, fmt.Errorf("序列化 Guest Agent 配置失败: %w", err)
	}
	smbiosJSON, err := createJSONText(req.SMBIOS1)
	if err != nil {
		return nil, fmt.Errorf("序列化 SMBIOS 配置失败: %w", err)
	}
	pciDevicesJSON := ""
	if len(req.PCIDevices) > 0 {
		pciDevicesJSON, err = createJSONText(req.PCIDevices)
		if err != nil {
			return nil, fmt.Errorf("序列化 PCI 直通设备配置失败: %w", err)
		}
	}
	if err := qtpl.ValidateQuotaTemplatePCIDevices(pciDevicesJSON); err != nil {
		return nil, err
	}
	if err := qtpl.ValidateQuotaTemplateSourceQcow2Path(req.SourceQcow2Path); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.FnOSDeviceID) != "" {
		if _, _, err := clonepkg.NormalizeFnOSDeviceID(req.FnOSDeviceID); err != nil {
			return nil, err
		}
		req.PreserveFnOSDeviceID = true
	}
	return &model.LightweightVMRegistration{
		Username:             user.Username,
		VMName:               req.VMName,
		Template:             req.Template,
		TemplateType:         req.TemplateType,
		CloneMode:            req.CloneMode,
		QuotaTemplateID:      req.QuotaTemplateID,
		VCPU:                 req.VCPU,
		RAM:                  req.RAM,
		DiskSize:             req.DiskSize,
		DiskBus:              req.DiskBus,
		Hostname:             req.Hostname,
		Autostart:            req.Autostart,
		Freeze:               req.Freeze,
		APIC:                 req.APIC,
		PAE:                  req.PAE,
		RTCOffset:            req.RTCOffset,
		RTCStartDate:         req.RTCStartDate,
		GuestAgentJSON:       guestAgentJSON,
		SMBIOS1JSON:          smbiosJSON,
		PCIDevicesJSON:       pciDevicesJSON,
		SourceQcow2Path:      strings.TrimSpace(req.SourceQcow2Path),
		VideoModel:           req.VideoModel,
		CPUTopologyMode:      req.CPUTopologyMode,
		CPULimitPercent:      req.CPULimitPercent,
		CPUAffinity:          req.CPUAffinity,
		FirstBootRebootMode:  req.FirstBootRebootMode,
		NicModel:             req.NicModel,
		StoragePoolID:        req.StoragePoolID,
		PreserveFnOSDeviceID: req.PreserveFnOSDeviceID,
		FnOSDeviceID:         strings.TrimSpace(req.FnOSDeviceID),
		SwitchID:             user.DedicatedVPCSwitchID,
		TrafficMode:          req.TrafficMode,
		TrafficDownGB:        req.TrafficDownGB,
		TrafficUpGB:          req.TrafficUpGB,
		TrafficTotalGB:       req.TrafficTotalGB,
		BandwidthDownMbps:    req.BandwidthDownMbps,
		BandwidthUpMbps:      req.BandwidthUpMbps,
		MaxPortForwards:      req.MaxPortForwards,
		MaxSnapshots:         req.MaxSnapshots,
		MaxRuntimeHours:      req.MaxRuntimeHours,
		ExpireAt:             req.ExpireAt,
		Status:               LightweightVMRegistrationStatusPending,
		CreatedBy:            strings.TrimSpace(createdBy),
	}, nil
}

func CreateLightweightVMRegistrations(username string, reqs []LightweightVMRegistrationRequest, createdBy string) ([]LightweightVMRegistrationView, error) {
	return createVMRegistrations(username, reqs, createdBy, true)
}

// CreateQuickProvisionRegistrations 供管理员快速创建使用：不要求目标用户是轻量云类型
// （弹性云用户同样可直建直开；仍要求是普通用户角色）。网络绑定对非轻量云用户自动跳过。
func CreateQuickProvisionRegistrations(username string, reqs []LightweightVMRegistrationRequest, createdBy string) ([]LightweightVMRegistrationView, error) {
	return createVMRegistrations(username, reqs, createdBy, false)
}

func createVMRegistrations(username string, reqs []LightweightVMRegistrationRequest, createdBy string, requireLightweightUser bool) ([]LightweightVMRegistrationView, error) {
	username = strings.TrimSpace(username)
	if username == "" || len(reqs) == 0 {
		return nil, nil
	}
	var user model.User
	if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
		return nil, fmt.Errorf("用户不存在: %w", err)
	}
	if user.Role != "user" {
		return nil, fmt.Errorf("只能为普通用户创建虚拟机")
	}
	if requireLightweightUser {
		if err := validateLightweightVMRegistrationUser(user); err != nil {
			return nil, err
		}
	}
	created := make([]model.LightweightVMRegistration, 0, len(reqs))
	if err := model.DB.Transaction(func(tx *gorm.DB) error {
		for _, raw := range reqs {
			reg, err := normalizeLightweightVMRegistrationRequest(user, raw, createdBy)
			if err != nil {
				return err
			}
			if err := tx.Create(reg).Error; err != nil {
				return fmt.Errorf("创建轻量云 VM 注册失败: %w", err)
			}
			created = append(created, *reg)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	views := make([]LightweightVMRegistrationView, 0, len(created))
	for i := range created {
		views = append(views, BuildLightweightVMRegistrationView(created[i]))
	}
	return views, nil
}

func BuildLightweightVMRegistrationView(reg model.LightweightVMRegistration) LightweightVMRegistrationView {
	view := LightweightVMRegistrationView{
		ID:                   reg.ID,
		Username:             reg.Username,
		VMName:               reg.VMName,
		Template:             reg.Template,
		TemplateType:         reg.TemplateType,
		VCPU:                 reg.VCPU,
		RAM:                  reg.RAM,
		DiskSize:             reg.DiskSize,
		DiskBus:              disk.NormalizeVMDiskBus(reg.DiskBus),
		Hostname:             reg.Hostname,
		Autostart:            reg.Autostart,
		Freeze:               reg.Freeze,
		APIC:                 HookResolveVMAPICEnabled(reg.APIC),
		PAE:                  vm_xml.ResolveVMPAEEnabled(reg.PAE),
		RTCOffset:            reg.RTCOffset,
		RTCStartDate:         reg.RTCStartDate,
		VideoModel:           reg.VideoModel,
		CPUTopologyMode:      HookNormalizeVMCPUTopologyMode(reg.CPUTopologyMode),
		CPULimitPercent:      HookNormalizeVMCPULimitPercent(reg.CPULimitPercent),
		CPUAffinity:          reg.CPUAffinity,
		FirstBootRebootMode:  HookNormalizeVMFirstBootRebootMode(reg.FirstBootRebootMode),
		NicModel:             NormalizeVMNicModel(reg.NicModel),
		StoragePoolID:        reg.StoragePoolID,
		PreserveFnOSDeviceID: reg.PreserveFnOSDeviceID,
		FnOSDeviceID:         reg.FnOSDeviceID,
		SourceQcow2Path:      strings.TrimSpace(reg.SourceQcow2Path),
		SwitchID:             reg.SwitchID,
		TrafficMode:          NormalizeLightweightTrafficMode(reg.TrafficMode),
		TrafficDownGB:        reg.TrafficDownGB,
		TrafficUpGB:          reg.TrafficUpGB,
		TrafficTotalGB:       reg.TrafficTotalGB,
		BandwidthDownMbps:    reg.BandwidthDownMbps,
		BandwidthUpMbps:      reg.BandwidthUpMbps,
		MaxPortForwards:      reg.MaxPortForwards,
		MaxSnapshots:         reg.MaxSnapshots,
		MaxRuntimeHours:      reg.MaxRuntimeHours,
		Status:               reg.Status,
		TaskID:               reg.TaskID,
		ErrorMessage:         reg.ErrorMessage,
		CreatedBy:            reg.CreatedBy,
		CreatedAt:            reg.CreatedAt.Format("2006-01-02 15:04:05"),
		UpdatedAt:            reg.UpdatedAt.Format("2006-01-02 15:04:05"),
	}
	if reg.ConfirmedAt != nil {
		view.ConfirmedAt = reg.ConfirmedAt.Format("2006-01-02 15:04:05")
	}
	if strings.TrimSpace(reg.PCIDevicesJSON) != "" {
		var devices []clonepkg.HostDeviceParam
		if err := parseJSONText(reg.PCIDevicesJSON, &devices); err != nil {
			logger.App.Warn("解析轻量云注册 PCI 直通设备配置失败", "vm", reg.VMName, "error", err)
		} else {
			view.PCIDevices = devices
		}
	}
	if reg.ExpireAt != nil {
		view.ExpireAt = reg.ExpireAt.Format("2006-01-02 15:04:05")
	}
	if reg.SwitchID > 0 {
		var sw model.VPCSwitch
		if err := model.DB.First(&sw, reg.SwitchID).Error; err == nil {
			view.SwitchName = sw.Name
			view.SwitchCIDR = sw.CIDR
		}
	}
	return view
}

func ListLightweightVMRegistrations(username string, includeActive bool) ([]LightweightVMRegistrationView, error) {
	username = strings.TrimSpace(username)
	query := model.DB.Model(&model.LightweightVMRegistration{}).Order("id ASC")
	if username != "" {
		query = query.Where("username = ?", username)
	}
	if !includeActive {
		query = query.Where("status <> ?", LightweightVMRegistrationStatusActive)
	}
	var regs []model.LightweightVMRegistration
	if err := query.Find(&regs).Error; err != nil {
		return nil, err
	}
	// 已有配额行说明 VM 实际已开通：把中断流程遗留的"待确认"注册同步为已开通
	for i := range regs {
		if regs[i].Status != LightweightVMRegistrationStatusPending {
			continue
		}
		var quotaCount int64
		model.DB.Model(&model.LightweightVMQuota{}).
			Where("username = ? AND vm_name = ?", regs[i].Username, regs[i].VMName).
			Count(&quotaCount)
		if quotaCount == 0 {
			continue
		}
		now := time.Now()
		if err := model.DB.Model(&model.LightweightVMRegistration{}).Where("id = ?", regs[i].ID).
			Updates(map[string]interface{}{"status": LightweightVMRegistrationStatusActive, "confirmed_at": now}).Error; err == nil {
			regs[i].Status = LightweightVMRegistrationStatusActive
			regs[i].ConfirmedAt = &now
			logger.App.Info("注册状态已与实际开通同步", "component", "轻量云授权", "vm", regs[i].VMName, "user", regs[i].Username)
		}
	}
	views := make([]LightweightVMRegistrationView, 0, len(regs))
	for _, reg := range regs {
		views = append(views, BuildLightweightVMRegistrationView(reg))
	}
	return views, nil
}

func DeleteLightweightVMRegistration(username string, id uint) error {
	var reg model.LightweightVMRegistration
	if err := model.DB.Where("id = ? AND username = ?", id, strings.TrimSpace(username)).First(&reg).Error; err != nil {
		return fmt.Errorf("注册记录不存在")
	}
	if reg.Status == LightweightVMRegistrationStatusProvisioning || reg.Status == LightweightVMRegistrationStatusActive {
		return fmt.Errorf("当前注册记录已进入开通流程，不能删除")
	}
	return model.DB.Delete(&reg).Error
}

// ValidateLightweightVMRemoval 校验轻量云 VM 是否可移除。
func ValidateLightweightVMRemoval(username string, vmName string) error {
	username = strings.TrimSpace(username)
	vmName = strings.TrimSpace(vmName)
	if username == "" {
		return fmt.Errorf("用户不能为空")
	}
	if vmName == "" {
		return fmt.Errorf("虚拟机名称不能为空")
	}
	var user model.User
	if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
		return fmt.Errorf("用户不存在: %w", err)
	}
	if err := validateLightweightVMRegistrationUser(user); err != nil {
		return err
	}

	var provisioningCount int64
	if err := model.DB.Model(&model.LightweightVMRegistration{}).
		Where("username = ? AND vm_name = ? AND status = ?", username, vmName, LightweightVMRegistrationStatusProvisioning).
		Count(&provisioningCount).Error; err != nil {
		return err
	}
	if provisioningCount > 0 {
		return fmt.Errorf("当前 VM 正在开通中，暂不能移除")
	}

	var quotaCount int64
	if err := model.DB.Model(&model.LightweightVMQuota{}).Where("username = ? AND vm_name = ?", username, vmName).Count(&quotaCount).Error; err != nil {
		return err
	}
	var regCount int64
	if err := model.DB.Model(&model.LightweightVMRegistration{}).Where("username = ? AND vm_name = ?", username, vmName).Count(&regCount).Error; err != nil {
		return err
	}
	if quotaCount == 0 && regCount == 0 {
		return fmt.Errorf("轻量云 VM 记录不存在")
	}
	return nil
}

// RemoveLightweightVMRegistrationByVMName 将已开通 VM 从注册 VM 列表中移除，不删除虚拟机本体。
func RemoveLightweightVMRegistrationByVMName(username string, vmName string) error {
	username = strings.TrimSpace(username)
	vmName = strings.TrimSpace(vmName)
	if err := ValidateLightweightVMRemoval(username, vmName); err != nil {
		return err
	}

	err := model.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("username = ? AND vm_name = ?", username, vmName).Delete(&model.LightweightVMRegistration{}).Error; err != nil {
			return err
		}
		if err := tx.Where("username = ? AND vm_name = ?", username, vmName).Delete(&model.LightweightVMQuota{}).Error; err != nil {
			return err
		}
		if err := tx.Where("username = ? AND vm_name = ?", username, vmName).Delete(&model.LightweightVMTrafficMonthly{}).Error; err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}

	// 从用户的VM访问列表中移除该VM
	if err := HookRemoveVMFromUser(username, vmName); err != nil {
		// 记录错误但不阻止操作完成
		logger.App.Warn("移除轻量云VM后从用户访问列表移除失败", "vm", vmName, "user", username, "error", err)
	}

	return nil
}

func UpdateLightweightVMQuotaByVMName(username string, req LightweightVMQuotaRequest) (*model.LightweightVMQuota, *LightweightVMRegistrationView, error) {
	username = strings.TrimSpace(username)
	req = NormalizeLightweightVMQuotaRequest(req)
	if username == "" {
		return nil, nil, fmt.Errorf("用户不能为空")
	}
	if req.VMName == "" {
		return nil, nil, fmt.Errorf("虚拟机名称不能为空")
	}
	// 已有配额或注册记录的 VM 直接更新（管理员直连创建的配额机器属主可能是管理员）；
	// 仅在首次绑定新配额时校验登记用户身份。
	var existingQuotaCount, existingRegCount int64
	model.DB.Model(&model.LightweightVMQuota{}).Where("username = ? AND vm_name = ?", username, req.VMName).Count(&existingQuotaCount)
	model.DB.Model(&model.LightweightVMRegistration{}).Where("username = ? AND vm_name = ?", username, req.VMName).Count(&existingRegCount)
	if existingQuotaCount == 0 && existingRegCount == 0 {
		var user model.User
		if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
			return nil, nil, fmt.Errorf("用户不存在: %w", err)
		}
		if err := validateLightweightVMRegistrationUser(user); err != nil {
			return nil, nil, err
		}
	}

	var quota *model.LightweightVMQuota
	var regView *LightweightVMRegistrationView
	err := model.DB.Transaction(func(tx *gorm.DB) error {
		var reg model.LightweightVMRegistration
		regErr := tx.Where("username = ? AND vm_name = ?", username, req.VMName).First(&reg).Error
		if regErr == nil {
			if reg.Status == LightweightVMRegistrationStatusProvisioning {
				return fmt.Errorf("当前 VM 正在开通中，暂不能修改配额")
			}
			reg.TrafficMode = req.TrafficMode
			reg.TrafficDownGB = req.TrafficDownGB
			reg.TrafficUpGB = req.TrafficUpGB
			reg.TrafficTotalGB = req.TrafficTotalGB
			reg.ExpireAt = req.ExpireAt
			reg.BandwidthDownMbps = req.BandwidthDownMbps
			reg.BandwidthUpMbps = req.BandwidthUpMbps
			reg.MaxPortForwards = req.MaxPortForwards
			reg.MaxSnapshots = req.MaxSnapshots
			reg.MaxRuntimeHours = req.MaxRuntimeHours
			if err := tx.Save(&reg).Error; err != nil {
				return fmt.Errorf("更新轻量云 VM 注册配额失败: %w", err)
			}
			view := BuildLightweightVMRegistrationView(reg)
			regView = &view
		} else if regErr != gorm.ErrRecordNotFound {
			return regErr
		}

		var existingQuota model.LightweightVMQuota
		quotaErr := tx.Where("username = ? AND vm_name = ?", username, req.VMName).First(&existingQuota).Error
		if quotaErr == nil {
			existingQuota.TrafficMode = req.TrafficMode
			existingQuota.TrafficDownGB = req.TrafficDownGB
			existingQuota.TrafficUpGB = req.TrafficUpGB
			existingQuota.TrafficTotalGB = req.TrafficTotalGB
			existingQuota.ExpireAt = req.ExpireAt
			existingQuota.BandwidthDownMbps = req.BandwidthDownMbps
			existingQuota.BandwidthUpMbps = req.BandwidthUpMbps
			existingQuota.MaxPortForwards = req.MaxPortForwards
			existingQuota.MaxSnapshots = req.MaxSnapshots
			existingQuota.MaxRuntimeHours = req.MaxRuntimeHours
			if err := tx.Save(&existingQuota).Error; err != nil {
				return fmt.Errorf("更新轻量云 VM 运行配额失败: %w", err)
			}
			quota = FillLightweightVMQuotaRuntime(&existingQuota)
			return nil
		}
		if quotaErr != gorm.ErrRecordNotFound {
			return quotaErr
		}
		if regView == nil {
			return fmt.Errorf("未找到该轻量云 VM 注册或运行配额")
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	if quota != nil {
		CheckLightweightVMTrafficAfterQuotaUpdate(req.VMName)
		SyncLightweightVMRuntimeQuotaState(req.VMName, time.Now())
		if err := ApplyLightweightVMBandwidth(req.VMName); err != nil {
			logger.App.Warn("应用轻量云VM带宽限制失败", "vm", req.VMName, "error", err)
		}
		if refreshed, err := GetLightweightVMQuota(req.VMName); err == nil {
			quota = refreshed
		}
		HookRefreshVMCacheByNameAsync(req.VMName)
	}
	return quota, regView, nil
}

func FormatLightweightVMRegistrationList(regs []LightweightVMRegistrationView) string {
	if len(regs) == 0 {
		return ""
	}
	var b strings.Builder
	for i, reg := range regs {
		fmt.Fprintf(&b, "%d. %s\n", i+1, reg.VMName)
		fmt.Fprintf(&b, "   模板：%s（%s）\n", reg.Template, displayTemplateType(reg.TemplateType))
		fmt.Fprintf(&b, "   规格：%d 核 / %d GB 内存 / %d GB 磁盘\n", reg.VCPU, reg.RAM, reg.DiskSize)
		fmt.Fprintf(&b, "   网络：%s%s\n", emptyToDash(reg.SwitchName), switchCIDRSuffix(reg.SwitchCIDR))
		if NormalizeLightweightTrafficMode(reg.TrafficMode) == LightweightTrafficModeTotal {
			fmt.Fprintf(&b, "   流量配额（双向总量）：%s\n", quotaGBText(reg.TrafficTotalGB))
		} else {
			fmt.Fprintf(&b, "   流量配额（单向）：下行 %s / 上行 %s\n", quotaGBText(reg.TrafficDownGB), quotaGBText(reg.TrafficUpGB))
		}
		fmt.Fprintf(&b, "   带宽：下行 %s / 上行 %s\n", quotaMbpsText(reg.BandwidthDownMbps), quotaMbpsText(reg.BandwidthUpMbps))
		fmt.Fprintf(&b, "   端口转发上限：%s\n", quotaCountText(reg.MaxPortForwards))
		fmt.Fprintf(&b, "   快照上限：%s\n", quotaCountText(reg.MaxSnapshots))
		fmt.Fprintf(&b, "   运行时长配额：%s\n", quotaHoursText(reg.MaxRuntimeHours))
		if reg.ExpireAt != "" {
			fmt.Fprintf(&b, "   到期时间：%s\n", reg.ExpireAt)
		}
	}
	return b.String()
}

func displayTemplateType(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "windows":
		return "Windows"
	case "fnos":
		return "fnOS"
	case "other":
		return "其他"
	default:
		return "Linux"
	}
}

func emptyToDash(value string) string {
	if strings.TrimSpace(value) == "" {
		return "-"
	}
	return strings.TrimSpace(value)
}

func switchCIDRSuffix(cidr string) string {
	if strings.TrimSpace(cidr) == "" {
		return ""
	}
	return " / " + strings.TrimSpace(cidr)
}

func quotaGBText(value float64) string {
	if value <= 0 {
		return "不限"
	}
	return fmt.Sprintf("%.2f GB/月", value)
}

func quotaHoursText(value int) string {
	if value <= 0 {
		return "不限"
	}
	return fmt.Sprintf("%d 小时", value)
}

func quotaMbpsText(value int) string {
	if value <= 0 {
		return "不限"
	}
	return fmt.Sprintf("%d Mbps", value)
}

func quotaCountText(value int) string {
	if value <= 0 {
		return "不限"
	}
	return fmt.Sprintf("%d", value)
}

// GenerateLightweightVMName 生成未被占用的轻量云 VM 名称（仅字母数字）。
func GenerateLightweightVMName() string {
	const charset = "abcdefghijklmnopqrstuvwxyz0123456789"
	for attempt := 0; attempt < 20; attempt++ {
		name := "vm" + clonepkg.RandomStringFromCharset(charset, 8)
		var regCount int64
		if err := model.DB.Model(&model.LightweightVMRegistration{}).Where("vm_name = ?", name).Count(&regCount).Error; err != nil || regCount > 0 {
			continue
		}
		var cacheCount int64
		if err := model.DB.Model(&model.VMCache{}).Where("name = ?", name).Count(&cacheCount).Error; err != nil || cacheCount > 0 {
			continue
		}
		if vmDomainExists(name) {
			continue
		}
		return name
	}
	return ""
}
