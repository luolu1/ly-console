package quota_template

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"ly_console/model"
)

func ListQuotaTemplates(enabledOnly bool) ([]model.QuotaTemplate, error) {
	var templates []model.QuotaTemplate
	query := model.DB.Order("is_default DESC, id ASC")
	if enabledOnly {
		query = query.Where("enabled = ?", true)
	}
	if err := query.Find(&templates).Error; err != nil {
		return nil, err
	}
	return templates, nil
}

func GetQuotaTemplate(id uint) (*model.QuotaTemplate, error) {
	var template model.QuotaTemplate
	if err := model.DB.First(&template, id).Error; err != nil {
		return nil, fmt.Errorf("配额模板不存在: %w", err)
	}
	return &template, nil
}

func CreateQuotaTemplate(template *model.QuotaTemplate) error {
	template.Name = strings.TrimSpace(template.Name)
	if template.Name == "" {
		template.Name = generateQuotaTemplateName()
	}
	if template.VCPU <= 0 {
		return fmt.Errorf("CPU 核心数必须大于 0")
	}
	template.TrafficMode = normalizeQuotaTemplateTrafficMode(template.TrafficMode, template.TrafficTotalGB, template.TrafficDownGB, template.TrafficUpGB)
	if template.RAMMB <= 0 {
		return fmt.Errorf("内存必须大于 0")
	}
	if template.DiskGB <= 0 {
		template.DiskGB = 40
	}
	if err := validateQuotaTemplateExtras(template); err != nil {
		return err
	}

	var existing model.QuotaTemplate
	if err := model.DB.Where("name = ?", template.Name).First(&existing).Error; err == nil {
		return fmt.Errorf("模板名称 '%s' 已存在", template.Name)
	}

	if template.IsDefault {
		model.DB.Model(&model.QuotaTemplate{}).Where("is_default = ?", true).Update("is_default", false)
	}

	return model.DB.Create(template).Error
}

func UpdateQuotaTemplate(id uint, updates *model.QuotaTemplate) error {
	var template model.QuotaTemplate
	if err := model.DB.First(&template, id).Error; err != nil {
		return fmt.Errorf("配额模板不存在: %w", err)
	}

	if updates.Name != "" {
		updates.Name = strings.TrimSpace(updates.Name)
		if updates.Name != template.Name {
			var existing model.QuotaTemplate
			if err := model.DB.Where("name = ? AND id != ?", updates.Name, id).First(&existing).Error; err == nil {
				return fmt.Errorf("模板名称 '%s' 已存在", updates.Name)
			}
		}
	}

	if updates.IsDefault && !template.IsDefault {
		model.DB.Model(&model.QuotaTemplate{}).Where("id != ?", id).Update("is_default", false)
	}
	updates.TrafficMode = normalizeQuotaTemplateTrafficMode(updates.TrafficMode, updates.TrafficTotalGB, updates.TrafficDownGB, updates.TrafficUpGB)

	if updates.ActivationMonths != 0 {
		if err := ValidateActivationMonths(updates.ActivationMonths); err != nil {
			return err
		}
	}
	if strings.TrimSpace(updates.SourceQcow2Path) != "" {
		if err := ValidateQuotaTemplateSourceQcow2Path(updates.SourceQcow2Path); err != nil {
			return err
		}
	}
	if strings.TrimSpace(updates.PCIDevices) != "" {
		if err := ValidateQuotaTemplatePCIDevices(updates.PCIDevices); err != nil {
			return err
		}
	}

	return model.DB.Model(&template).Updates(updates).Error
}

func DeleteQuotaTemplate(id uint) error {
	var template model.QuotaTemplate
	if err := model.DB.First(&template, id).Error; err != nil {
		return fmt.Errorf("配额模板不存在: %w", err)
	}

	if template.IsDefault {
		return fmt.Errorf("不能删除默认模板")
	}

	var count int64
	model.DB.Model(&model.LightweightVMRegistration{}).Where("quota_template_id = ?", id).Count(&count)
	if count > 0 {
		return fmt.Errorf("该模板正在被 %d 个虚拟机使用，无法删除", count)
	}

	return model.DB.Delete(&template).Error
}

var quotaTemplatePCIAddressRegexp = regexp.MustCompile(`^[0-9a-fA-F]{4}:[0-9a-fA-F]{2}:[0-9a-fA-F]{2}\.[0-9a-fA-F]$`)

// ValidateActivationMonths 校验激活时长（月），仅允许 0/1/3/6/12。
func ValidateActivationMonths(months int) error {
	switch months {
	case 0, 1, 3, 6, 12:
		return nil
	default:
		return fmt.Errorf("激活时长仅支持 0、1、3、6、12 个月（0 表示不限）")
	}
}

// ValidateQuotaTemplateSourceQcow2Path 校验自定义源镜像路径（空值表示使用模板默认镜像）。
func ValidateQuotaTemplateSourceQcow2Path(path string) error {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil
	}
	if !filepath.IsAbs(path) {
		return fmt.Errorf("自定义源镜像路径必须是绝对路径")
	}
	if !strings.EqualFold(filepath.Ext(path), ".qcow2") {
		return fmt.Errorf("自定义源镜像必须是 .qcow2 文件")
	}
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("自定义源镜像不存在或不可访问: %s", path)
	}
	if info.IsDir() {
		return fmt.Errorf("自定义源镜像路径不能是目录: %s", path)
	}
	return nil
}

// ValidateQuotaTemplatePCIDevices 校验 PCI 直通设备 JSON（数组，每项含 pci_address）。
func ValidateQuotaTemplatePCIDevices(raw string) error {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	var devices []struct {
		PCIAddress string `json:"pci_address"`
	}
	if err := json.Unmarshal([]byte(raw), &devices); err != nil {
		return fmt.Errorf("PCI 直通设备配置必须是 JSON 数组: %w", err)
	}
	if len(devices) == 0 {
		return fmt.Errorf("PCI 直通设备配置不能为空数组")
	}
	for _, device := range devices {
		address := strings.TrimSpace(device.PCIAddress)
		if address == "" {
			return fmt.Errorf("PCI 直通设备缺少 pci_address")
		}
		if !quotaTemplatePCIAddressRegexp.MatchString(address) {
			return fmt.Errorf("PCI 直通设备地址格式无效: %s（示例：0000:01:00.0）", address)
		}
	}
	return nil
}

func validateQuotaTemplateExtras(template *model.QuotaTemplate) error {
	if err := ValidateActivationMonths(template.ActivationMonths); err != nil {
		return err
	}
	if err := ValidateQuotaTemplateSourceQcow2Path(template.SourceQcow2Path); err != nil {
		return err
	}
	return ValidateQuotaTemplatePCIDevices(template.PCIDevices)
}

func generateQuotaTemplateName() string {
	buf := make([]byte, 4)
	if _, err := rand.Read(buf); err != nil {
		return fmt.Sprintf("tpl-%d", time.Now().UnixNano())
	}
	return fmt.Sprintf("tpl-%x", buf)
}

// normalizeQuotaTemplateTrafficMode 只配置了总量（未单独设置上下行）时统一按总量模式，
// 防止单向模式吞掉总量配额。
func normalizeQuotaTemplateTrafficMode(mode string, totalGB, downGB, upGB float64) string {
	normalized := strings.ToLower(strings.TrimSpace(mode))
	if normalized == "" || normalized == "bidirectional_total" {
		normalized = "total"
	}
	if normalized != "total" && totalGB > 0 && downGB <= 0 && upGB <= 0 {
		normalized = "total"
	}
	return normalized
}
