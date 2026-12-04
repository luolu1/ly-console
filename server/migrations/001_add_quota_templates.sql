-- 配额模板表
CREATE TABLE IF NOT EXISTS quota_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name VARCHAR(128) NOT NULL UNIQUE,
    display_name VARCHAR(255),
    description TEXT,
    vcpu INTEGER NOT NULL,
    ram_mb INTEGER NOT NULL,
    disk_gb INTEGER NOT NULL DEFAULT 40,
    traffic_mode VARCHAR(32) NOT NULL DEFAULT 'bidirectional_total',
    traffic_down_gb REAL DEFAULT 0,
    traffic_up_gb REAL DEFAULT 0,
    traffic_total_gb REAL DEFAULT 0,
    bandwidth_down_mbps INTEGER DEFAULT 0,
    bandwidth_up_mbps INTEGER DEFAULT 0,
    max_port_forwards INTEGER DEFAULT 10,
    max_snapshots INTEGER DEFAULT 3,
    max_runtime_hours INTEGER DEFAULT 0,
    is_default BOOLEAN DEFAULT FALSE,
    enabled BOOLEAN DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 添加配额模板ID到注册表
ALTER TABLE lightweight_vm_registrations ADD COLUMN quota_template_id INTEGER DEFAULT 0;

-- 创建默认配额模板
INSERT INTO quota_templates (name, display_name, description, vcpu, ram_mb, disk_gb, traffic_total_gb, bandwidth_down_mbps, bandwidth_up_mbps, is_default, enabled, created_by)
VALUES 
('2c-2g-500g', '2C-2G-500G', '2核2G内存，500GB月流量', 2, 2048, 40, 500, 100, 50, TRUE, TRUE, 'system'),
('4c-4g-1000g', '4C-4G-1000G', '4核4G内存，1TB月流量', 4, 4096, 60, 1000, 200, 100, FALSE, TRUE, 'system'),
('8c-8g-2000g', '8C-8G-2000G', '8核8G内存，2TB月流量', 8, 8192, 100, 2000, 500, 200, FALSE, TRUE, 'system');
