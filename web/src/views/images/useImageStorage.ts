import { useCallback, useEffect, useState } from 'react'
import { getPendingUploads, getStorageFiles, getStorageInfo } from '@/api/storage'
import type { PendingUploadItem, StorageFileItem, UserStorageInfo } from '@/api/storage'
import type { ImageCategory } from '@/api/image'
import { isImageCategory } from './imageTransfer'

export function useImageStorage() {
  const [info, setInfo] = useState<UserStorageInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [files, setFiles] = useState<Record<ImageCategory, StorageFileItem[]>>({ iso: [], disk: [] })
  const [fileLoading, setFileLoading] = useState<Record<ImageCategory, boolean>>({ iso: false, disk: false })
  const [fileErrors, setFileErrors] = useState<Record<ImageCategory, string>>({ iso: '', disk: '' })
  const [pending, setPending] = useState<PendingUploadItem[]>([])
  const [pendingError, setPendingError] = useState('')

  const refreshInfo = useCallback(async () => {
    const response = await getStorageInfo()
    setInfo(response.data)
    setError('')
    return response.data
  }, [])

  const refreshFiles = useCallback(async (category: ImageCategory) => {
    setFileLoading((previous) => ({ ...previous, [category]: true }))
    setFileErrors((previous) => ({ ...previous, [category]: '' }))
    try {
      const response = await getStorageFiles(category)
      setFiles((previous) => ({ ...previous, [category]: response.data || [] }))
    } catch (failure) {
      if (!(failure instanceof Error)) throw failure
      setFileErrors((previous) => ({ ...previous, [category]: `镜像列表读取失败：${failure.message}。请刷新重试。` }))
    } finally {
      setFileLoading((previous) => ({ ...previous, [category]: false }))
    }
  }, [])

  const refreshPending = useCallback(async () => {
    try {
      const response = await getPendingUploads()
      setPending((response.data || []).filter((item) => isImageCategory(item.category)))
      setPendingError('')
    } catch (failure) {
      if (!(failure instanceof Error)) throw failure
      setPendingError(`未完成上传读取失败：${failure.message}。请刷新重试。`)
    }
  }, [])

  const loadStorage = useCallback(() => getStorageInfo().then(async (response) => {
      const nextInfo = response.data
      setInfo(nextInfo)
      setError('')
      if (nextInfo.initialized) {
        await Promise.all([refreshFiles('iso'), refreshFiles('disk'), refreshPending()])
      } else {
        setFiles({ iso: [], disk: [] })
        setPending([])
      }
    }).catch((failure: unknown) => {
      if (!(failure instanceof Error)) throw failure
      setError(`存储状态读取失败：${failure.message}。请刷新后再添加镜像。`)
    }).finally(() => {
      setLoading(false)
    }), [refreshFiles, refreshPending])

  const refresh = useCallback(() => {
    setLoading(true)
    return loadStorage()
  }, [loadStorage])

  useEffect(() => { void loadStorage() }, [loadStorage])

  return { info, loading, error, files, fileLoading, fileErrors, pending, pendingError, refresh, refreshInfo, refreshFiles, refreshPending }
}
