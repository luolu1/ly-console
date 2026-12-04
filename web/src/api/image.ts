import service from './client'
import type { StorageCategory } from './storage'
import type { ApiResponse } from '@/types/api'

export type ImageCategory = Exclude<StorageCategory, 'share'>

export type RemoteImageDownloadPayload = {
  readonly url: string
  readonly filename: string
  readonly category: ImageCategory
  readonly max_bytes?: number
  readonly arch?: string
  readonly os_type?: string
  readonly sha256?: string
}

export type RemoteImageDownloadTask = { readonly task_id: number }

export function queueImageDownload(data: RemoteImageDownloadPayload) {
  return service.post<unknown, ApiResponse<RemoteImageDownloadTask>>('/self/storage/remote-download', data)
}
