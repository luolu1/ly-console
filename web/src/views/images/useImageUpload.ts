import { useCallback, useEffect, useRef, useState } from 'react'
import { Toast } from '@douyinfe/semi-ui'
import { storageUploadCancel, storageUploadChunk, storageUploadComplete, storageUploadInit } from '@/api/storage'
import type { PendingUploadItem } from '@/api/storage'
import type { ImageCategory } from '@/api/image'
import { ChunkUploader } from '@/utils/chunkUploader'
import { imageUploadFilenameError, storageTransferError } from './imageTransfer'
import type { useImageStorage } from './useImageStorage'

export type ImageUploadProgress = {
  readonly filename: string
  readonly progress: number
  readonly hashing: boolean
  readonly paused: boolean
  readonly canceling: boolean
}

class ImageUploadCanceledError extends Error {
  readonly name = 'ImageUploadCanceledError'
  constructor() { super('上传已取消') }
}

class ImageResumeMismatchError extends Error {
  readonly name = 'ImageResumeMismatchError'
  constructor() { super('文件与未完成上传不一致，请选择原始文件') }
}

type ActiveUpload = { readonly uploader: ChunkUploader; canceled: boolean; discard: boolean }

export function useImageUpload(storage: ReturnType<typeof useImageStorage>) {
  const { refreshInfo, refreshFiles, refreshPending } = storage
  const [upload, setUpload] = useState<ImageUploadProgress | null>(null)
  const active = useRef<ActiveUpload | null>(null)
  const busy = useRef(false)

  useEffect(() => () => {
    if (active.current) {
      active.current.canceled = true
      active.current.uploader.cancel()
    }
  }, [])

  const start = useCallback(async (file: File, category: ImageCategory, pending?: PendingUploadItem) => {
    if (busy.current) return
    const filenameError = imageUploadFilenameError(file.name, category)
    if (filenameError) { Toast.warning(filenameError); return }
    if (file.size === 0) { Toast.warning('镜像文件不能为空'); return }
    if (pending && (pending.file_name !== file.name || pending.total_size !== file.size)) {
      Toast.warning('请选择与未完成上传名称、大小相同的原始文件')
      return
    }
    busy.current = true
    try {
      const info = await refreshInfo()
      const quotaError = storageTransferError(info, pending ? Math.max(0, file.size - pending.uploaded_bytes) : file.size)
      if (quotaError) { Toast.warning(quotaError); return }
      const uploader = new ChunkUploader({
        init: (payload: Parameters<typeof storageUploadInit>[0]) => {
          if (active.current?.canceled) throw new ImageUploadCanceledError()
          if (pending && payload.file_hash !== pending.file_hash) throw new ImageResumeMismatchError()
          return storageUploadInit(payload)
        },
        chunk: storageUploadChunk,
        complete: storageUploadComplete,
      })
      const current: ActiveUpload = { uploader, canceled: false, discard: false }
      active.current = current
      setUpload({ filename: file.name, progress: 0, hashing: true, paused: false, canceling: false })
      try {
        await uploader.upload(file, { category }, {
          onHashProgress: (ratio) => setUpload((previous) => previous && { ...previous, progress: Math.round(ratio * 8) }),
          onUploadProgress: (ratio) => setUpload((previous) => previous && { ...previous, hashing: false, progress: 8 + Math.round(ratio * 92) }),
        })
        Toast.success('镜像已上传并完成校验')
      } catch (failure) {
        if (!(failure instanceof Error)) throw failure
        if (current.canceled) {
          if (current.discard) {
            if (uploader.sessionKey) await storageUploadCancel(uploader.sessionKey)
            Toast.info('上传已取消')
          }
        } else {
          Toast.error(`上传中断：${failure.message}。已上传分片保留，可选择原文件继续。`)
        }
      } finally {
        active.current = null
        setUpload(null)
        await Promise.all([refreshFiles(category), refreshPending(), refreshInfo()])
      }
    } catch (failure) {
      if (!(failure instanceof Error)) throw failure
      Toast.error(`无法上传镜像：${failure.message}`)
    } finally {
      busy.current = false
    }
  }, [refreshInfo, refreshFiles, refreshPending])

  const togglePause = useCallback(() => {
    const current = active.current
    if (!current || !upload || upload.hashing || upload.canceling) return
    if (upload.paused) current.uploader.resume()
    else current.uploader.pause()
    setUpload({ ...upload, paused: !upload.paused })
  }, [upload])

  const cancel = useCallback(() => {
    if (!active.current) return
    active.current.canceled = true
    active.current.discard = true
    active.current.uploader.cancel()
    setUpload((previous) => previous && { ...previous, canceling: true })
  }, [])

  return { upload, start, togglePause, cancel }
}
