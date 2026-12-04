/**
 * 宿主机镜像分区（仅管理员）
 * 扫描本地存储镜像目录：ISO 目录/存储池中的安装 ISO、模板目录中的磁盘镜像
 * 磁盘镜像支持编辑归类
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, Input, Modal, Select, Spin, Table, Tag, Toast, Tooltip } from '@douyinfe/semi-ui'
import type { ColumnProps } from '@douyinfe/semi-ui/lib/es/table'
import { getTemplateHostImages, updateHostImage, type HostImageItem } from '@/api/template'
import { templateCategoryOptions, templateTypeLabel, normalizeTemplateType } from '@/utils/templateCategory'
import { IMAGE_ARCH_OPTIONS, IMAGE_OS_TYPE_OPTIONS } from './imageTransfer'
import type { ImageCategory } from '@/api/image'

interface HostImagesProps {
  category: ImageCategory
}

export function HostImages({ category }: HostImagesProps) {
  const [rows, setRows] = useState<HostImageItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState<HostImageItem | null>(null)
  const [editDisplayName, setEditDisplayName] = useState('')
  const [editArch, setEditArch] = useState('')
  const [editType, setEditType] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [saving, setSaving] = useState(false)

  const load = async (target: ImageCategory) => {
    setLoading(true)
    try {
      const res = await getTemplateHostImages(target)
      setRows(res.data || [])
    } catch {
      // 请求层已提示
    } finally {
      setLoading(false)
      setLoaded(true)
    }
  }

  useEffect(() => {
    setRows([])
    setLoaded(false)
    void load(category)
  }, [category])

  const editingCategoryOptions = useMemo(
    () => templateCategoryOptions(normalizeTemplateType(editType || '')),
    [editType],
  )

  const openEdit = (row: HostImageItem) => {
    setEditing(row)
    setEditDisplayName(row.display_name || row.name)
    setEditArch(row.arch || 'x86_64')
    setEditType(normalizeTemplateType(row.type || '') || 'linux')
    setEditCategory(row.category || '')
  }

  const saveEdit = async () => {
    if (!editing) return
    setSaving(true)
    try {
      await updateHostImage({
        name: editing.name,
        display_name: editDisplayName.trim(),
        arch: editArch,
        type: editType,
        category: editingCategoryOptions.length > 0 ? editCategory || editingCategoryOptions[0] : '',
      })
      Toast.success('镜像信息已更新')
      setEditing(null)
      void load(category)
    } catch {
      // 请求层已提示
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnProps<HostImageItem>[] = [
    {
      title: '镜像名称',
      dataIndex: 'display_name',
      render: (_, row) => (
        <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{row.display_name || row.name}</span>
      ),
    },
    {
      title: '系统架构',
      width: 110,
      render: (_, row) => {
        const arch = (row.arch || '').trim()
        return arch ? <Tag size="small">{arch}</Tag> : <span style={{ color: 'var(--semi-color-text-2)' }}>-</span>
      },
    },
    {
      title: '系统类型',
      width: 110,
      render: (_, row) => {
        const type = normalizeTemplateType(row.type || row.os_type || '')
        if (!type) return <span style={{ color: 'var(--semi-color-text-2)' }}>-</span>
        return <Tag size="small">{templateTypeLabel(row.type || type)}</Tag>
      },
    },
    {
      title: '文件路径',
      dataIndex: 'path',
      ellipsis: true,
      render: (path) => (
        <Tooltip content={path as string} position="top">
          <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{path as string}</span>
        </Tooltip>
      ),
    },
    { title: '大小', dataIndex: 'size', width: 100 },
    { title: '修改时间', dataIndex: 'modified_at', width: 160 },
  ]
  if (category === 'disk') {
    columns.push({
      title: '操作',
      width: 90,
      render: (_, row) => (
        <Button size="small" theme="borderless" type="primary" onClick={() => openEdit(row)}>
          编辑
        </Button>
      ),
    })
  }

  return (
    <section className="images-host" aria-label="宿主机本地镜像">
      <h3>宿主机镜像（本地目录扫描）</h3>
      <p className="images-note">
        {category === 'iso'
          ? '以下为宿主机 ISO 目录与存储池中已存在的安装镜像。'
          : '以下为磁盘镜像目录中已存在的镜像，可编辑更改归类（影响 VM 创建页的镜像分组）。'}
      </p>
      {loading && !loaded ? (
        <Spin />
      ) : (
        <Table
          columns={columns}
          dataSource={rows}
          loading={loading}
          pagination={false}
          rowKey="path"
          size="small"
          empty="未在本地目录发现该类别镜像"
        />
      )}

      {editing && (
        <Modal
          title={`编辑镜像：${editing.name}`}
          visible
          onCancel={() => setEditing(null)}
          onOk={() => void saveEdit()}
          okText="保存"
          cancelText="取消"
          confirmLoading={saving}
          width={520}
        >
          <div style={{ marginBottom: 16 }}>
            <div style={{ marginBottom: 8, fontWeight: 500 }}>镜像名称</div>
            <Input
              value={editDisplayName}
              onChange={setEditDisplayName}
              placeholder="展示名称，如 ubuntu24.04"
            />
          </div>
          <div style={{ marginBottom: 16 }}>
            <div style={{ marginBottom: 8, fontWeight: 500 }}>系统架构</div>
            <Select
              value={editArch}
              onChange={(v) => setEditArch(String(v))}
              style={{ width: '100%' }}
              optionList={IMAGE_ARCH_OPTIONS}
            />
          </div>
          <div style={{ marginBottom: 16 }}>
            <div style={{ marginBottom: 8, fontWeight: 500 }}>系统类型</div>
            <Select
              value={editType}
              onChange={(v) => {
                const nextType = String(v)
                setEditType(nextType)
                const options = templateCategoryOptions(normalizeTemplateType(nextType))
                setEditCategory((prev) => (options.includes(prev) ? prev : options[0] || ''))
              }}
              style={{ width: '100%' }}
              optionList={IMAGE_OS_TYPE_OPTIONS}
            />
          </div>
          {editingCategoryOptions.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ marginBottom: 8, fontWeight: 500 }}>归类</div>
              <Select
                value={editCategory || editingCategoryOptions[0]}
                onChange={(v) => setEditCategory(String(v))}
                style={{ width: '100%' }}
                optionList={editingCategoryOptions.map((option) => ({ value: option, label: option }))}
              />
            </div>
          )}
          <p className="images-note">
            保存到镜像元数据（不影响镜像文件本身）；VM 创建页与镜像分组会按新信息展示。
          </p>
        </Modal>
      )}
    </section>
  )
}
