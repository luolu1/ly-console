import { useState } from 'react'
import { Modal, Form, Select, Toast } from '@douyinfe/semi-ui'
import {
  updateQuotaTemplate,
  type QuotaTemplate,
  type QuotaTemplatePayload,
} from '@/api/quota-template'

interface EditDialogProps {
  template: QuotaTemplate
  onClose: () => void
  onSuccess: () => void
}

export default function EditDialog({ template, onClose, onSuccess }: EditDialogProps) {
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (values: Record<string, unknown>) => {
    setSubmitting(true)
    try {
      const payload: Partial<QuotaTemplatePayload> = {
        name: values.name as string,
        display_name: values.display_name as string,
        description: values.description as string,
        vcpu: values.vcpu as number,
        ram_mb: values.ram_mb as number,
        disk_gb: values.disk_gb as number,
        traffic_mode: values.traffic_mode as string,
        traffic_down_gb: values.traffic_down_gb as number,
        traffic_up_gb: values.traffic_up_gb as number,
        traffic_total_gb: values.traffic_total_gb as number,
        bandwidth_down_mbps: values.bandwidth_down_mbps as number,
        bandwidth_up_mbps: values.bandwidth_up_mbps as number,
        max_port_forwards: values.max_port_forwards as number,
        max_snapshots: values.max_snapshots as number,
        is_default: values.is_default as boolean,
        enabled: values.enabled as boolean,
      }

      const res = await updateQuotaTemplate(template.id, payload)
      if (res.data.code === 200) {
        Toast.success('配额模板已更新')
        onSuccess()
      }
    } catch (error) {
      // 请求层已提示
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal title="编辑配额模板" visible onCancel={onClose} width={600} footer={null}>
      <Form onSubmit={(values) => void handleSubmit(values)} initValues={template as unknown as Record<string, unknown>}>
        <Form.Input
          field="name"
          label="标识名称"
          rules={[{ required: true, message: '请输入标识名称' }]}
          style={{ width: '100%' }}
        />

        <Form.Input
          field="display_name"
          label="显示名称"
          rules={[{ required: true, message: '请输入显示名称' }]}
          style={{ width: '100%' }}
        />

        <Form.TextArea field="description" label="描述" style={{ width: '100%' }} />

        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="vcpu"
            label="CPU 核心"
            min={1}
            max={128}
            rules={[{ required: true }]}
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="ram_mb"
            label="内存 (MB)"
            min={512}
            step={512}
            rules={[{ required: true }]}
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="disk_gb"
            label="系统盘 (GB)"
            min={10}
            rules={[{ required: true }]}
            style={{ flex: 1 }}
          />
        </div>

        <Form.Select field="traffic_mode" label="流量模式" style={{ width: '100%' }}>
          <Select.Option value="bidirectional_total">双向总量</Select.Option>
        </Form.Select>

        <Form.InputNumber
          field="traffic_total_gb"
          label="月流量总量 (GB)"
          min={0}
          style={{ width: '100%' }}
        />

        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="bandwidth_down_mbps"
            label="下行带宽 (Mbps)"
            min={0}
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="bandwidth_up_mbps"
            label="上行带宽 (Mbps)"
            min={0}
            style={{ flex: 1 }}
          />
        </div>

        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="max_port_forwards"
            label="端口转发上限"
            min={0}
            style={{ flex: 1 }}
          />
          <Form.InputNumber field="max_snapshots" label="快照上限" min={0} style={{ flex: 1 }} />
        </div>

        <div style={{ display: 'flex', gap: 32 }}>
          <Form.Switch field="is_default" label="设为默认模板" />
          <Form.Switch field="enabled" label="启用" />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" className="semi-button semi-button-tertiary" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="semi-button semi-button-primary" disabled={submitting}>
            {submitting ? '保存中...' : '保存'}
          </button>
        </div>
      </Form>
    </Modal>
  )
}
