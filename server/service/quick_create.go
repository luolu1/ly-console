package service

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ly_console/logger"
	"ly_console/model"
	clonepkg "ly_console/service/clone"
	"ly_console/service/quota_template"
	vmpkg "ly_console/service/vm"
	"ly_console/service/vm_xml"
	"ly_console/taskqueue"
)

// 轻量云 VM 名称沿用注册链路的字符集约束，保证与自助侧展示一致。
var quickCreateVMNameRegexp = regexp.MustCompile(`^[a-zA-Z0-9]+$`)

// resolveQuickCreateTargetNetwork 解析代开虚拟机主网卡应使用的交换机与安全组。
//
// 配额模板里的网口配置由管理员维护，其中的安全组属于管理员，不能直接套到目标用户名下；
// 但交换机需要沿用模板的选择：轻量云用户没有专用 VPC 时，模板通常指向系统基础网络，
// 该系统交换机对所有用户开放，若在此丢弃会导致 switchID=0，
// 克隆阶段走到 virt-install --network none，产出一台没有网卡的虚拟机，
// 后续带宽/绑定都会因取不到 MAC 而失败。
func resolveQuickCreateTargetNetwork(username string, user model.User, state quickCreateState) (uint, uint, error) {
	if IsLightweightCloudUser(username) && user.DedicatedVPCSwitchID > 0 {
		return user.DedicatedVPCSwitchID, 0, nil
	}

	templateSwitchID := quickCreatePrimarySwitchID(state)
	if templateSwitchID > 0 {
		var sw model.VPCSwitch
		if err := model.DB.First(&sw, templateSwitchID).Error; err == nil {
			// 系统基础网络对所有用户开放，但 ResolveVPCForVMCreate 只允许管理员选中它，
			// 因此这里直接放行并改用目标用户自己的默认安全组。
			if sw.IsSystem {
				group, err := EnsureDefaultSecurityGroup(username)
				if err != nil {
					return 0, 0, err
				}
				return sw.ID, group.ID, nil
			}
			// 模板指向目标用户自己的交换机时才沿用，指向他人交换机时回退到默认网络，
			// 避免一份管理员配置的模板让开通整体失败。
			if strings.TrimSpace(sw.Username) == strings.TrimSpace(username) {
				return ResolveVPCForVMCreate(username, templateSwitchID, 0)
			}
		}
	}
	return ResolveVPCForVMCreate(username, 0, 0)
}

// quickCreatePrimarySwitchID 读取配额模板配置的主网卡交换机。
// 前端把 extra_nics 的首项当作主网卡，因此主网卡交换机优先取 switch_id，缺失时回退到 extra_nics[0]。
func quickCreatePrimarySwitchID(state quickCreateState) uint {
	if switchID := state.integer("switch_id"); switchID > 0 {
		return uint(switchID)
	}
	var nics []map[string]any
	if err := state.decode("extra_nics", &nics); err != nil {
		return 0
	}
	for _, nic := range nics {
		if nic == nil {
			continue
		}
		if switchID := quickCreateUint(nic["switch_id"]); switchID > 0 {
			return switchID
		}
	}
	return 0
}

func quickCreateUint(value any) uint {
	switch v := value.(type) {
	case float64:
		if v > 0 {
			return uint(v)
		}
	case int:
		if v > 0 {
			return uint(v)
		}
	case string:
		parsed, err := strconv.Atoi(strings.TrimSpace(v))
		if err == nil && parsed > 0 {
			return uint(parsed)
		}
	}
	return 0
}

// QuickCreateRequest 一键开通用表单。
// 默认规格取自配额模板（服务端权威）；当 Spec 非空时，规格以向导表单为准，
// 配额模板仅提供流量/带宽/到期等配额项。Spec 只允许管理员携带。
type QuickCreateRequest struct {
	Username                string                // 目标用户（虚拟机归属）
	QuotaTemplateID         uint                  // 配额模板 ID
	VMName                  string                // 虚拟机名称，为空则自动生成
	Template                string                // 镜像模板覆盖，为空则用配额模板配置
	CredentialUsername      string                // 登录用户名，为空则按模板类型取默认值
	CredentialPassword      string                // 登录密码，为空则服务端生成一次性随机密码
	Autostart               *bool                 // 开机自启，nil 表示沿用配额模板
	ActivationMonths        *int                  // 激活时长覆盖（月），nil 表示沿用配额模板；显式 0 表示不限
	Operator                string                // 操作人
	IsAdmin                 bool                  // 操作人是否为管理员
	AllowActivationOverride bool                  // 是否允许 ActivationMonths 覆盖配额模板开通时长
	Spec                    *clonepkg.CloneParams // 向导产出的完整克隆参数（仅管理员）
	CreateSpec              *vmpkg.CreateVMParams // 向导产出的完整 ISO 创建参数（仅管理员）
}

