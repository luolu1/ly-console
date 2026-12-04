import type { VmFormModel } from './types'
import {
  ConfigurationTemplateError, configurationDisks, configurationNics, configurationNumber,
  configurationString, isConfigurationRecord,
} from './configurationTemplateValues'

const NUMBER_FIELDS = [
  'system_disk_iops_total', 'system_disk_iops_read', 'system_disk_iops_write', 'cpu_limit_percent',
  'traffic_down_gb', 'traffic_up_gb', 'traffic_total_gb', 'bandwidth_down_mbps', 'bandwidth_up_mbps',
  'max_port_forwards', 'max_snapshots', 'max_runtime_hours',
] as const
const STRING_FIELDS = ['disk_format', 'disk_bus', 'nic_model', 'cpu_topology_mode', 'cpu_affinity', 'first_boot_reboot_mode', 'storage_pool_id', 'traffic_mode'] as const
const BOOLEAN_FIELDS = ['cpu_hotplug_enabled', 'cpu_limit_enabled', 'autostart'] as const
type PresetField = typeof NUMBER_FIELDS[number] | typeof STRING_FIELDS[number] | typeof BOOLEAN_FIELDS[number] | 'extra_disks' | 'extra_nics'
type PresetValues = Pick<VmFormModel, 'vcpu' | 'ram' | 'disk_size'> & Partial<Pick<VmFormModel, PresetField>>
export type ConfigurationPreset = Readonly<PresetValues>

export type ConfigurationTemplateOption = {
  readonly id: number
  readonly name: string
  readonly displayName: string
  readonly description: string
  readonly preset: ConfigurationPreset
}

export type ConfigurationTemplateCatalog = {
  readonly templates: ConfigurationTemplateOption[]
  readonly issues: string[]
}

function savedConfigurationState(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null || value === '') return {}
  if (typeof value !== 'string') throw new ConfigurationTemplateError('form_state')
  try {
    const parsed: unknown = JSON.parse(value)
    if (!isConfigurationRecord(parsed)) throw new ConfigurationTemplateError('form_state')
    return parsed
  } catch (error) {
    if (error instanceof SyntaxError) throw new ConfigurationTemplateError('form_state JSON')
    throw error
  }
}

function configurationPreset(row: Record<string, unknown>): ConfigurationPreset {
  const saved = savedConfigurationState(row.form_state)
  const ramMB = row.ram_mb
  const importedDiskSentinel = saved.disk_size === 0 && (saved.create_mode === 'import' || saved.create_mode === 'appliance')
  const preset: PresetValues = {
    vcpu: configurationNumber(saved.vcpu ?? row.vcpu, 'CPU'),
    ram: configurationNumber(saved.ram ?? (typeof ramMB === 'number' ? ramMB / 1024 : undefined), '内存'),
    disk_size: configurationNumber(importedDiskSentinel ? row.disk_gb : saved.disk_size ?? row.disk_gb, '系统盘大小'),
  }
  if (!Number.isInteger(preset.vcpu) || preset.vcpu <= 0 || preset.ram <= 0 || preset.disk_size <= 0) {
    throw new ConfigurationTemplateError('CPU / 内存 / 系统盘大小')
  }
  for (const field of NUMBER_FIELDS) {
    const value = saved[field] ?? row[field]
    if (value !== undefined && value !== null) preset[field] = configurationNumber(value, field)
  }
  for (const field of STRING_FIELDS) {
    const value = saved[field] ?? row[field]
    if (value !== undefined && value !== null) preset[field] = configurationString(value, field)
  }
  for (const field of BOOLEAN_FIELDS) {
    const value = saved[field] ?? row[field]
    if (value !== undefined && value !== null) {
      if (typeof value !== 'boolean') throw new ConfigurationTemplateError(field)
      preset[field] = value
    }
  }
  if (preset.cpu_limit_enabled === undefined && preset.cpu_limit_percent !== undefined) preset.cpu_limit_enabled = preset.cpu_limit_percent > 0
  if (preset.traffic_mode === 'bidirectional_total') preset.traffic_mode = 'total'
  // 只配置了总量（未单独设置上下行）时，统一按总量模式生效
  if (preset.traffic_mode !== 'total' && (preset.traffic_total_gb ?? 0) > 0 && !(preset.traffic_down_gb ?? 0) && !(preset.traffic_up_gb ?? 0)) {
    preset.traffic_mode = 'total'
  }
  if (saved.extra_disks !== undefined) preset.extra_disks = configurationDisks(saved.extra_disks)
  if (saved.extra_nics !== undefined) preset.extra_nics = configurationNics(saved.extra_nics, preset.nic_model || 'virtio')
  else if (saved.switch_id) preset.extra_nics = configurationNics([{ switch_id: saved.switch_id, security_group_id: saved.security_group_id }], preset.nic_model || 'virtio')
  const primaryNic = preset.extra_nics?.find((nic) => nic.switch_id)
  if (primaryNic) preset.nic_model = primaryNic.nic_model
  return preset
}

export function parseConfigurationTemplates(response: unknown): ConfigurationTemplateCatalog {
  if (!isConfigurationRecord(response) || response.code !== 200 || !Array.isArray(response.data)) throw new ConfigurationTemplateError('模板列表响应')
  const templates: ConfigurationTemplateOption[] = []
  const issues: string[] = []
  for (const row of response.data) {
    if (isConfigurationRecord(row) && row.enabled === false) continue
    try {
      if (!isConfigurationRecord(row)) throw new ConfigurationTemplateError('模板记录')
      const id = configurationNumber(row.id, '模板 ID')
      if (!Number.isSafeInteger(id) || id <= 0) throw new ConfigurationTemplateError('模板 ID')
      const name = configurationString(row.name, '模板标识')
      templates.push({
        id,
        name,
        displayName: typeof row.display_name === 'string' && row.display_name ? row.display_name : name,
        description: typeof row.description === 'string' ? row.description : '',
        preset: configurationPreset(row),
      })
    } catch (error) {
      if (!(error instanceof ConfigurationTemplateError)) throw error
      const label = isConfigurationRecord(row) && typeof row.name === 'string' ? row.name : '未命名模板'
      issues.push(`${label}：${error.message}`)
    }
  }
  return { templates, issues }
}

export function applyConfigurationPreset(form: VmFormModel, preset: ConfigurationPreset): VmFormModel {
  return {
    ...form,
    ...preset,
    extra_disks: preset.extra_disks ? preset.extra_disks.map((disk) => ({ ...disk })) : form.extra_disks,
    extra_nics: preset.extra_nics ? preset.extra_nics.map((nic) => ({ ...nic })) : form.extra_nics.map((nic) => ({ ...nic, nic_model: preset.nic_model || nic.nic_model })),
  }
}
