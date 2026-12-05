package main

import (
	"fmt"
	"log"
	"os"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

type QuotaTemplate struct {
	ID                uint    `gorm:"primaryKey"`
	Name              string  `gorm:"uniqueIndex;size:128;not null"`
	DisplayName       string  `gorm:"size:255"`
	Description       string  `gorm:"type:text"`
	VCPU              int     `gorm:"not null"`
	RAMMB             int     `gorm:"column:ram_mb;not null"`
	DiskGB            int     `gorm:"column:disk_gb;not null;default:40"`
	TrafficMode       string  `gorm:"size:32;not null;default:'bidirectional_total'"`
	TrafficDownGB     float64 `gorm:"column:traffic_down_gb;default:0"`
	TrafficUpGB       float64 `gorm:"column:traffic_up_gb;default:0"`
	TrafficTotalGB    float64 `gorm:"column:traffic_total_gb;default:0"`
	BandwidthDownMbps int     `gorm:"column:bandwidth_down_mbps;default:0"`
	BandwidthUpMbps   int     `gorm:"column:bandwidth_up_mbps;default:0"`
	MaxPortForwards   int     `gorm:"column:max_port_forwards;default:10"`
	MaxSnapshots      int     `gorm:"column:max_snapshots;default:3"`
	MaxRuntimeHours   int     `gorm:"column:max_runtime_hours;default:0"`
	IsDefault         bool    `gorm:"column:is_default;default:false"`
	Enabled           bool    `gorm:"default:true"`
	CreatedBy         string  `gorm:"size:64"`
}

func (QuotaTemplate) TableName() string {
	return "quota_templates"
}

func main() {
	dbPath := os.Getenv("KVM_DB_PATH")
	if dbPath == "" {
		dbPath = "/opt/ly-cloud/data/ly-cloud.db"
	}
	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{})
	if err != nil {
		log.Fatal(err)
	}

	fmt.Println("=== 执行迁移 ===")
	
	if err := db.AutoMigrate(&QuotaTemplate{}); err != nil {
		log.Fatal("创建表失败:", err)
	}
	fmt.Println("✓ 创建 quota_templates 表")

	if err := db.Exec("ALTER TABLE lightweight_vm_registrations ADD COLUMN quota_template_id INTEGER DEFAULT 0").Error; err != nil {
		if err.Error() != "duplicate column name: quota_template_id" {
			fmt.Println("⚠ 添加字段警告:", err)
		}
	}
	fmt.Println("✓ 添加 quota_template_id 字段到 lightweight_vm_registrations")

	var count int64
	db.Model(&QuotaTemplate{}).Count(&count)
	if count == 0 {
		templates := []QuotaTemplate{
			{
				Name:              "2c-2g-500g",
				DisplayName:       "2C-2G-500G",
				Description:       "2核2G内存，500GB月流量",
				VCPU:              2,
				RAMMB:             2048,
				DiskGB:            40,
				TrafficTotalGB:    500,
				BandwidthDownMbps: 100,
				BandwidthUpMbps:   50,
				IsDefault:         true,
				Enabled:           true,
				CreatedBy:         "system",
			},
			{
				Name:              "4c-4g-1000g",
				DisplayName:       "4C-4G-1000G",
				Description:       "4核4G内存，1TB月流量",
				VCPU:              4,
				RAMMB:             4096,
				DiskGB:            60,
				TrafficTotalGB:    1000,
				BandwidthDownMbps: 200,
				BandwidthUpMbps:   100,
				IsDefault:         false,
				Enabled:           true,
				CreatedBy:         "system",
			},
			{
				Name:              "8c-8g-2000g",
				DisplayName:       "8C-8G-2000G",
				Description:       "8核8G内存，2TB月流量",
				VCPU:              8,
				RAMMB:             8192,
				DiskGB:            100,
				TrafficTotalGB:    2000,
				BandwidthDownMbps: 500,
				BandwidthUpMbps:   200,
				IsDefault:         false,
				Enabled:           true,
				CreatedBy:         "system",
			},
		}
		
		for _, t := range templates {
			if err := db.Create(&t).Error; err != nil {
				log.Fatal("创建默认模板失败:", err)
			}
			fmt.Printf("✓ 创建模板: %s\n", t.DisplayName)
		}
	} else {
		fmt.Println("✓ 跳过创建默认模板（已存在）")
	}

	fmt.Println("\n=== 迁移完成 ===")
	fmt.Println("查询现有模板:")
	var templates []QuotaTemplate
	db.Find(&templates)
	for _, t := range templates {
		fmt.Printf("  - %s (%dC%dG, 流量%dGB, 带宽%d/%dMbps)\n",
			t.DisplayName, t.VCPU, t.RAMMB/1024, int(t.TrafficTotalGB), t.BandwidthDownMbps, t.BandwidthUpMbps)
	}
}
