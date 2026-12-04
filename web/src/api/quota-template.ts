import apiClient from './client'

export interface QuotaTemplate {
  id: number
  name: string
  display_name: string
  description: string
  vcpu: number
  ram_mb: number
  disk_gb: number
  traffic_mode: string
  traffic_down_gb: number
  traffic_up_gb: number
  traffic_total_gb: number
  bandwidth_down_mbps: number
  bandwidth_up_mbps: number
  max_port_forwards: number
  max_snapshots: number
  max_runtime_hours: number
  
  // 镜像设置
  template_name: string
  source_qcow2_path: string
  pci_devices: string
  activation_months: number
  
  // 网络设置
  network_mode: string
  bridge_name: string
  static_ip: string
  
  // 存储设置
  storage_pool_name: string
  disk_bus: string
  
  // 系统配置
  root_password: string
  ssh_key: string
  hostname_pattern: string
  
  // 硬件配置
  video_model: string
  nic_model: string
  cpu_mode: string
  
  // 虚拟化引擎
  virt_type: string
  arch: string
  machine_type: string
  boot_type: string
  
  // 系统行为
  watchdog: string
  
  // 磁盘高级配置
  disk_cache: string
  disk_io: string
  
  // CPU高级配置
  cpu_topology_mode: string
  cpu_sockets: number
  cpu_cores: number
  cpu_threads: number
  cpu_hotplug_enabled: boolean
  
  // 内存高级配置
  memory_hotplug_enabled: boolean
  memory_max_mb: number
  
  // 高级选项
  autostart: boolean
  cpu_limit_percent: number
  
  // 完整的表单状态（JSON）
  form_state: string
  
  is_default: boolean
  enabled: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export interface QuotaTemplatePayload {
  name: string
  display_name: string
  description?: string
  vcpu: number
  ram_mb: number
  disk_gb: number
  traffic_mode: string
  traffic_down_gb: number
  traffic_up_gb: number
  traffic_total_gb: number
  bandwidth_down_mbps: number
  bandwidth_up_mbps: number
  max_port_forwards: number
  max_snapshots: number
  source_qcow2_path?: string
  pci_devices?: string
  activation_months?: number
  is_default?: boolean
  enabled?: boolean
}

export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

export function getQuotaTemplateList(enabledOnly = false) {
  return apiClient.get<ApiResponse<QuotaTemplate[]>>('/quota-template', {
    params: { enabled: enabledOnly },
  })
}

export function getQuotaTemplate(id: number) {
  return apiClient.get<ApiResponse<QuotaTemplate>>(`/quota-template/${id}`)
}

export function createQuotaTemplate(data: QuotaTemplatePayload) {
  return apiClient.post<ApiResponse<QuotaTemplate>>('/quota-template', data)
}

export function updateQuotaTemplate(id: number, data: Partial<QuotaTemplatePayload>) {
  return apiClient.put<ApiResponse<unknown>>(`/quota-template/${id}`, data)
}

export function deleteQuotaTemplate(id: number) {
  return apiClient.delete<ApiResponse<unknown>>(`/quota-template/${id}`)
}
