import type { ImageCategory, RemoteImageDownloadPayload } from '@/api/image'
import type { UserStorageInfo } from '@/api/storage'
import { ACCEPT_MAP } from '@/views/my-storage/components/FileTable'
export const GIB = 1024 ** 3
export const MAX_DOWNLOAD_GIB = Math.floor(Number.MAX_SAFE_INTEGER / GIB)

export function isImageCategory(value: unknown): value is ImageCategory {
  return value === 'iso' || value === 'disk'
}

export function imageFilenameError(filename: string): string {
  const containsControl = Array.from(filename).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  if (!filename || filename === '.' || filename === '..' || /[/\\]/.test(filename) || containsControl) {
    return '请输入镜像名称，不得包含路径或控制字符'
  }
  if (new TextEncoder().encode(filename).length > 255) return '镜像名称不能超过 255 字节'
  return ''
}

export function imageUploadFilenameError(filename: string, category: ImageCategory): string {
  const baseError = imageFilenameError(filename)
  if (baseError) return baseError
  if (!ACCEPT_MAP[category].split(',').some((extension) => filename.toLowerCase().endsWith(extension))) {
    return `此类别支持 ${ACCEPT_MAP[category]}`
  }
  return ''
}

const KNOWN_IMAGE_SUFFIXES = ['.iso', '.qcow2', '.raw', '.vmdk', '.vhd', '.vhdx', '.img', '.vfd', '.ova', '.ovf', '.mf']

export function resolvedImageFilename(filename: string, url: string): string {
  const lower = filename.toLowerCase()
  if (KNOWN_IMAGE_SUFFIXES.some((suffix) => lower.endsWith(suffix))) return filename
  let path = ''
  try {
    path = new URL(url).pathname
  } catch {
    return filename
  }
  const base = path.slice(path.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return filename
  const suffix = base.slice(dot).toLowerCase()
  if (!/^\.[a-z0-9]+$/.test(suffix)) return filename
  return filename + suffix
}

export function storageQuotaBytes(info: UserStorageInfo): number | null {
  if (info.max_bytes && info.max_bytes > 0) return info.max_bytes
  if (info.max_storage && info.max_storage > 0) return info.max_storage * GIB
  return null
}

export function storageTransferError(info: UserStorageInfo, bytes = 0): string {
  if (!info.initialized) return '请先初始化镜像存储'
  if (info.readonly) return '当前存储只读，无法添加镜像；可删除文件释放空间'
  const quota = storageQuotaBytes(info)
  if (quota === null && info.max_bytes === undefined && info.max_storage === undefined) return '无法读取存储配额，请刷新存储状态后重试'
  if (quota !== null) {
    if (info.used_bytes === undefined) return '无法读取已用空间，请刷新存储状态后重试'
    if (info.used_bytes + bytes > quota || info.used_bytes >= quota) {
      return `存储空间不足，剩余 ${formatImageBytes(Math.max(0, quota - info.used_bytes))}`
    }
  }
  return ''
}

export function formatImageBytes(bytes: number): string {
  if (bytes >= GIB) return `${(bytes / GIB).toFixed(2)} GiB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(2)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KiB`
  return `${bytes} B`
}

function publicUrlError(value: string): string {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '仅支持 HTTP(S) 下载地址'
    if (url.username || url.password) return '下载地址不得包含用户名或密码'
    if (value.includes('#')) return '请使用不含 URL 片段（#）的最终公网下载直链'
    if (url.port && url.port !== '80' && url.port !== '443') return '下载地址仅支持 80 / 443 端口，请使用最终公网下载直链'
    const host = url.hostname.toLowerCase()
    if (!host.includes('.') && !host.startsWith('[')) return '请输入公网下载地址'
    if (/(^|\.)(localhost|local|internal)$/.test(host)) return '请输入公网下载地址'
    if (host.startsWith('[') && (!/^\[[23][0-9a-f]*:/.test(host) || host.startsWith('[2001:db8:'))) {
      return '下载地址不能使用本机、内网或保留地址'
    }
    const parts = host.split('.').map(Number)
    if (parts.length === 4 && parts.every(Number.isInteger)) {
      const [first = 0, second = 0] = parts
      if (first === 0 || first === 10 || first === 127 || first >= 224
        || (first === 169 && second === 254) || (first === 172 && second >= 16 && second <= 31)
        || (first === 192 && second === 168) || (first === 100 && second >= 64 && second <= 127)
        || (first === 198 && (second === 18 || second === 19))) {
        return '下载地址不能使用本机、内网或保留地址'
      }
    }
    return ''
  } catch (error) {
    if (error instanceof TypeError) return '请输入完整的 HTTP(S) 下载地址'
    throw error
  }
}

export type RemoteImageFields = {
  readonly url: string
  readonly filename: string
  readonly category: ImageCategory
  readonly arch: string
  readonly osType: string
}

export type RemoteImageErrors = Partial<Record<keyof RemoteImageFields, string>>

export const IMAGE_ARCH_OPTIONS = [
  { value: 'x86_64', label: 'x86_64' },
  { value: 'aarch64', label: 'AArch64' },
  { value: 'riscv64', label: 'RISC-V 64' },
]

export const IMAGE_OS_TYPE_OPTIONS = [
  { value: 'linux', label: 'Linux' },
  { value: 'windows', label: 'Windows' },
  { value: 'fnos', label: 'fnOS' },
  { value: 'openwrt', label: 'OpenWrt' },
  { value: 'other', label: '其它' },
]

export function parseRemoteImageDownload(fields: RemoteImageFields):
  | { readonly kind: 'valid'; readonly payload: RemoteImageDownloadPayload }
  | { readonly kind: 'invalid'; readonly errors: RemoteImageErrors } {
  const url = fields.url.trim()
  const filename = fields.filename.trim()
  const arch = fields.arch.trim()
  const osType = fields.osType.trim()
  const errors: RemoteImageErrors = {}
  const urlError = publicUrlError(url)
  const filenameError = imageFilenameError(filename)
  if (urlError) errors.url = urlError
  if (filenameError) errors.filename = filenameError
  if (!IMAGE_ARCH_OPTIONS.some((option) => option.value === arch)) errors.arch = '请选择系统架构'
  if (!IMAGE_OS_TYPE_OPTIONS.some((option) => option.value === osType)) errors.osType = '请选择系统类型'
  if (Object.keys(errors).length > 0) return { kind: 'invalid', errors }
  return { kind: 'valid', payload: { url, filename, category: fields.category, arch, os_type: osType } }
}