// QuickCreateResult 一键开通提交结果。
// PasswordGenerated 为 true 时 CredentialPassword 由服务端生成，前端需提示用户保存。
type QuickCreateResult struct {
	TaskID             uint   `json:"task_id"`
	VMName             string `json:"vm_name"`
	CredentialUsername string `json:"credential_username"`
	CredentialPassword string `json:"credential_password"`
	PasswordGenerated  bool   `json:"password_generated"`
}

// quickCreateState 是配额模板 FormState 的弱类型视图。FormState 由前端表单序列化而来，
// 不同模板版本的字段类型可能不同，因此统一按 any 读取并做容错转换。
type quickCreateState struct {
	values map[string]any
}

func parseQuickCreateState(raw string) quickCreateState {
	state := quickCreateState{values: map[string]any{}}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return state
	}
	if err := json.Unmarshal([]byte(trimmed), &state.values); err != nil {
		logger.App.Warn("解析配额模板 FormState 失败，将仅使用模板列", "error", err)
		state.values = map[string]any{}
	}
	return state
}

func (s quickCreateState) has(key string) bool {
	value, ok := s.values[key]
	return ok && value != nil
}

func (s quickCreateState) str(key string) string {
	value, ok := s.values[key]
	if !ok || value == nil {
		return ""
	}
	switch v := value.(type) {
	case string:
		return strings.TrimSpace(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(v)
	}
	return ""
}

// boolean 返回 nil 表示字段缺失，用于区分“未配置”与“显式关闭”。
func (s quickCreateState) boolean(key string) *bool {
	value, ok := s.values[key]
	if !ok || value == nil {
		return nil
	}
	var result bool
	switch v := value.(type) {
	case bool:
		result = v
	case float64:
		result = v != 0
	case string:
		parsed, err := strconv.ParseBool(strings.TrimSpace(v))
		if err != nil {
			return nil
		}
		result = parsed
	default:
		return nil
	}
	return &result
}

func (s quickCreateState) integer(key string) int {
	value, ok := s.values[key]
	if !ok || value == nil {
		return 0
	}
	switch v := value.(type) {
	case float64:
		return int(v)
	case int:
		return v
	case string:
		parsed, err := strconv.Atoi(strings.TrimSpace(v))
		if err != nil {
			return 0
		}
		return parsed
	}
	return 0
}

// decode 把 FormState 中的嵌套结构反序列化到目标类型；字段缺失时不修改 target。
func (s quickCreateState) decode(key string, target any) error {
	value, ok := s.values[key]
	if !ok || value == nil {
		return nil
	}
	payload, err := json.Marshal(value)
	if err != nil {
		return fmt.Errorf("读取配额模板 %s 配置失败: %w", key, err)
	}
	if err := json.Unmarshal(payload, target); err != nil {
		return fmt.Errorf("解析配额模板 %s 配置失败: %w", key, err)
	}
	return nil
}

// quickCreateMemoryGB 把模板内存（MB）换算为 CloneParams 使用的 GB。
func quickCreateMemoryGB(memoryMB int) int {
	if memoryMB <= 0 {
		return 0
	}
	gb := memoryMB / 1024
	if memoryMB%1024 != 0 {
		gb++
	}
	return gb
}

// quickCreateUEFI 把表单 boot_type 映射为 CloneParams.UEFI。
// 与模板自身引导方式一致时返回 nil，交由 CloneVM 按模板元数据决定，
// 避免把 uefi-secure 模板降级成普通 UEFI（布尔值无法表达安全引导）。
func quickCreateUEFI(bootType, templateBootType string) *bool {
	normalized := strings.ToLower(strings.TrimSpace(bootType))
	template := strings.ToLower(strings.TrimSpace(templateBootType))
	if normalized == template {
		return nil
	}
	switch normalized {
	case "uefi":
		if template == "uefi-secure" || template == "uefi_secure" {
			return nil
		}
		enabled := true
		return &enabled
	case "bios", "legacy":
		disabled := false
		return &disabled
	}
	return nil
}

func quickCreateBoolValue(value *bool) bool {
	return value != nil && *value
}

// quickCreateQuota 解析开通时长与配额项。配额项始终取自配额模板，
// 与规格来源（模板默认或向导表单）无关。
func quickCreateQuota(req QuickCreateRequest, tpl *model.QuotaTemplate, state quickCreateState, vmName string) (int, LightweightVMQuotaRequest, error) {
	activationMonths := tpl.ActivationMonths
	if req.AllowActivationOverride && req.ActivationMonths != nil {
		if err := quota_template.ValidateActivationMonths(*req.ActivationMonths); err != nil {
			return 0, LightweightVMQuotaRequest{}, err
		}
		activationMonths = *req.ActivationMonths
	} else if err := quota_template.ValidateActivationMonths(activationMonths); err != nil {
		logger.App.Warn("配额模板激活时长无效，按不限时长处理", "template_id", tpl.ID, "months", activationMonths, "error", err)
		activationMonths = 0
	}

	var expireAt *time.Time
	if rawExpireAt := state.str("expire_at"); rawExpireAt != "" {
		if parsed, parseErr := time.Parse(time.RFC3339, rawExpireAt); parseErr == nil {
			expireAt = &parsed
		} else {
			logger.App.Warn("配额模板到期时间格式无效，将按激活时长计算", "template_id", tpl.ID, "expire_at", rawExpireAt, "error", parseErr)
		}
	}
	if expireAt == nil && activationMonths > 0 {
		computed := time.Now().AddDate(0, activationMonths, 0)
		expireAt = &computed
	}

	quotaReq := NormalizeLightweightVMQuotaRequest(LightweightVMQuotaRequest{
		VMName:            vmName,
		TrafficMode:       tpl.TrafficMode,
		TrafficDownGB:     tpl.TrafficDownGB,
		TrafficUpGB:       tpl.TrafficUpGB,
		TrafficTotalGB:    tpl.TrafficTotalGB,
		BandwidthDownMbps: tpl.BandwidthDownMbps,
		BandwidthUpMbps:   tpl.BandwidthUpMbps,
		MaxPortForwards:   tpl.MaxPortForwards,
		MaxSnapshots:      tpl.MaxSnapshots,
		MaxRuntimeHours:   tpl.MaxRuntimeHours,
		ExpireAt:          expireAt,
	})
	return activationMonths, quotaReq, nil
}

// buildQuickCreateFromSpec 以向导产出的克隆参数为准，仅重设归属、网络与配额元数据。
// 规格（CPU/内存/磁盘/高级选项）完全尊重表单，配额模板只提供配额项与到期时间。
func buildQuickCreateFromSpec(req QuickCreateRequest) (*clonepkg.CloneParams, *clonepkg.QuickCreateMeta, error) {
	username := strings.TrimSpace(req.Username)
	if username == "" {
		return nil, nil, fmt.Errorf("用户不能为空")
	}
	if !req.IsAdmin {
		return nil, nil, fmt.Errorf("仅管理员可按自定义规格开通虚拟机")
	}
	if req.QuotaTemplateID == 0 {
		return nil, nil, fmt.Errorf("必须选择配额模板")
	}

	var user model.User
	if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
		return nil, nil, fmt.Errorf("用户不存在: %w", err)
	}
	if user.Role != "user" {
		return nil, nil, fmt.Errorf("只能为普通用户创建虚拟机")
	}

	tpl, err := quota_template.GetQuotaTemplate(req.QuotaTemplateID)
	if err != nil {
		return nil, nil, err
	}

	params := *req.Spec
	state := parseQuickCreateState(tpl.FormState)

	vmName := strings.TrimSpace(req.VMName)
	if vmName == "" {
		vmName = strings.TrimSpace(params.Name)
	}
	if vmName == "" {
		return nil, nil, fmt.Errorf("虚拟机名称不能为空")
	}
	if err := ValidateVMName(vmName); err != nil {
		return nil, nil, err
	}
	if DomainExists(vmName) {
		return nil, nil, fmt.Errorf("虚拟机 '%s' 已存在", vmName)
	}

	templateName := strings.TrimSpace(params.Template)
	if templateName == "" {
		return nil, nil, fmt.Errorf("必须选择镜像模板")
	}
	if err := EnsureTemplateVisibleForClone(templateName, true); err != nil {
		return nil, nil, err
	}

	templateType := strings.ToLower(strings.TrimSpace(params.TemplateType))
	if templateType == "" {
		if meta := GetTemplateMeta(templateName); meta != nil {
			templateType = strings.ToLower(strings.TrimSpace(meta.Type))
		}
	}
	if templateType == "" {
		templateType = "linux"
	}
	params.TemplateType = templateType

	if params.VCPU <= 0 {
		return nil, nil, fmt.Errorf("CPU 核心数必须大于 0")
	}
	if params.RAM <= 0 {
		return nil, nil, fmt.Errorf("内存必须大于 0")
	}
	if params.DiskSize <= 0 {
		return nil, nil, fmt.Errorf("磁盘大小必须大于 0")
	}

	// 归属与网络由服务端权威决定：主网卡交换机沿用模板选择，安全组一律换成目标用户自己的。
	switchID, securityGroupID, err := resolveQuickCreateTargetNetwork(username, user, state)
	if err != nil {
		return nil, nil, err
	}
	params.SwitchID = switchID
	params.SecurityGroupID = securityGroupID
	params.Name = vmName
	params.IsAdmin = true
	// 向导里的源地址与直通设备属于管理员，代目标用户开通时不能沿用，否则越权。
	params.ExtraNics = nil
	params.AllowedIPv4Addresses = ""
	params.AllowedIPv6Addresses = ""
	params.HostDevices = nil

	if strings.TrimSpace(params.Hostname) == "" {
		params.Hostname = GenerateRandomCloneHostname()
	}

	params.User = NormalizeCloneUsernameForTemplate(templateType, params.User)
	passwordGenerated := false
	if params.Password == "" {
		meta := GetTemplateMeta(templateName)
		cloudInitMode := ""
		if meta != nil {
			cloudInitMode = strings.ToLower(strings.TrimSpace(meta.CloudInitMode))
		}
		requireCredentials := !params.DisableSystemInit && cloudInitMode != "none" && templateType != "other" && templateType != "openwrt"
		if requireCredentials {
			params.Password = clonepkg.GenerateRandomStrongPassword()
			passwordGenerated = true
		}
	}

	activationMonths, quotaReq, err := quickCreateQuota(req, tpl, state, vmName)
	if err != nil {
		return nil, nil, err
	}

	params.QuickCreate = &clonepkg.QuickCreateMeta{
		Username:           username,
		Operator:           strings.TrimSpace(req.Operator),
		QuotaTemplateID:    tpl.ID,
		ActivationMonths:   activationMonths,
		Lightweight:        IsLightweightCloudUser(username),
		CredentialUsername: params.User,
		CredentialPassword: params.Password,
		PasswordGenerated:  passwordGenerated,
		TrafficMode:        quotaReq.TrafficMode,
		TrafficDownGB:      quotaReq.TrafficDownGB,
		TrafficUpGB:        quotaReq.TrafficUpGB,
		TrafficTotalGB:     quotaReq.TrafficTotalGB,
		BandwidthDownMbps:  quotaReq.BandwidthDownMbps,
		BandwidthUpMbps:    quotaReq.BandwidthUpMbps,
		MaxPortForwards:    quotaReq.MaxPortForwards,
		MaxSnapshots:       quotaReq.MaxSnapshots,
		MaxRuntimeHours:    quotaReq.MaxRuntimeHours,
		ExpireAt:           quotaReq.ExpireAt,
	}

	return &params, params.QuickCreate, nil
}

