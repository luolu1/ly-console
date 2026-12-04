package template

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"ly_console/config"
)

// HostImageInfo 宿主机本地镜像信息（镜像管理页展示与归类编辑）。
type HostImageInfo struct {
	Name         string `json:"name"`
	DisplayName  string `json:"display_name"`
	Path         string `json:"path"`
	Type         string `json:"type"`
	Arch         string `json:"arch,omitempty"`
	Category     string `json:"category"`
	BootType     string `json:"boot_type,omitempty"`
	Size         string `json:"size"`
	SizeBytes    int64  `json:"size_bytes"`
	ModifiedAt   string `json:"modified_at"`
	CloneVisible bool   `json:"clone_visible"`
	Disabled     bool   `json:"disabled"`
	Pool         string `json:"pool,omitempty"`
	OSType       string `json:"os_type,omitempty"`
	OSVariant    string `json:"os_variant,omitempty"`
	MinDisk      int    `json:"min_disk,omitempty"`
}

// ListHostDiskImages 扫描模板目录中的本地磁盘镜像文件。
func ListHostDiskImages() ([]HostImageInfo, error) {
	templateDir := strings.TrimSpace(config.GlobalConfig.TemplateDir)
	if templateDir == "" {
		return nil, fmt.Errorf("模板目录未配置")
	}
	var images []HostImageInfo
	walkErr := filepath.WalkDir(templateDir, func(path string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if entry.IsDir() {
			if path != templateDir && strings.HasPrefix(entry.Name(), "_") {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.EqualFold(filepath.Ext(entry.Name()), ".qcow2") {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return nil
		}
		relPath, err := filepath.Rel(templateDir, path)
		if err != nil {
			return nil
		}
		name := strings.TrimSuffix(relPath, filepath.Ext(relPath))
		row := HostImageInfo{
			Name:       name,
			Path:       path,
			SizeBytes:  info.Size(),
			Size:       formatHostImageSize(info.Size()),
			ModifiedAt: info.ModTime().Format("2006-01-02 15:04:05"),
		}
		if meta := loadTemplateMeta(path); meta != nil {
			row.DisplayName = strings.TrimSpace(meta.DisplayName)
			row.Type = strings.TrimSpace(meta.Type)
			row.Arch = strings.TrimSpace(meta.Arch)
			row.Category = strings.TrimSpace(meta.Category)
			row.BootType = strings.TrimSpace(meta.BootType)
			row.CloneVisible = meta.CloneVisible
			row.Disabled = meta.Disabled
		}
		if row.Type == "" {
			row.Type = detectTemplateTypeFromName(name)
		}
		if row.DisplayName == "" {
			row.DisplayName = name
		}
		images = append(images, row)
		return nil
	})
	if walkErr != nil {
		return nil, walkErr
	}
	sort.Slice(images, func(i, j int) bool { return images[i].Path < images[j].Path })
	return images, nil
}

// UpdateHostImageFields 宿主机本地磁盘镜像可编辑字段。
type UpdateHostImageFields struct {
	DisplayName string
	Type        string
	Arch        string
	Category    string
}

// UpdateHostImage 更新本地磁盘镜像的展示名称 / 系统类型 / 归类，保留其余元数据。
func UpdateHostImage(imageName string, fields UpdateHostImageFields) error {
	imageName = strings.TrimSpace(imageName)
	if imageName == "" {
		return fmt.Errorf("镜像名称不能为空")
	}
	templatePath, err := EnsureTemplatePath(imageName)
	if err != nil {
		return err
	}
	meta := loadTemplateMeta(templatePath)
	if meta == nil {
		normalized := normalizeLoadedTemplateMeta(imageName, templatePath, nil, false)
		meta = &normalized
	}
	if strings.TrimSpace(meta.Type) == "" {
		meta.Type = detectTemplateTypeFromName(imageName)
	}
	if strings.TrimSpace(fields.Type) != "" {
		normalizedType := normalizeTemplateType(fields.Type)
		if normalizedType == "" {
			return fmt.Errorf("无效的系统类型: %s", fields.Type)
		}
		meta.Type = normalizedType
	}
	if strings.TrimSpace(fields.DisplayName) != "" {
		meta.DisplayName = strings.TrimSpace(fields.DisplayName)
	}
	if strings.TrimSpace(fields.Arch) != "" {
		normalizedArch := normalizeTemplateArch(fields.Arch)
		if normalizedArch == "" {
			return fmt.Errorf("无效的系统架构: %s", fields.Arch)
		}
		meta.Arch = normalizedArch
	}
	if strings.TrimSpace(fields.Category) != "" {
		if err := ValidateTemplateCategory(meta.Type, fields.Category); err != nil {
			return err
		}
		meta.Category = normalizeTemplateCategoryForName(meta.Type, fields.Category, imageName)
	}
	return saveTemplateMeta(templatePath, meta)
}

func formatHostImageSize(sizeBytes int64) string {
	const gib = float64(1 << 30)
	if sizeBytes >= 1<<30 {
		return fmt.Sprintf("%.1f GB", float64(sizeBytes)/gib)
	}
	const mib = float64(1 << 20)
	return fmt.Sprintf("%.1f MB", float64(sizeBytes)/mib)
}
