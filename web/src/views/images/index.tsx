import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Banner, Button, Progress, Radio, Skeleton, Toast, Tooltip } from '@douyinfe/semi-ui'
import { IconDisc, IconDownload, IconRefresh, IconUpload } from '@douyinfe/semi-icons'
import { deleteStorageFile, getStorageDownloadUrl, initStorage, storageUploadCancel } from '@/api/storage'
import type { PendingUploadItem, StorageFileItem } from '@/api/storage'
import type { ImageCategory } from '@/api/image'
import { useUserStore } from '@/stores/user'
import { isHighRiskCancelledError } from '@/stores/highRisk'
import { confirmModal } from '@/utils/confirm'
import { ACCEPT_MAP } from '@/views/my-storage/components/FileTable'
import { ImageFiles } from './ImageFiles'
import { ImageUploadDialog } from './ImageUploadDialog'
import { RemoteDownloadDialog } from './RemoteDownloadDialog'
import { HostImages } from './HostImages'
import { formatImageBytes, isImageCategory, storageQuotaBytes, storageTransferError } from './imageTransfer'
import { useImageStorage } from './useImageStorage'
import { useImageUpload } from './useImageUpload'
import './images.css'

export default function ImagesPage() {
  const storage = useImageStorage()
  const uploader = useImageUpload(storage)
  const isAdmin = useUserStore((state) => state.isAdmin())
  const [params, setParams] = useSearchParams()
  const categoryParam = params.get('tab')
  const category: ImageCategory = isImageCategory(categoryParam) ? categoryParam : 'iso'
  const [initializing, setInitializing] = useState(false)
  const [downloadVisible, setDownloadVisible] = useState(false)
  const [queuedTask, setQueuedTask] = useState<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const selectedUpload = useRef<{ readonly category: ImageCategory; readonly pending?: PendingUploadItem }>({ category: 'iso' })
  const writeError = storage.info ? storageTransferError(storage.info) : '请先读取存储状态'
  const writable = !!storage.info && !writeError && !storage.error && !storage.loading

  const selectFile = (target: ImageCategory, pending?: PendingUploadItem) => {
    const input = fileInput.current
    if (!input || !writable || uploader.upload) return
    selectedUpload.current = { category: target, ...(pending ? { pending } : {}) }
    input.accept = ACCEPT_MAP[target]
    input.value = ''
    input.click()
  }

  const initialize = async () => {
    setInitializing(true)
    try {
      await initStorage()
      Toast.success('镜像存储已初始化')
      await storage.refresh()
    } catch (failure) {
      if (isHighRiskCancelledError(failure)) return
      if (!(failure instanceof Error)) throw failure
      Toast.error(`存储初始化失败：${failure.message}`)
    } finally { setInitializing(false) }
  }

  const removeFile = async (file: StorageFileItem) => {
    if (!await confirmModal({ title: '删除镜像', content: `确定删除 ${file.name}？此操作无法撤销。`, danger: true, okText: '删除镜像' })) return
    try {
      await deleteStorageFile(category, file.name)
      Toast.success('镜像已删除')
      await storage.refresh()
    } catch (failure) {
      if (isHighRiskCancelledError(failure)) return
      if (!(failure instanceof Error)) throw failure
      Toast.error(`删除失败：${failure.message}`)
    }
  }

  const cancelPending = async (item: PendingUploadItem) => {
    if (!await confirmModal({ title: '取消上传', content: `取消 ${item.file_name} 的上传并删除已传分片？`, danger: true, okText: '取消上传' })) return
    try {
      await storageUploadCancel(item.session_key)
      await storage.refresh()
    } catch (failure) {
      if (isHighRiskCancelledError(failure)) return
      if (!(failure instanceof Error)) throw failure
      Toast.error(`取消失败：${failure.message}`)
    }
  }

  const quota = storage.info ? storageQuotaBytes(storage.info) : null

  return (
    <section className="images-page" aria-labelledby="images-title">
      <header className="images-header"><h2 id="images-title"><IconDisc />镜像管理</h2><div className="images-links"><Link to="/template">磁盘镜像</Link><Link to="/quota-template">配置模板 / 创建模板</Link><Link to="/task">任务中心</Link></div></header>
      <div className="images-actions images-toolbar">
        <Radio.Group type="button" aria-label="镜像类别" value={category} options={[{ label: '安装 ISO', value: 'iso' }, { label: '磁盘镜像', value: 'disk' }]} onChange={(event) => { if (isImageCategory(event.target.value)) setParams({ tab: event.target.value }, { replace: true }) }} />
        <div className="images-actions">
          <Button className="images-action" icon={<IconRefresh />} loading={storage.loading} onClick={() => void storage.refresh()}>刷新列表</Button>
          <Tooltip content={!isAdmin ? '仅管理员可以从 URL 下载镜像' : writeError || '后台下载，不跟随重定向'}><span><Button className="images-action" icon={<IconDownload />} disabled={!isAdmin || !writable || !!uploader.upload} onClick={() => setDownloadVisible(true)}>从 URL 下载</Button></span></Tooltip>
          <Button className="images-action" type="primary" theme="solid" icon={<IconUpload />} disabled={!writable || !!uploader.upload} onClick={() => selectFile(category)}>{category === 'iso' ? '上传 ISO' : '上传磁盘'}</Button>
        </div>
      </div>
      {storage.error && <Banner type="danger" closeIcon={null} description={storage.error} />}
      {queuedTask !== null && <Banner type="info" closeIcon={null} description={<>下载任务 #{queuedTask} 已加入队列，尚未完成。<Link to="/task">在任务中心查看进度</Link>，完成后刷新镜像列表。</>} />}
      {isAdmin && <HostImages category={category} />}
      {storage.loading && !storage.info ? <Skeleton placeholder={<Skeleton.Paragraph rows={4} />} loading /> : !storage.info ? null : !storage.info.initialized ? (
        <div className="images-empty"><h3>镜像存储尚未初始化</h3><p>初始化后可上传安装 ISO 或磁盘镜像，供创建虚拟机时选择。</p><Button className="images-action" type="primary" theme="solid" loading={initializing} disabled={storage.loading || !!storage.error} onClick={() => void initialize()}>初始化镜像存储</Button></div>
      ) : (
        <>
          <div className="images-storage" aria-label="实际存储配额"><span>已用空间：{storage.info.used_display || (storage.info.used_bytes === undefined ? '未提供' : formatImageBytes(storage.info.used_bytes))}</span><span>配额：{quota === null ? storage.info.max_bytes === 0 || storage.info.max_storage === 0 ? '不限' : '未提供' : formatImageBytes(quota)}</span></div>
          {writeError && <Banner type="warning" closeIcon={null} description={writeError} />}
          {storage.pendingError && <Banner type="warning" closeIcon={null} description={storage.pendingError} />}
          {storage.pending.length > 0 && <section className="images-pending" aria-labelledby="image-pending-title"><h3 id="image-pending-title">未完成的镜像上传</h3>{storage.pending.map((item) => <div className="images-pending-row" key={item.session_key}><span className="images-filename">{item.file_name}</span><Progress percent={item.progress} motion={false} showInfo aria-label={`${item.file_name} 已上传进度`} /><div className="images-actions"><Button disabled={!writable || !!uploader.upload} onClick={() => { if (isImageCategory(item.category)) selectFile(item.category, item) }}>继续上传</Button><Button type="danger" theme="light" disabled={!!uploader.upload} onClick={() => void cancelPending(item)}>取消上传</Button></div></div>)}</section>}
          {storage.fileErrors[category] && <Banner type="danger" closeIcon={null} description={storage.fileErrors[category]} />}
          <div className="images-files"><ImageFiles category={category} files={storage.files[category]} loading={storage.fileLoading[category]} onDownload={(file) => window.open(getStorageDownloadUrl(category, file.name), '_blank', 'noopener,noreferrer')} onDelete={(file) => void removeFile(file)} /></div>
          <p className="images-note">{category === 'iso' ? '安装 ISO 与配置模板独立选择；创建时可挂载多个 ISO。' : `支持 ${ACCEPT_MAP.disk}。OVA / OVF 使用现有虚拟机包导入流程。`}</p>
        </>
      )}
      <input ref={fileInput} type="file" hidden aria-label="选择镜像文件" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploader.start(file, selectedUpload.current.category, selectedUpload.current.pending) }} />
      {downloadVisible && <RemoteDownloadDialog category={category} storage={storage} onClose={() => setDownloadVisible(false)} onQueued={setQueuedTask} />}
      <ImageUploadDialog upload={uploader.upload} onPause={uploader.togglePause} onCancel={uploader.cancel} />
    </section>
  )
}