// BuildQuickCreateCloneParams 依据配额模板生成克隆参数与克隆后置元数据。
func BuildQuickCreateCloneParams(req QuickCreateRequest) (*clonepkg.CloneParams, *clonepkg.QuickCreateMeta, error) {
	if req.Spec != nil {
		return buildQuickCreateFromSpec(req)
	}
	username := strings.TrimSpace(req.Username)
	if username == "" {
		return nil, nil, fmt.Errorf("用户不能为空")
	}
	if req.QuotaTemplateID == 0 {
		return nil, nil, fmt.Errorf("必须选择配额模板")
	}

	var user model.User
	if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
		return nil, nil, fmt.Errorf("用户不存在: %w", err)
	}
	if user.Role != "user" {
		return nil, nil, fmt.Errorf("只能为普通用户创建虚拟机")
	}

	tpl, err := quota_template.GetQuotaTemplate(req.QuotaTemplateID)
	if err != nil {
		return nil, nil, err
	}
	if !req.IsAdmin && !tpl.Enabled {
		return nil, nil, fmt.Errorf("配额模板已禁用")
	}

	state := parseQuickCreateState(tpl.FormState)

	templateName := strings.TrimSpace(req.Template)
	if templateName == "" {
		templateName = state.str("template")
	}
	if templateName == "" {
		templateName = strings.TrimSpace(tpl.TemplateName)
	}
	if templateName == "" {
		return nil, nil, fmt.Errorf("该配额模板未配置镜像模板，请先在配置模板中设置镜像")
	}
	if err := EnsureTemplateVisibleForClone(templateName, req.IsAdmin); err != nil {
		return nil, nil, err
	}

	sourceQcow2Path := strings.TrimSpace(tpl.SourceQcow2Path)
	if sourceQcow2Path != "" {
		if err := quota_template.ValidateQuotaTemplateSourceQcow2Path(sourceQcow2Path); err != nil {
			return nil, nil, err
		}
	}

	meta := GetTemplateMeta(templateName)
	templateType := strings.ToLower(strings.TrimSpace(state.str("template_type")))
	if templateType == "" && meta != nil {
		templateType = strings.ToLower(strings.TrimSpace(meta.Type))
	}
	if templateType == "" {
		templateType = "linux"
	}
	cloudInitMode := ""
	templateBootType := ""
	if meta != nil {
		cloudInitMode = strings.ToLower(strings.TrimSpace(meta.CloudInitMode))
		templateBootType = strings.TrimSpace(meta.BootType)
	}

	systemInitEnabled := true
	if enabled := state.boolean("system_init_enabled"); enabled != nil {
		systemInitEnabled = *enabled
	}
	disableSystemInit := !systemInitEnabled || templateType == "other"

	hostname := state.str("hostname")
	if hostname == "" {
		hostname = GenerateRandomCloneHostname()
	}

	lightweight := IsLightweightCloudUser(username)

	vmName := strings.TrimSpace(req.VMName)
	if vmName == "" {
		vmName = GenerateLightweightVMName()
		if vmName == "" {
			return nil, nil, fmt.Errorf("生成虚拟机名称失败，请手动指定虚拟机名称")
		}
	}
	if err := ValidateVMName(vmName); err != nil {
		return nil, nil, err
	}
	if lightweight && !quickCreateVMNameRegexp.MatchString(vmName) {
		return nil, nil, fmt.Errorf("轻量云服务器名称只能包含字母和数字")
	}
	if DomainExists(vmName) {
		return nil, nil, fmt.Errorf("虚拟机 '%s' 已存在", vmName)
	}

	// 凭据：模板不做初始化时不需要登录凭据；密码为空时由服务端生成一次性随机密码。
	requireCredentials := !disableSystemInit && cloudInitMode != "none" && templateType != "other" && templateType != "openwrt"
	credentialUsername := strings.TrimSpace(req.CredentialUsername)
	if credentialUsername == "" {
		credentialUsername = state.str("import_user")
	}
	credentialUsername = NormalizeCloneUsernameForTemplate(templateType, credentialUsername)
	credentialPassword := req.CredentialPassword
	passwordGenerated := false
	if credentialPassword == "" && requireCredentials {
		credentialPassword = clonepkg.GenerateRandomStrongPassword()
		passwordGenerated = true
	}
	if err := ValidateCloneCredentialsForTemplate(templateType, hostname, credentialUsername, credentialPassword, requireCredentials); err != nil {
		return nil, nil, err
	}

	staticIP := state.str("static_ip")
	gateway := state.str("gateway")
	dns := state.str("dns")
	if templateType == "openwrt" {
		if staticIP == "" {
			staticIP = strings.TrimSpace(tpl.StaticIP)
		}
		if err := clonepkg.ValidateOpenWrtStaticIP(staticIP); err != nil {
			return nil, nil, err
		}
	}

	fnosDeviceID := state.str("fnos_device_id")
	if fnosDeviceID != "" {
		if err := ValidateFnOSDeviceID(fnosDeviceID); err != nil {
			return nil, nil, err
		}
	}

	// 网络：克隆阶段就要建好主网卡，否则克隆产物没有网口，后续带宽/绑定都会因取不到 MAC 而失败。
	switchID, securityGroupID, err := resolveQuickCreateTargetNetwork(username, user, state)
	if err != nil {
		return nil, nil, err
	}

	nicModel := state.str("nic_model")
	if nicModel == "" {
		nicModel = strings.TrimSpace(tpl.NicModel)
	}
	nicModel = NormalizeVMNicModel(nicModel)

	diskBus := state.str("disk_bus")
	if diskBus == "" {
		diskBus = strings.TrimSpace(tpl.DiskBus)
	}
	diskBus = NormalizeVMDiskBus(diskBus)

	videoModel := state.str("video_model")
	if videoModel == "" {
		videoModel = strings.TrimSpace(tpl.VideoModel)
	}

	var spiceEnabled *bool
	if raw := state.boolean("spice_enabled"); raw != nil {
		value := *raw
		spiceEnabled = &value
	}
	if strings.EqualFold(videoModel, "none") {
		disabled := false
		spiceEnabled = &disabled
	}

	cpuTopologyMode := NormalizeVMCPUTopologyMode(state.str("cpu_topology_mode"))
	if cpuTopologyMode == "" {
		cpuTopologyMode = NormalizeVMCPUTopologyMode(tpl.CPUTopologyMode)
	}
	firstBootRebootMode := NormalizeVMFirstBootRebootMode(state.str("first_boot_reboot_mode"))

	cpuLimitPercent := 0
	if enabled := state.boolean("cpu_limit_enabled"); enabled != nil && *enabled {
		cpuLimitPercent = state.integer("cpu_limit_percent")
	}
	if cpuLimitPercent <= 0 {
		cpuLimitPercent = tpl.CPULimitPercent
	}
	cpuLimitPercent = NormalizeVMCPULimitPercent(cpuLimitPercent)
	if err := ValidateVMCPULimitPercent(cpuLimitPercent); err != nil {
		return nil, nil, err
	}

	cpuAffinity := ""
	if rawAffinity := strings.TrimSpace(state.str("cpu_affinity")); rawAffinity != "" {
		cores, parseErr := ParseCPUAffinity(rawAffinity)
		if parseErr != nil {
			return nil, nil, fmt.Errorf("CPU 亲和性配置无效: %w", parseErr)
		}
		if err := ValidateCPUAffinity(cores); err != nil {
			return nil, nil, err
		}
		cpuAffinity = FormatCPUAffinity(cores)
	}

	maxVCPU := 0
	if enabled := state.boolean("cpu_hotplug_enabled"); enabled != nil && *enabled {
		cores, coresErr := GetSystemCPUCores()
		if coresErr != nil {
			return nil, nil, fmt.Errorf("读取宿主 CPU 核心数失败: %w", coresErr)
		}
		maxVCPU = cores
	}

	autostart := tpl.Autostart
	if req.Autostart != nil {
		autostart = *req.Autostart
	} else if stateAutostart := state.boolean("autostart"); stateAutostart != nil {
		autostart = *stateAutostart
	}

	freeze := quickCreateBoolValue(state.boolean("freeze"))

	var guestAgent *vm_xml.VMGuestAgentConfig
	if state.has("guest_agent") {
		guestAgent = &vm_xml.VMGuestAgentConfig{}
		if err := state.decode("guest_agent", guestAgent); err != nil {
			return nil, nil, err
		}
	}

	var smbios1 *vm_xml.VMSMBIOS1Config
	if state.has("smbios1") {
		smbios1 = &vm_xml.VMSMBIOS1Config{}
		if err := state.decode("smbios1", smbios1); err != nil {
			return nil, nil, err
		}
		if !smbios1.HasValue() {
			smbios1 = nil
		}
	}

	var extraDisks []ExtraDiskParam
	if err := state.decode("extra_disks", &extraDisks); err != nil {
		return nil, nil, err
	}

	hostDevices := make([]HostDeviceParam, 0)
	if err := state.decode("host_devices", &hostDevices); err != nil {
		return nil, nil, err
	}
	if len(hostDevices) == 0 && strings.TrimSpace(tpl.PCIDevices) != "" {
		if err := json.Unmarshal([]byte(tpl.PCIDevices), &hostDevices); err != nil {
			return nil, nil, fmt.Errorf("解析配额模板直通设备失败: %w", err)
		}
	}

	var systemDiskIOPS *DiskIOPSTune
	iopsTotal := state.integer("system_disk_iops_total")
	iopsRead := state.integer("system_disk_iops_read")
	iopsWrite := state.integer("system_disk_iops_write")
	if iopsTotal > 0 || iopsRead > 0 || iopsWrite > 0 {
		systemDiskIOPS = &DiskIOPSTune{TotalIopsSec: iopsTotal, ReadIopsSec: iopsRead, WriteIopsSec: iopsWrite}
	}

	// 配额：规格/磁盘/流量/带宽一律以配额模板列为准，避免客户端篡改。
	activationMonths, quotaReq, err := quickCreateQuota(req, tpl, state, vmName)
	if err != nil {
		return nil, nil, err
	}

	vcpu := tpl.VCPU
	if vcpu <= 0 {
		return nil, nil, fmt.Errorf("配额模板 CPU 核心数无效")
	}
	ram := quickCreateMemoryGB(tpl.RAMMB)
	if ram <= 0 {
		return nil, nil, fmt.Errorf("配额模板内存配置无效")
	}
	diskSize := tpl.DiskGB
	if diskSize <= 0 {
		diskSize = 40
	}

	cloneMode := strings.ToLower(state.str("clone_mode"))
	if cloneMode != "full" {
		cloneMode = "linked"
	}

	params := &clonepkg.CloneParams{
		Name:                 vmName,
		Template:             templateName,
		SourceQcow2Path:      sourceQcow2Path,
		TemplateType:         templateType,
		CloneMode:            cloneMode,
		VCPU:                 vcpu,
		MaxVCPU:              maxVCPU,
		RAM:                  ram,
		DiskSize:             diskSize,
		Hostname:             hostname,
		User:                 credentialUsername,
		Password:             credentialPassword,
		Autostart:            autostart,
		Freeze:               freeze,
		APIC:                 state.boolean("apic"),
		PAE:                  state.boolean("pae"),
		RTCOffset:            state.str("rtc_offset"),
		RTCStartDate:         NormalizeRTCStartDate(state.str("rtc_startdate")),
		GuestAgent:           guestAgent,
		SMBIOS1:              smbios1,
		UEFI:                 quickCreateUEFI(state.str("boot_type"), templateBootType),
		DiskBus:              diskBus,
		VideoModel:           videoModel,
		SpiceEnabled:         spiceEnabled,
		CPUTopologyMode:      cpuTopologyMode,
		CPULimitPercent:      cpuLimitPercent,
		CPUAffinity:          cpuAffinity,
		FirstBootRebootMode:  firstBootRebootMode,
		SwitchID:             switchID,
		SecurityGroupID:      securityGroupID,
		StoragePoolID:        state.str("storage_pool_id"),
		ExtraDisks:           extraDisks,
		HostDevices:          hostDevices,
		NicModel:             nicModel,
		PreserveFnOSDeviceID: quickCreateBoolValue(state.boolean("preserve_fnos_device_id")),
		FnOSDeviceID:         fnosDeviceID,
		SystemDiskIOPS:       systemDiskIOPS,
		IsAdmin:              true,
		DisableSystemInit:    disableSystemInit,
		StaticIP:             staticIP,
		Gateway:              gateway,
		DNS:                  dns,
		PCIERootPorts:        state.integer("pcie_root_ports"),
		NestedVirt:           state.boolean("nested_virt"),
		KVMHidden:            state.boolean("kvm_hidden"),
		VendorID:             state.str("vendor_id"),
	}

	params.QuickCreate = &clonepkg.QuickCreateMeta{
		Username:           username,
		Operator:           strings.TrimSpace(req.Operator),
		QuotaTemplateID:    tpl.ID,
		ActivationMonths:   activationMonths,
		Lightweight:        lightweight,
		CredentialUsername: credentialUsername,
		CredentialPassword: credentialPassword,
		PasswordGenerated:  passwordGenerated,
		TrafficMode:        quotaReq.TrafficMode,
		TrafficDownGB:      quotaReq.TrafficDownGB,
		TrafficUpGB:        quotaReq.TrafficUpGB,
		TrafficTotalGB:     quotaReq.TrafficTotalGB,
		BandwidthDownMbps:  quotaReq.BandwidthDownMbps,
		BandwidthUpMbps:    quotaReq.BandwidthUpMbps,
		MaxPortForwards:    quotaReq.MaxPortForwards,
		MaxSnapshots:       quotaReq.MaxSnapshots,
		MaxRuntimeHours:    quotaReq.MaxRuntimeHours,
		ExpireAt:           quotaReq.ExpireAt,
	}

	return params, params.QuickCreate, nil
}

