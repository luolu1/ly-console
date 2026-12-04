import { useState } from 'react'
import { Modal, Form, Toast } from '@douyinfe/semi-ui'
import { updateVmQuota, type UpdateVmQuotaPayload } from '@/api/vm'

interface VmQuotaEditDialogProps {
  vmName: string
  currentQuota: {
    traffic_mode?: string
    traffic_down_gb?: number
    traffic_up_gb?: number
    traffic_total_gb?: number
    bandwidth_down_mbps?: number
    bandwidth_up_mbps?: number
    max_port_forwards?: number
    max_snapshots?: number
    max_runtime_hours?: number
    expire_at?: string | null
  }
  onClose: () => void
  onSuccess: () => void
}

export default function VmQuotaEditDialog({
  vmName,
  currentQuota,
  onClose,
  onSuccess,
}: VmQuotaEditDialogProps) {
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (values: Record<string, unknown>) => {
    setSubmitting(true)
    try {
      const payload: UpdateVmQuotaPayload = {
        traffic_mode: values.traffic_mode as string,
        traffic_down_gb: values.traffic_down_gb as number,
        traffic_up_gb: values.traffic_up_gb as number,
        traffic_total_gb: values.traffic_total_gb as number,
        bandwidth_down_mbps: values.bandwidth_down_mbps as number,
        bandwidth_up_mbps: values.bandwidth_up_mbps as number,
        max_port_forwards: values.max_port_forwards as number,
        max_snapshots: values.max_snapshots as number,
        max_runtime_hours: values.max_runtime_hours as number,
        expire_at: values.expire_at ? (values.expire_at as Date).toISOString() : null,
      }

      const res = await updateVmQuota(vmName, payload)
      if ((res.data as { code: number }).code === 200) {
        Toast.success('VM配额已更新')
        onSuccess()
      }
    } catch (error) {
      // 请求层已提示
    } finally {
      setSubmitting(false)
    }
  }

  const initValues = {
    ...currentQuota,
    expire_at: currentQuota.expire_at ? new Date(currentQuota.expire_at) : null,
  }

  return (
    <Modal title={`编辑配额 - ${vmName}`} visible onCancel={onClose} width={600} footer={null}>
      <Form onSubmit={(values) => void handleSubmit(values)} initValues={initValues}>
        <div style={{ display: 'flex', gap: 16 }}>
          <Form.InputNumber
            field="traffic_down_gb"
            label="下行流量 (GB/月)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="traffic_up_gb"
            label="上行流量 (GB/月)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
          <Form.InputNumber
            field="traffic_total_gb"
            label="总流量 (GB/月)"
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
          <Form.InputNumber
            field="max_runtime_hours"
            label="运行时长 (小时/月)"
            min={0}
            placeholder="0表示不限"
            style={{ flex: 1 }}
          />
        </div>

        <Form.DatePicker
          field="expire_at"
          label="到期时间"
          type="dateTime"
          placeholder="不设置则永久有效"
          style={{ width: '100%' }}
        />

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
