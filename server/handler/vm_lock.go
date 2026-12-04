package handler

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"ly_console/service"
)

// LockVM 锁定虚拟机
func LockVM(c *gin.Context) {
	name := c.Param("name")
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "虚拟机名称不能为空",
		})
		return
	}

	username, _ := c.Get("username")
	usernameStr, _ := username.(string)

	if err := service.LockVM(name, usernameStr); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"code":    500,
			"message": "锁定虚拟机失败: " + err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "虚拟机已锁定",
	})
}

// UnlockVM 解锁虚拟机（需要二次验证）
func UnlockVM(c *gin.Context) {
	if !requireHighRiskVerification(c, "unlock_vm") {
		return
	}

	name := c.Param("name")
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "虚拟机名称不能为空",
		})
		return
	}

	username, _ := c.Get("username")
	usernameStr, _ := username.(string)

	if err := service.UnlockVM(name, usernameStr); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"code":    500,
			"message": "解锁虚拟机失败: " + err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "虚拟机已解锁",
	})
}

// GetVMLockStatus 获取虚拟机锁定状态
func GetVMLockStatus(c *gin.Context) {
	name := c.Param("name")
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "虚拟机名称不能为空",
		})
		return
	}

	lockInfo := service.GetVMLockInfo(name)

	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "ok",
		"data":    lockInfo,
	})
}

// PauseVM 管理员暂停虚拟机：关机 + 锁定（仅管理员可操作），轻量云 VM 额外收回用户访问权限。
func PauseVM(c *gin.Context) {
	name := strings.TrimSpace(c.Param("name"))
	username, _ := c.Get("username")
	usernameStr := fmt.Sprint(username)
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": "缺少虚拟机名称"})
		return
	}
	if _, err := service.GetVM(name); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": 404, "message": "虚拟机不存在"})
		return
	}
	if service.IsLightweightCloudVM(name) {
		if err := service.PauseLightweightVM(name, "manual"); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": err.Error()})
			return
		}
	} else if err := service.PauseVM(name, usernameStr, "manual"); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 200, "message": "虚拟机已暂停（仅管理员可操作）"})
}

// ResumeVM 管理员恢复被暂停的虚拟机（解除锁定与暂停标记）。
func ResumeVM(c *gin.Context) {
	name := strings.TrimSpace(c.Param("name"))
	username, _ := c.Get("username")
	usernameStr := fmt.Sprint(username)
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": "缺少虚拟机名称"})
		return
	}
	if service.IsLightweightCloudVM(name) {
		if err := service.ResumeLightweightVM(name); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": err.Error()})
			return
		}
	} else if err := service.ResumePausedVM(name, usernameStr); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 200, "message": "虚拟机已恢复"})
}