// buildQuickCreateCreateParams 以向导产出的 ISO 创建参数为准，仅重设归属、网络与配额元数据。
func buildQuickCreateCreateParams(req QuickCreateRequest) (*vmpkg.CreateVMParams, *clonepkg.QuickCreateMeta, error) {
	username := strings.TrimSpace(req.Username)
	if username == "" {
		return nil, nil, fmt.Errorf("用户不能为空")
	}
	if !req.IsAdmin {
		return nil, nil, fmt.Errorf("仅管理员可按自定义规格开通虚拟机")
	}
	if req.QuotaTemplateID == 0 {
		return nil, nil, fmt.Errorf("必须选择配额模板")
	}

	var user model.User
	if err := model.DB.Where("username = ?", username).First(&user).Error; err != nil {
		return nil, nil, fmt.Errorf("用户不存在: %w", err)
	}
	if user.Role != "user" {
		return nil, nil, fmt.Errorf("只能为普通用户创建虚拟机")
	}

	tpl, err := quota_template.GetQuotaTemplate(req.QuotaTemplateID)
	if err != nil {
		return nil, nil, err
	}

	params := *req.CreateSpec
	state := parseQuickCreateState(tpl.FormState)

	vmName := strings.TrimSpace(req.VMName)
	if vmName == "" {
		vmName = strings.TrimSpace(params.Name)
	}
	if vmName == "" {
		return nil, nil, fmt.Errorf("虚拟机名称不能为空")
	}
	if err := ValidateVMName(vmName); err != nil {
		return nil, nil, err
	}
	if DomainExists(vmName) {
		return nil, nil, fmt.Errorf("虚拟机 '%s' 已存在", vmName)
	}
	if params.VCPU <= 0 {
		return nil, nil, fmt.Errorf("CPU 核心数必须大于 0")
	}
	if params.RAM <= 0 {
		return nil, nil, fmt.Errorf("内存必须大于 0")
	}
	if params.DiskSize <= 0 {
		return nil, nil, fmt.Errorf("磁盘大小必须大于 0")
	}

	switchID, securityGroupID, err := resolveQuickCreateTargetNetwork(username, user, state)
	if err != nil {
		return nil, nil, err
	}
	params.SwitchID = switchID
	params.SecurityGroupID = securityGroupID
	params.Name = vmName
	params.IsAdmin = true
	// 向导里的网口与源地址属于管理员，代目标用户开通时不能沿用，否则越权。
	params.ExtraNics = nil
	params.AllowedIPv4Addresses = ""
	params.AllowedIPv6Addresses = ""
	params.HostDevices = nil

	activationMonths, quotaReq, err := quickCreateQuota(req, tpl, state, vmName)
	if err != nil {
		return nil, nil, err
	}

	params.QuickCreate = &vmpkg.QuickCreateMeta{
		Username:          username,
		Operator:          strings.TrimSpace(req.Operator),
		QuotaTemplateID:   tpl.ID,
		ActivationMonths:  activationMonths,
		Lightweight:       IsLightweightCloudUser(username),
		TrafficMode:       quotaReq.TrafficMode,
		TrafficDownGB:     quotaReq.TrafficDownGB,
		TrafficUpGB:       quotaReq.TrafficUpGB,
		TrafficTotalGB:    quotaReq.TrafficTotalGB,
		BandwidthDownMbps: quotaReq.BandwidthDownMbps,
		BandwidthUpMbps:   quotaReq.BandwidthUpMbps,
		MaxPortForwards:   quotaReq.MaxPortForwards,
		MaxSnapshots:      quotaReq.MaxSnapshots,
		MaxRuntimeHours:   quotaReq.MaxRuntimeHours,
		ExpireAt:          quotaReq.ExpireAt,
	}

	return &params, params.QuickCreate, nil
}

