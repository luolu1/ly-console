import { useState } from 'react'
import { Button, Modal, Progress } from '@douyinfe/semi-ui'
import { confirmModal } from '@/utils/confirm'
import type { ImageUploadProgress } from './useImageUpload'

type ImageUploadDialogProps = {
  readonly upload: ImageUploadProgress | null
  readonly onPause: () => void
  readonly onCancel: () => void
}

export function ImageUploadDialog({ upload, onPause, onCancel }: ImageUploadDialogProps) {
  const [confirming, setConfirming] = useState(false)

  const requestCancel = async () => {
    if (!upload || upload.canceling || confirming) return
    setConfirming(true)
    try {
      if (await confirmModal({
        title: '取消上传',
        content: `确定取消 ${upload.filename} 的上传并删除已上传的部分文件和分片？如需保留上传进度，请使用“暂停上传”。`,
        danger: true,
        okText: '取消并删除',
        cancelText: '保留上传',
      })) onCancel()
    } finally {
      setConfirming(false)
    }
  }

  return (
    <Modal title="上传镜像" visible={upload !== null} className="images-dialog" footer={null} onCancel={() => void requestCancel()} maskClosable={false} closeOnEsc={!confirming && !upload?.canceling}>
      {upload && <>
        <p className="images-filename">{upload.filename}</p>
        <Progress percent={upload.progress} showInfo motion={false} aria-label="镜像上传进度" />
        <p className="images-note" role="status">
          {upload.canceling ? '正在取消上传…' : upload.hashing ? '正在校验文件，准备分片上传…' : upload.paused ? '上传已暂停，可继续传输' : '分片上传中，完成后校验文件'}
        </p>
        <p className="images-note">取消上传将删除已上传的部分文件和分片；暂停上传会保留进度。</p>
        <div className="images-actions">
          <Button className="images-action" disabled={upload.hashing || upload.canceling || confirming} onClick={onPause}>{upload.paused ? '继续上传' : '暂停上传'}</Button>
          <Button className="images-action" type="danger" theme="light" loading={upload.canceling} disabled={confirming} onClick={() => void requestCancel()}>取消上传</Button>
        </div>
      </>}
    </Modal>
  )
}
