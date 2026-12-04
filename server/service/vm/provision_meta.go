package vm

import "time"

// QuickCreateMeta 描述“一键开通”在虚拟机创建/克隆结束后需要补齐的云主机元数据。
// 定义在 vm 包是因为创建与克隆两条链路都要携带它，而 clone 包已依赖 vm 包。
type QuickCreateMeta struct {
	Username           string     `json:"username"`                      // 目标用户（虚拟机归属）
	Operator           string     `json:"operator,omitempty"`            // 操作人
	QuotaTemplateID    uint       `json:"quota_template_id,omitempty"`   // 配额模板 ID
	ActivationMonths   int        `json:"activation_months,omitempty"`   // 激活时长（月，0 表示不限）
	Lightweight        bool       `json:"lightweight,omitempty"`         // 是否轻量云用户
	CredentialUsername string     `json:"credential_username,omitempty"` // 登录用户名
	CredentialPassword string     `json:"credential_password,omitempty"` // 登录密码
	PasswordGenerated  bool       `json:"password_generated,omitempty"`  // 密码是否为服务端自动生成
	TrafficMode        string     `json:"traffic_mode,omitempty"`
	TrafficDownGB      float64    `json:"traffic_down_gb,omitempty"`
	TrafficUpGB        float64    `json:"traffic_up_gb,omitempty"`
	TrafficTotalGB     float64    `json:"traffic_total_gb,omitempty"`
	BandwidthDownMbps  int        `json:"bandwidth_down_mbps,omitempty"`
	BandwidthUpMbps    int        `json:"bandwidth_up_mbps,omitempty"`
	MaxPortForwards    int        `json:"max_port_forwards,omitempty"`
	MaxSnapshots       int        `json:"max_snapshots,omitempty"`
	MaxRuntimeHours    int        `json:"max_runtime_hours,omitempty"`
	ExpireAt           *time.Time `json:"expire_at,omitempty"`
}