// SubmitQuickCreateVM 构建创建参数并提交异步任务。
// ISO 模式提交 TaskTypeCreate，克隆模式提交 TaskTypeClone。
func SubmitQuickCreateVM(req QuickCreateRequest) (*QuickCreateResult, error) {
	if req.CreateSpec != nil {
		return submitQuickCreateCreate(req)
	}
	params, meta, err := BuildQuickCreateCloneParams(req)
	if err != nil {
		return nil, err
	}
	task, err := taskqueue.SubmitWithStruct(model.TaskTypeClone, params, strings.TrimSpace(req.Operator))
	if err != nil {
		return nil, fmt.Errorf("提交开通任务失败: %w", err)
	}
	return &QuickCreateResult{
		TaskID:             task.ID,
		VMName:             params.Name,
		CredentialUsername: meta.CredentialUsername,
		CredentialPassword: meta.CredentialPassword,
		PasswordGenerated:  meta.PasswordGenerated,
	}, nil
}

func submitQuickCreateCreate(req QuickCreateRequest) (*QuickCreateResult, error) {
	params, meta, err := buildQuickCreateCreateParams(req)
	if err != nil {
		return nil, err
	}
	task, err := taskqueue.SubmitWithStruct(model.TaskTypeCreate, params, strings.TrimSpace(req.Operator))
	if err != nil {
		return nil, fmt.Errorf("提交开通任务失败: %w", err)
	}
	return &QuickCreateResult{
		TaskID:             task.ID,
		VMName:             params.Name,
		CredentialUsername: meta.CredentialUsername,
		CredentialPassword: meta.CredentialPassword,
		PasswordGenerated:  meta.PasswordGenerated,
	}, nil
}

