import type { CreateExtraDisk, CreateExtraNic } from './types'
import type { GuestMountPayload } from '@/api/vm'

export class ConfigurationTemplateError extends Error {
  readonly name = 'ConfigurationTemplateError'
  readonly field: string
  constructor(field: string) {
    super(`配置模板的 ${field} 无效，请在配置模板管理中修正`)
    this.field = field
  }
}

export function isConfigurationRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function configurationNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new ConfigurationTemplateError(field)
  return value
}

export function configurationString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new ConfigurationTemplateError(field)
  return value
}

function networkId(value: unknown): number | null {
  if (value === null || value === undefined || value === 0) return null
  const result = configurationNumber(value, '网络 ID')
  if (!Number.isSafeInteger(result)) throw new ConfigurationTemplateError('网络 ID')
  return result
}

function configurationGuestMount(value: unknown): GuestMountPayload {
  if (!isConfigurationRecord(value) || typeof value.enabled !== 'boolean') throw new ConfigurationTemplateError('磁盘挂载配置')
  const filesystem = value.filesystem
  if (filesystem !== undefined && filesystem !== 'ext4' && filesystem !== 'xfs' && filesystem !== 'btrfs') throw new ConfigurationTemplateError('磁盘文件系统')
  return {
    enabled: value.enabled,
    ...(filesystem === undefined ? {} : { filesystem }),
    ...(value.mount_point === undefined ? {} : { mount_point: configurationString(value.mount_point, '磁盘挂载路径') }),
    ...(value.drive_letter === undefined ? {} : { drive_letter: configurationString(value.drive_letter, '磁盘盘符') }),
  }
}

export function configurationDisks(value: unknown): CreateExtraDisk[] {
  if (!Array.isArray(value)) throw new ConfigurationTemplateError('额外磁盘')
  return value.map((disk: unknown) => {
    if (!isConfigurationRecord(disk)) throw new ConfigurationTemplateError('额外磁盘')
    const size = configurationNumber(disk.size, '额外磁盘大小')
    if (size === 0) throw new ConfigurationTemplateError('额外磁盘大小')
    return {
      size,
      format: configurationString(disk.format, '磁盘格式'),
      bus: configurationString(disk.bus, '磁盘驱动'),
      ...(typeof disk.storage_pool_id === 'string' ? { storage_pool_id: disk.storage_pool_id } : {}),
      ...(disk.guest_mount == null ? {} : { guest_mount: configurationGuestMount(disk.guest_mount) }),
      iops_total: configurationNumber(disk.iops_total ?? 0, '磁盘 IOPS'),
      iops_read: configurationNumber(disk.iops_read ?? 0, '磁盘读 IOPS'),
      iops_write: configurationNumber(disk.iops_write ?? 0, '磁盘写 IOPS'),
    }
  })
}

export function configurationNics(value: unknown, defaultModel: string): CreateExtraNic[] {
  if (!Array.isArray(value)) throw new ConfigurationTemplateError('网口配置')
  return value.map((nic: unknown) => {
    if (!isConfigurationRecord(nic)) throw new ConfigurationTemplateError('网口配置')
    return {
      nic_model: configurationString(nic.nic_model ?? defaultModel, '网卡型号'),
      switch_id: networkId(nic.switch_id),
      security_group_id: networkId(nic.security_group_id),
      allowed_ipv4_addresses: configurationString(nic.allowed_ipv4_addresses ?? '', 'IPv4 白名单'),
      allowed_ipv6_addresses: configurationString(nic.allowed_ipv6_addresses ?? '', 'IPv6 白名单'),
    }
  })
}
