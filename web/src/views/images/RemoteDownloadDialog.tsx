import { useState } from 'react'
import type { ReactNode } from 'react'
import { Banner, Button, Input, Modal, Radio, Select } from '@douyinfe/semi-ui'
import { queueImageDownload } from '@/api/image'
import type { ImageCategory } from '@/api/image'
import { useMountModalLifecycle } from '@/hooks/useMountModalLifecycle'
import { useUserStore } from '@/stores/user'
import { isHighRiskCancelledError } from '@/stores/highRisk'
import {
  IMAGE_ARCH_OPTIONS,
  IMAGE_OS_TYPE_OPTIONS,
  isImageCategory,
  parseRemoteImageDownload,
  resolvedImageFilename,
  storageTransferError,
} from './imageTransfer'
import type { RemoteImageErrors, RemoteImageFields } from './imageTransfer'
import type { useImageStorage } from './useImageStorage'

type RemoteDownloadDialogProps = {
  readonly category: ImageCategory
  readonly storage: ReturnType<typeof useImageStorage>
  readonly onClose: () => void
  readonly onQueued: (taskId: number) => void
}

function ImageField({ id, label, error, children }: { readonly id: string; readonly label: string; readonly error?: string; readonly children: ReactNode }) {
  return <div className="images-field"><label htmlFor={id}>{label}</label>{children}{error && <p id={`${id}-error`} className="images-field-error" role="alert">{error}</p>}</div>
}

export function RemoteDownloadDialog({ category, storage, onClose, onQueued }: RemoteDownloadDialogProps) {
  const { modalVisible, requestClose, afterModalClose } = useMountModalLifecycle(onClose)
  const isAdmin = useUserStore((state) => state.isAdmin())
  const [fields, setFields] = useState<RemoteImageFields>({
    url: '',
    filename: '',
    category,
    arch: 'x86_64',
    osType: 'linux',
  })
  const [errors, setErrors] = useState<RemoteImageErrors>({})
  const [failure, setFailure] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const writeError = storage.info ? storageTransferError(storage.info) : '请先读取存储状态'
  const disabled = !isAdmin || !!writeError || !!storage.error || storage.loading || submitting

  const submit = async () => {
    if (disabled) return
    const parsed = parseRemoteImageDownload(fields)
    switch (parsed.kind) {
      case 'invalid':
        setErrors(parsed.errors)
        return
      case 'valid':
        setErrors({})
        setFailure('')
        setSubmitting(true)
        try {
          if (!useUserStore.getState().isAdmin()) { setFailure('仅管理员可以提交远程下载任务'); return }
          const response = await queueImageDownload(parsed.payload)
          onQueued(response.data.task_id)
          requestClose()
        } catch (error) {
          if (isHighRiskCancelledError(error)) return
          if (!(error instanceof Error)) throw error
          setFailure(`任务未提交：${error.message}`)
        } finally {
          setSubmitting(false)
        }
        return
      default: {
        const exhaustive: never = parsed
        return exhaustive
      }
    }
  }

  return (
    <Modal title="从 URL 下载镜像" visible={modalVisible} className="images-dialog" maskClosable={false} closeOnEsc={!submitting} afterClose={afterModalClose} onCancel={() => { if (!submitting) requestClose() }} footer={null}>
      <form className="images-form" onSubmit={(event) => { event.preventDefault(); void submit() }} noValidate>
        <p className="images-note">仅支持公网 HTTP(S) 最终下载地址，不跟随重定向。下载由服务器在后台执行。</p>
        <ImageField id="image-url" label="下载 URL（必填）" error={errors.url}>
          <Input id="image-url" type="url" inputMode="url" value={fields.url} placeholder="https://example.com/releases/system.iso" disabled={submitting} aria-invalid={!!errors.url} aria-describedby={errors.url ? 'image-url-error' : undefined} onChange={(url) => setFields({ ...fields, url })} />
        </ImageField>
        <fieldset className="images-fieldset"><legend>镜像类别</legend><Radio.Group type="button" value={fields.category} disabled={submitting} options={[{ label: '安装 ISO', value: 'iso' }, { label: '磁盘镜像', value: 'disk' }]} onChange={(event) => { if (isImageCategory(event.target.value)) setFields({ ...fields, category: event.target.value }) }} /></fieldset>
        <ImageField id="image-arch" label="系统架构" error={errors.arch}>
          <Select id="image-arch" style={{ width: '100%' }} value={fields.arch} disabled={submitting} optionList={IMAGE_ARCH_OPTIONS} onChange={(value) => setFields({ ...fields, arch: String(value) })} />
        </ImageField>
        <ImageField id="image-ostype" label="系统类型" error={errors.osType}>
          <Select id="image-ostype" style={{ width: '100%' }} value={fields.osType} disabled={submitting} optionList={IMAGE_OS_TYPE_OPTIONS} onChange={(value) => setFields({ ...fields, osType: String(value) })} />
        </ImageField>
        <ImageField id="image-filename" label="镜像名称（必填，无需文件后缀）" error={errors.filename}>
          <Input id="image-filename" value={fields.filename} placeholder="ubuntu-26.04" disabled={submitting} aria-invalid={!!errors.filename} aria-describedby={errors.filename ? 'image-filename-error' : undefined} onChange={(filename) => setFields({ ...fields, filename })} />
          {fields.filename && <p className="images-field-hint">实际文件名：{resolvedImageFilename(fields.filename, fields.url) || fields.filename}（未带格式后缀时从下载链接自动补全）</p>}
        </ImageField>
        {(failure || writeError || !isAdmin) && <Banner type="warning" closeIcon={null} description={failure || writeError || '仅管理员可以提交远程下载任务'} />}
        <div className="images-actions images-form-actions"><Button className="images-action" disabled={submitting} onClick={requestClose}>取消</Button><Button className="images-action" type="primary" theme="solid" htmlType="submit" loading={submitting} disabled={disabled}>加入下载队列</Button></div>
      </form>
    </Modal>
  )
}
