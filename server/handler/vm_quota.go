package handler

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"ly_console/logger"
	"ly_console/service/lightweight"
)

type UpdateVMQuotaRequest struct {
	TrafficMode       string     `json:"traffic_mode"`
	TrafficDownGB     float64    `json:"traffic_down_gb"`
	TrafficUpGB       float64    `json:"traffic_up_gb"`
	TrafficTotalGB    float64    `json:"traffic_total_gb"`
	BandwidthDownMbps int        `json:"bandwidth_down_mbps"`
	BandwidthUpMbps   int        `json:"bandwidth_up_mbps"`
	MaxPortForwards   int        `json:"max_port_forwards"`
	MaxSnapshots      int        `json:"max_snapshots"`
	MaxRuntimeHours   int        `json:"max_runtime_hours"`
	ExpireAt          *time.Time `json:"expire_at"`
}

func UpdateVMQuota(c *gin.Context) {
	vmName := c.Param("name")
	if vmName == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "虚拟机名称不能为空",
		})
		return
	}
	
	var req UpdateVMQuotaRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "参数错误: " + err.Error(),
		})
		return
	}
	
	username, _ := c.Get("username")
	operator := username.(string)
	
	quota, err := lightweight.UpdateVMQuotaByName(vmName, req.TrafficMode, req.TrafficDownGB, req.TrafficUpGB, req.TrafficTotalGB,
		req.BandwidthDownMbps, req.BandwidthUpMbps, req.MaxPortForwards, req.MaxSnapshots, req.MaxRuntimeHours, req.ExpireAt)
	if err != nil {
		logger.App.Error("更新VM配额失败", "vm", vmName, "operator", operator, "error", err)
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": err.Error(),
		})
		return
	}
	
	logger.App.Info("VM配额已更新", "vm", vmName, "operator", operator)
	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "VM配额已更新",
		"data":    quota,
	})
}
