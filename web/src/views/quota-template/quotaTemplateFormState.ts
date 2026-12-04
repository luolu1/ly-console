import type { QuotaTemplate } from '@/api/quota-template'
import type { HostDevicePayload } from '@/api/vm'
import type { VmFormModel } from '@/features/vm-form/types'

function parseFormState(value: string): Partial<VmFormModel> {
  if (!value || value === '{}') return {}
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as Partial<VmFormModel>
  } catch {
    return {}
  }
}

function parseTemplatePciDevices(raw: string | undefined): HostDevicePayload[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is HostDevicePayload =>
        !!item && typeof item === 'object' && typeof (item as { pci_address?: unknown }).pci_address === 'string',
    )
  } catch {
    return []
  }
}

/** 把向导表单中的直通设备序列化为配额模板 pci_devices 列（JSON） */
export function serializeHostDevices(hostDevices: unknown): string {
  if (!Array.isArray(hostDevices) || hostDevices.length === 0) return ''
  return JSON.stringify(
    hostDevices.map((d) => ({
      pci_address: String((d as { pci_address?: string })?.pci_address || ''),
    })),
  )
}

export function buildQuotaTemplateFormState(template: QuotaTemplate): Partial<VmFormModel> {
  const columnState: Partial<VmFormModel> = {
    create_mode: 'template',
    vcpu: template.vcpu,
    memory: template.ram_mb / 1024,
    ram: template.ram_mb / 1024,
    disk_size: template.disk_gb,
    template: template.template_name,
    static_ip: template.static_ip,
    nic_model: template.nic_model,
    disk_bus: template.disk_bus,
    virt_type: template.virt_type,
    arch: template.arch,
    machine_type: template.machine_type,
    boot_type: template.boot_type,
    watchdog: template.watchdog,
    autostart: template.autostart,
    traffic_mode: (() => {
      const mode = template.traffic_mode
      if (mode === 'bidirectional_total') return 'total'
      // 只配置了总量（上下行未单独设置）时归一为总量模式
      if (mode !== 'total' && (template.traffic_total_gb || 0) > 0 && !(template.traffic_down_gb || 0) && !(template.traffic_up_gb || 0)) return 'total'
      return mode
    })(),
    traffic_down_gb: template.traffic_down_gb,
    traffic_up_gb: template.traffic_up_gb,
    traffic_total_gb: template.traffic_total_gb,
    bandwidth_down_mbps: template.bandwidth_down_mbps,
    bandwidth_up_mbps: template.bandwidth_up_mbps,
    max_port_forwards: template.max_port_forwards,
    max_snapshots: template.max_snapshots,
    max_runtime_hours: template.max_runtime_hours,
    cpu_topology_mode: template.cpu_topology_mode,
    cpu_hotplug_enabled: template.cpu_hotplug_enabled,
    cpu_limit_percent: template.cpu_limit_percent,
    cpu_limit_enabled: template.cpu_limit_percent > 0,
  }

  const merged: Partial<VmFormModel> = { ...columnState, ...parseFormState(template.form_state) }
  const pciDevices = parseTemplatePciDevices(template.pci_devices)
  if (pciDevices.length > 0) {
    merged.host_devices = pciDevices
  }
  return merged
}
