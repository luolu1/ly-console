package handler

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"ly_console/model"
	"ly_console/service/quota_template"
)

func GetQuotaTemplateList(c *gin.Context) {
	enabledOnly := c.Query("enabled") == "true"
	templates, err := quota_template.ListQuotaTemplates(enabledOnly)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"code":    500,
			"message": "获取配额模板列表失败: " + err.Error(),
		})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "ok",
		"data":    templates,
	})
}

func GetQuotaTemplate(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "无效的模板ID",
		})
		return
	}
	
	template, err := quota_template.GetQuotaTemplate(uint(id))
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"code":    404,
			"message": err.Error(),
		})
		return
	}
	
	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "ok",
		"data":    template,
	})
}

func CreateQuotaTemplate(c *gin.Context) {
	var template model.QuotaTemplate
	if err := c.ShouldBindJSON(&template); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "参数错误: " + err.Error(),
		})
		return
	}
	
	username, _ := c.Get("username")
	template.CreatedBy = username.(string)
	
	if err := quota_template.CreateQuotaTemplate(&template); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": err.Error(),
		})
		return
	}
	
	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "配额模板已创建",
		"data":    template,
	})
}

func UpdateQuotaTemplate(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "无效的模板ID",
		})
		return
	}
	
	var updates model.QuotaTemplate
	if err := c.ShouldBindJSON(&updates); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "参数错误: " + err.Error(),
		})
		return
	}
	
	if err := quota_template.UpdateQuotaTemplate(uint(id), &updates); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": err.Error(),
		})
		return
	}
	
	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "配额模板已更新",
	})
}

func DeleteQuotaTemplate(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": "无效的模板ID",
		})
		return
	}
	
	if err := quota_template.DeleteQuotaTemplate(uint(id)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    400,
			"message": err.Error(),
		})
		return
	}
	
	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "配额模板已删除",
	})
}
