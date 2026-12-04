import { useState } from 'react'
import { Modal, Form, Select, Toast } from '@douyinfe/semi-ui'
import { createQuotaTemplate, type QuotaTemplatePayload } from '@/api/quota-template'

interface CreateDialogProps {
  onClose: () => void
  onSuccess: () => void
}

export default function CreateDialog({ onClose, onSuccess }: CreateDialogProps) {
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (values: Record<string, unknown>) => {
    setSubmitting(true)
    try {
      const payload: QuotaTemplatePayload = {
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
      
      const res = await createQuotaTemplate(payload)
      if (res.data.code === 200) {
        Toast.success('配额模板已创建')
        onSuccess()
      }
    } catch (error) {
      // 请求层已提示
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title="创建配额模板"
      visible
      onCancel={onClose}
      width={600}
      footer={null}
    >
      <Form
        onSubmit={(values) => void handleSubmit(values)}
        initValues={{
          traffic_mode: 'bidirectional_total',
          vcpu: 2,
          ram_mb: 2048,
          disk_gb: 40,
          traffic_total_gb: 500,
          bandwidth_down_mbps: 100,
          bandwidth_up_mbps: 50,
          max_port_forwards: 10,
          max_snapshots: 3,
          is_default: false,
          enabled: true,
        }}
      >
        <Form.Input
          field="name"
          label="标识名称"
          placeholder="例如: 2c-2g-500g"
          rules={[{ required: true, message: '请输入标识名称' }]}
          style={{ width: '100%' }}
        />
        
        <Form.Input
          field="display_name"
          label="显示名称"
          placeholder="例如: 2C-2G-500G"
          rules={[{ required: true, message: '请输入显示名称' }]}
          style={{ width: '100%' }}
        />
        
        <Form.TextArea
          field="description"
          label="描述"
          placeholder="配额模板描述"
          style={{ width: '100%' }}
        />
        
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
        
        <Form.Select
          field="traffic_mode"
          label="流量模式"
          style={{ width: '100%' }}
        >
          <Select.Option value="bidirectional_total">双向总量</Select.Option>
          <Select.Option value="bidirectional_separate">双向分开</Select.Option>
        </Form.Select>
        
        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="traffic_total_gb"
            label="月流量总量 (GB)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="traffic_down_gb"
            label="下行流量 (GB)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="traffic_up_gb"
            label="上行流量 (GB)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
        </div>
        
        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="bandwidth_down_mbps"
            label="下行带宽 (Mbps)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="bandwidth_up_mbps"
            label="上行带宽 (Mbps)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
        </div>
        
        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="max_port_forwards"
            label="端口转发上限"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="max_snapshots"
            label="快照上限"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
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
            {submitting ? '创建中...' : '创建'}
          </button>
        </div>
      </Form>
    </Modal>
  )
}
