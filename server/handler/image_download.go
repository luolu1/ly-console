package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"ly_console/model"
	"ly_console/service"
	"ly_console/service/imagedownload"
	"ly_console/taskqueue"
)

func QueueRemoteImageDownload(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, imagedownload.MaxJSONBytes)
	var request imagedownload.Request
	if err := c.ShouldBindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": "下载参数无效或请求过大"})
		return
	}
	username := c.GetString("username")
	if err := service.ValidateImageDownload(username, request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": 400, "message": "无法提交镜像下载: " + err.Error()})
		return
	}
	if !requireHighRiskVerification(c, "download_image") {
		return
	}
	task, err := taskqueue.SubmitWithStruct(model.TaskTypeImageDownload, request, username)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"code": 503, "message": "下载任务提交失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 200, "message": "镜像下载任务已加入队列", "data": gin.H{"task_id": task.ID}})
}