// FinalizeQuickCreateVM 在克隆任务成功后补齐归属、配额、网络、带宽、注册与凭据。
// 依赖步骤均按幂等方式实现，失败重试不会产生重复数据。
func FinalizeQuickCreateVM(vmName string, meta *clonepkg.QuickCreateMeta) error {
	if meta == nil {
		return nil
	}
	vmName = strings.TrimSpace(vmName)
	username := strings.TrimSpace(meta.Username)
	if vmName == "" || username == "" {
		return fmt.Errorf("一键开通缺少虚拟机名称或归属用户")
	}

	if err := AddVMToUser(username, vmName); err != nil {
		return fmt.Errorf("服务器已创建，但写入用户归属失败: %w", err)
	}

	quota, err := UpsertLightweightVMQuota(username, LightweightVMQuotaRequest{
		VMName:            vmName,
		TrafficMode:       meta.TrafficMode,
		TrafficDownGB:     meta.TrafficDownGB,
		TrafficUpGB:       meta.TrafficUpGB,
		TrafficTotalGB:    meta.TrafficTotalGB,
		BandwidthDownMbps: meta.BandwidthDownMbps,
		BandwidthUpMbps:   meta.BandwidthUpMbps,
		MaxPortForwards:   meta.MaxPortForwards,
		MaxSnapshots:      meta.MaxSnapshots,
		MaxRuntimeHours:   meta.MaxRuntimeHours,
		ExpireAt:          meta.ExpireAt,
	})
	if err != nil {
		return fmt.Errorf("服务器已创建，但写入轻量云配额失败: %w", err)
	}

	// 注册记录依赖 VMCache 行，必须同步刷新后再写入。
	if err := RefreshVMCacheByName(vmName); err != nil {
		return fmt.Errorf("服务器已创建，但刷新虚拟机缓存失败: %w", err)
	}

	if meta.Lightweight {
		if err := EnsureLightweightVMNetwork(username, vmName); err != nil {
			return fmt.Errorf("服务器已创建，但绑定专用 VPC 失败: %w", err)
		}
	}

	// 没有专用 VPC 的用户克隆时就没有主网卡，此时无网可限速，不应判定开通失败。
	if err := ApplyLightweightVMBandwidth(vmName); err != nil {
		logger.App.Warn("应用轻量云VM带宽限制失败", "vm", vmName, "error", err)
	}

	if err := EnsureLightweightVMRegistration(username, vmName, quota); err != nil {
		return fmt.Errorf("服务器已创建，但创建注册记录失败: %w", err)
	}

	if strings.TrimSpace(meta.CredentialUsername) != "" && meta.CredentialPassword != "" {
		if err := SaveVMCredential(vmName, meta.CredentialUsername, meta.CredentialPassword, "quick_create", meta.Operator, false); err != nil {
			return fmt.Errorf("服务器已创建，但保存登录凭据失败: %w", err)
		}
	}

	logger.App.Info("一键开通完成", "vm", vmName, "username", username, "quota_template_id", meta.QuotaTemplateID, "lightweight", meta.Lightweight)
	return nil
}
