import { Button, Table, Tooltip } from '@douyinfe/semi-ui'
import { IconDelete, IconDownload } from '@douyinfe/semi-icons'
import type { ColumnProps } from '@douyinfe/semi-ui/lib/es/table/interface'
import type { ImageCategory } from '@/api/image'
import type { StorageFileItem } from '@/api/storage'
import { formatImageBytes } from './imageTransfer'

type ImageFilesProps = {
  readonly category: ImageCategory
  readonly files: StorageFileItem[]
  readonly loading: boolean
  readonly onDownload: (file: StorageFileItem) => void
  readonly onDelete: (file: StorageFileItem) => void
}

export function ImageFiles({ category, files, loading, onDownload, onDelete }: ImageFilesProps) {
  const columns: ColumnProps<StorageFileItem>[] = [
    { title: '文件名', dataIndex: 'name', render: (name: string) => <span className="images-filename">{name}</span> },
    ...(category === 'iso' ? [{ title: '系统架构', dataIndex: 'os_type', render: (value: string | undefined) => value === 'windows' ? 'Windows' : value === 'linux' ? 'Linux' : value || '未识别' }] : []),
    { title: '大小', dataIndex: 'size_text', render: (text: string | undefined, file: StorageFileItem) => text || (file.size === undefined ? '未提供' : formatImageBytes(file.size)) },
    { title: '修改时间', dataIndex: 'mod_time', render: (value: string | undefined) => {
      if (!value) return '未提供'
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN')
    } },
    { title: '操作', render: (_value: unknown, file: StorageFileItem) => (
      <div className="images-actions images-row-actions">
        <Tooltip content="下载镜像"><Button theme="borderless" icon={<IconDownload />} aria-label={`下载 ${file.name}`} onClick={() => onDownload(file)} /></Tooltip>
        <Tooltip content="删除镜像"><Button type="danger" theme="borderless" icon={<IconDelete />} aria-label={`删除 ${file.name}`} onClick={() => onDelete(file)} /></Tooltip>
      </div>
    ) },
  ]
  return (
    <div className="images-table-scroll" role="region" aria-label={category === 'iso' ? 'ISO 镜像文件' : '磁盘镜像文件'} tabIndex={0}>
      <Table className="images-table" columns={columns} dataSource={files} rowKey="name" loading={loading} pagination={false} empty={`暂无${category === 'iso' ? ' ISO' : '磁盘'}镜像，请上传镜像或从 URL 下载`} />
    </div>
  )
}
