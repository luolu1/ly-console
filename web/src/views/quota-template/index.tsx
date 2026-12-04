import { useEffect, useState } from 'react'
import { Button, Table, Tag, Toast, Typography, Space } from '@douyinfe/semi-ui'
import { IconPlus } from '@douyinfe/semi-icons'
import type { ColumnProps } from '@douyinfe/semi-ui/lib/es/table'
import {
  getQuotaTemplateList,
  deleteQuotaTemplate,
  type QuotaTemplate,
  type ApiResponse,
} from '@/api/quota-template'
import CreateVmConfigWizardWrapper from './dialogs/CreateVmConfigWizardWrapper'
import EditConfigDialog from './dialogs/EditConfigDialog'
import { confirmModal } from '@/utils/confirm'

const { Title } = Typography

export default function QuotaTemplatePage() {
  const [templates, setTemplates] = useState<QuotaTemplate[]>([])
  const [loading, setLoading] = useState(false)
  const [createVisible, setCreateVisible] = useState(false)
  const [editTarget, setEditTarget] = useState<QuotaTemplate | null>(null)

  const loadTemplates = async () => {
    setLoading(true)
    try {
      const res = await getQuotaTemplateList()
      const apiRes = res as unknown as ApiResponse<QuotaTemplate[]>
      if (apiRes.code === 200) {
        setTemplates(apiRes.data)
      }
    } catch (error) {
      // 请求层已提示
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadTemplates()
  }, [])

  const handleDelete = async (template: QuotaTemplate) => {
    if (template.is_default) {
      Toast.warning('默认模板不能删除')
      return
    }

    const confirmed = await confirmModal({
      title: '删除配额模板',
      content: `确定要删除配额模板"${template.display_name}"吗？使用该模板的虚拟机将不受影响。`,
      okText: '删除',
    })
    
    if (!confirmed) return

    try {
      const res = await deleteQuotaTemplate(template.id)
      const apiRes = res as unknown as ApiResponse<unknown>
      if (apiRes.code === 200) {
        Toast.success('配额模板已删除')
        void loadTemplates()
      }
    } catch (error) {
      // 请求层已提示
    }
  }

  const columns: ColumnProps<QuotaTemplate>[] = [
    {
      title: '模板名称',
      dataIndex: 'display_name',
      render: (text, record) => (
        <Space>
          {text}
          {record.is_default && (
            <Tag size="small" color="blue">
              默认
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      width: 220,
      ellipsis: true,
      render: (text) => <span style={{ fontSize: 12 }}>{text || '-'}</span>,
    },
    {
      title: 'CPU/内存',
      width: 120,
      render: (_, record) => `${record.vcpu}C ${(record.ram_mb / 1024).toFixed(0)}G`,
    },
    {
      title: '系统盘',
      dataIndex: 'disk_gb',
      width: 100,
      render: (text) => `${text} GB`,
    },
    {
      title: '月流量',
      width: 120,
      render: (_, record) => {
        if (record.traffic_total_gb > 0) {
          return `${record.traffic_total_gb} GB`
        }
        if (record.traffic_down_gb > 0 || record.traffic_up_gb > 0) {
          return `↓${record.traffic_down_gb} ↑${record.traffic_up_gb} GB`
        }
        return '不限'
      },
    },
    {
      title: '带宽',
      width: 120,
      render: (_, record) => {
        if (record.bandwidth_down_mbps === 0 && record.bandwidth_up_mbps === 0) {
          return '不限'
        }
        return `↓${record.bandwidth_down_mbps} ↑${record.bandwidth_up_mbps} Mbps`
      },
    },
    {
      title: '端口转发',
      dataIndex: 'max_port_forwards',
      width: 100,
      render: (text) => (text === 0 ? '不限' : text),
    },
    {
      title: '快照',
      dataIndex: 'max_snapshots',
      width: 80,
      render: (text) => (text === 0 ? '不限' : text),
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 80,
      render: (enabled) => (
        <Tag color={enabled ? 'green' : 'red'}>{enabled ? '启用' : '禁用'}</Tag>
      ),
    },
    {
      title: '操作',
      width: 120,
      render: (_, record) => (
        <Space>
          <Button size="small" theme="borderless" onClick={() => setEditTarget(record)}>
            编辑
          </Button>
          <Button
            size="small"
            theme="borderless"
            type="danger"
            disabled={record.is_default}
            onClick={() => void handleDelete(record)}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Title heading={4} style={{ margin: 0 }}>
          配置模板管理
        </Title>
        <Button icon={<IconPlus />} theme="solid" onClick={() => setCreateVisible(true)}>
          创建模板
        </Button>
      </div>

      <Table
        columns={columns}
        dataSource={templates}
        loading={loading}
        pagination={false}
        rowKey="id"
      />

      {createVisible && (
        <CreateVmConfigWizardWrapper
          visible={createVisible}
          onClose={() => setCreateVisible(false)}
          onSuccess={() => {
            setCreateVisible(false)
            void loadTemplates()
          }}
        />
      )}

      {editTarget && (
        <EditConfigDialog
          template={editTarget}
          onClose={() => setEditTarget(null)}
          onSuccess={() => {
            setEditTarget(null)
            void loadTemplates()
          }}
        />
      )}
    </div>
  )
}
