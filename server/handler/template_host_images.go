package handler

import (
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"

	"ly_console/service"
	templatepkg "ly_console/service/template"
)

// GetTemplateHostImages 列出宿主机本地目录中的安装 ISO / 磁盘镜像（仅管理员）。
func GetTemplateHostImages(c *gin.Context) {
	category := c.DefaultQuery("category", "disk")
	switch category {
	case "iso":
		isos, err := service.GetAllISOs()
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"code": 500, "message": "获取宿主机 ISO 失败: " + err.Error()})
			return
		}
		rows := make([]templatepkg.HostImageInfo, 0, len(isos))
		for _, iso := range isos {
			row := templatepkg.HostImageInfo{
				Name:      iso.Name,
				Path:      iso.Path,
				Size:      iso.Size,
				SizeBytes: iso.SizeBytes,
				Pool:      iso.Pool,
				OSType:    iso.OSType,
				OSVariant: iso.OSVariant,
				MinDisk:   iso.MinDisk,
			}
			if info, statErr := os.Stat(iso.Path); statErr == nil {
				row.ModifiedAt = info.ModTime().Format("2006-01-02 15:04:05")
			}
			rows = append(rows, row)
		}
		c.JSON(http.StatusOK, gin.H{"code": 200, "message": "ok", "data": rows})
	case "disk":
		rows, err := templatepkg.ListHostDiskImages()
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"code": 500, "message": "获取宿主机磁盘镜像失败: " + err.Error()})
			return
		}
		c.JSON(http.StatusOK, gin.H{"code": 200, "message": "ok", "data": rows})
	default:
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": "无效的镜像类别，支持: iso, disk"})
	}
}

// UpdateTemplateHostImage 编辑本地磁盘镜像的展示名称 / 系统类型 / 归类（仅管理员）。
func UpdateTemplateHostImage(c *gin.Context) {
	var req struct {
		Name        string `json:"name" binding:"required"`
		DisplayName string `json:"display_name"`
		Type        string `json:"type"`
		Arch        string `json:"arch"`
		Category    string `json:"category"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": "参数错误"})
		return
	}
	if err := templatepkg.UpdateHostImage(strings.TrimSpace(req.Name), templatepkg.UpdateHostImageFields{
		DisplayName: req.DisplayName,
		Type:        req.Type,
		Arch:        req.Arch,
		Category:    req.Category,
	}); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 200, "message": "镜像信息已更新"})
}
