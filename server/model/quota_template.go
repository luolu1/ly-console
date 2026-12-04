package model

import "time"

type QuotaTemplate struct {
	ID                uint    `json:"id" gorm:"primaryKey"`
	Name              string  `json:"name" gorm:"uniqueIndex;size:128;not null"`
	DisplayName       string  `json:"display_name" gorm:"size:255"`
	Description       string  `json:"description" gorm:"type:text"`
	VCPU              int     `json:"vcpu" gorm:"column:v_cpu;not null"`
	RAMMB             int     `json:"ram_mb" gorm:"column:ram_mb;not null"`
	DiskGB            int     `json:"disk_gb" gorm:"column:disk_gb;not null;default:40"`
	TrafficMode       string  `json:"traffic_mode" gorm:"size:32;not null;default:'bidirectional_total'"`
	TrafficDownGB     float64 `json:"traffic_down_gb" gorm:"default:0"`
	TrafficUpGB       float64 `json:"traffic_up_gb" gorm:"default:0"`
	TrafficTotalGB    float64 `json:"traffic_total_gb" gorm:"default:0"`
	BandwidthDownMbps int     `json:"bandwidth_down_mbps" gorm:"default:0"`
	BandwidthUpMbps   int     `json:"bandwidth_up_mbps" gorm:"default:0"`
	MaxPortForwards   int     `json:"max_port_forwards" gorm:"default:10"`
	MaxSnapshots      int     `json:"max_snapshots" gorm:"default:3"`
	MaxRuntimeHours   int     `json:"max_runtime_hours" gorm:"default:0"`

	// 新增：镜像设置
	TemplateName string `json:"template_name" gorm:"size:255;default:''"`
	// 新增：自定义源镜像（非空时覆盖 TemplateDir/<模板名>.qcow2）
	SourceQcow2Path string `json:"source_qcow2_path" gorm:"size:512;default:''"`

	// 新增：开通策略
	PCIDevices       string `json:"pci_devices" gorm:"type:text;default:''"`
	ActivationMonths int    `json:"activation_months" gorm:"default:0"`

	// 新增：网络设置
	NetworkMode string `json:"network_mode" gorm:"size:32;default:'bridge'"`
	BridgeName  string `json:"bridge_name" gorm:"size:64;default:''"`
	StaticIP    string `json:"static_ip" gorm:"size:64;default:''"`

	// 新增：存储设置
	StoragePoolName string `json:"storage_pool_name" gorm:"size:128;default:'default'"`
	DiskBus         string `json:"disk_bus" gorm:"size:16;default:'virtio'"`

	// 新增：系统配置
	RootPassword    string `json:"root_password" gorm:"size:255;default:''"`
	SSHKey          string `json:"ssh_key" gorm:"type:text;default:''"`
	HostnamePattern string `json:"hostname_pattern" gorm:"size:64;default:'vm-{id}'"`

	// 新增：硬件配置
	VideoModel string `json:"video_model" gorm:"size:32;default:'virtio'"`
	NicModel   string `json:"nic_model" gorm:"size:32;default:'virtio'"`
	CPUMode    string `json:"cpu_mode" gorm:"size:32;default:'host-model'"`

	// 新增：虚拟化引擎
	VirtType    string `json:"virt_type" gorm:"size:16;default:'kvm'"`
	Arch        string `json:"arch" gorm:"size:16;default:'x86_64'"`
	MachineType string `json:"machine_type" gorm:"size:32;default:'q35'"`
	BootType    string `json:"boot_type" gorm:"size:16;default:'uefi'"`

	// 新增：系统行为
	Watchdog string `json:"watchdog" gorm:"size:32;default:'none'"`

	// 新增：磁盘高级配置
	DiskCache string `json:"disk_cache" gorm:"size:16;default:'none'"`
	DiskIO    string `json:"disk_io" gorm:"size:16;default:'native'"`

	// 新增：CPU高级配置
	CPUTopologyMode   string `json:"cpu_topology_mode" gorm:"size:16;default:'auto'"`
	CPUSockets        int    `json:"cpu_sockets" gorm:"default:0"`
	CPUCores          int    `json:"cpu_cores" gorm:"default:0"`
	CPUThreads        int    `json:"cpu_threads" gorm:"default:0"`
	CPUHotplugEnabled bool   `json:"cpu_hotplug_enabled" gorm:"default:false"`

	// 新增：内存高级配置
	MemoryHotplugEnabled bool `json:"memory_hotplug_enabled" gorm:"default:false"`
	MemoryMaxMB          int  `json:"memory_max_mb" gorm:"default:0"`

	FormState string `json:"form_state" gorm:"type:text"`

	// 新增：高级选项
	Autostart       bool `json:"autostart" gorm:"default:false"`
	CPULimitPercent int  `json:"cpu_limit_percent" gorm:"default:0"`

	IsDefault bool      `json:"is_default" gorm:"default:false"`
	Enabled   bool      `json:"enabled" gorm:"default:true"`
	CreatedBy string    `json:"created_by" gorm:"size:64"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func (QuotaTemplate) TableName() string {
	return "quota_templates"
}
