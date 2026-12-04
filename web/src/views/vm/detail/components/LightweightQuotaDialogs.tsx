/**
 * 轻量云配额管理员编辑弹窗（VM 详情页）
 * - 到期时间：调整日期或按 月/季/半年/年 续期
 * - 流量总量：增加流量（总量模式）或重置本期流量
 */
import { useState } from 'react'
import { Button, DatePicker, InputNumber, Modal, Toast } from '@douyinfe/semi-ui'
import type { LightweightVMQuota } from '@/api/vpc'
import { updateLightweightVmQuota, resetLightweightVmTraffic } from '@/api/user'
import { buildLightweightQuotaPayload } from '@/views/user/utils'
import { confirmModal } from '@/utils/confirm'
import type { LightweightVmQuotaPayload } from '@/api/user'

interface QuotaDialogProps {
  vmName: string
  quota: LightweightVMQuota
  onSaved: () => void
  onCancel: () => void
}

export function ExpireEditDialog({ vmName, quota, onSaved, onCancel }: QuotaDialogProps) {
  const [expireAt, setExpireAt] = useState<Date | null>(quota.expire_at ? new Date(quota.expire_at) : null)
  const [saving, setSaving] = useState(false)
  const owner = quota.username || ''

  const renew = (months: number) => {
    const base = expireAt && expireAt.getTime() > Date.now() ? expireAt : new Date()
    const next = new Date(base)
    next.setMonth(next.getMonth() + months)
    setExpireAt(next)
  }

  const submit = async () => {
    setSaving(true)
    try {
      const payload = buildLightweightQuotaPayload({
        ...quota,
        vm_name: vmName,
        expire_at: expireAt ? expireAt.toISOString() : null,
      } as Partial<LightweightVmQuotaPayload> & { vm_name: string })
      await updateLightweightVmQuota(owner, payload)
      Toast.success('到期时间已更新')
      onSaved()
    } catch {
      // 请求层已提示
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="调整服务器到期时间"
      visible
      onCancel={onCancel}
      onOk={() => void submit()}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      width={520}
    >
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, fontWeight: 500 }}>到期时间</div>
        <DatePicker
          type="dateTime"
          value={expireAt ?? undefined}
          onChange={(date) => setExpireAt(date instanceof Date ? date : null)}
          placeholder="留空表示永久不限制"
          style={{ width: '100%' }}
        />
      </div>
      <div style={{ marginBottom: 8, fontWeight: 500 }}>快捷续期</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="small" onClick={() => renew(1)}>+1 月</Button>
        <Button size="small" onClick={() => renew(3)}>+1 季</Button>
        <Button size="small" onClick={() => renew(6)}>+半年</Button>
        <Button size="small" onClick={() => renew(12)}>+1 年</Button>
      </div>
      <p style={{ marginTop: 12, fontSize: 12, color: "var(--semi-color-text-2)" }}>
        到期后服务器将停机断网，用户无法开机；续期或调整到期时间后即可恢复使用。
        流量每月按开通时间自动重置一次。
      </p>
    </Modal>
  )
}

export function NetworkQuotaEditDialog({ vmName, quota, onSaved, onCancel }: QuotaDialogProps) {
  const [portForwards, setPortForwards] = useState(quota.max_port_forwards || 0)
  const [downMbps, setDownMbps] = useState(quota.bandwidth_down_mbps || 0)
  const [upMbps, setUpMbps] = useState(quota.bandwidth_up_mbps || 0)
  const [saving, setSaving] = useState(false)
  const owner = quota.username || ''

  const submit = async () => {
    setSaving(true)
    try {
      const payload = buildLightweightQuotaPayload({
        ...quota,
        vm_name: vmName,
        max_port_forwards: portForwards,
        bandwidth_down_mbps: downMbps,
        bandwidth_up_mbps: upMbps,
      } as Partial<LightweightVmQuotaPayload> & { vm_name: string })
      await updateLightweightVmQuota(owner, payload)
      Toast.success('网络配额已更新')
      onSaved()
    } catch {
      // 请求层已提示
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="编辑网络配额"
      visible
      onCancel={onCancel}
      onOk={() => void submit()}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      width={520}
    >
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, fontWeight: 500 }}>NAT 端口数量</div>
        <InputNumber
          style={{ width: '100%' }}
          value={portForwards}
          min={0}
          onChange={(v) => setPortForwards(Number(v) || 0)}
        />
      </div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, fontWeight: 500 }}>下行带宽 (Mbps)</div>
        <InputNumber
          style={{ width: '100%' }}
          value={downMbps}
          min={0}
          onChange={(v) => setDownMbps(Number(v) || 0)}
        />
      </div>
      <div style={{ marginBottom: 8, fontWeight: 500 }}>上行带宽 (Mbps)</div>
      <InputNumber
        style={{ width: '100%' }}
        value={upMbps}
        min={0}
        onChange={(v) => setUpMbps(Number(v) || 0)}
      />
      <p style={{ marginTop: 12, fontSize: 12, color: 'var(--semi-color-text-2)' }}>
        0 表示不限制；带宽调整后对运行中的服务器即时生效。
      </p>
    </Modal>
  )
}

export function TrafficEditDialog({ vmName, quota, onSaved, onCancel }: QuotaDialogProps) {
  const [addGb, setAddGb] = useState(10)
  const [busy, setBusy] = useState(false)
  const limited = !!(quota.is_limited_down || quota.is_limited_up)
  const owner = quota.username || ''

  const submitAdd = async () => {
    if (!addGb || addGb <= 0) {
      Toast.warning('请填写要增加的流量')
      return
    }
    setBusy(true)
    try {
      const payload = buildLightweightQuotaPayload({
        ...quota,
        vm_name: vmName,
        traffic_mode: 'total',
        traffic_total_gb: Number(quota.traffic_total_gb || 0) + Number(addGb),
      } as Partial<LightweightVmQuotaPayload> & { vm_name: string })
      await updateLightweightVmQuota(owner, payload)
      Toast.success(`已增加 ${addGb} GB 流量`)
      onSaved()
    } catch {
      // 请求层已提示
    } finally {
      setBusy(false)
    }
  }

  const submitReset = async () => {
    if (!await confirmModal({ title: '重置本期流量', content: `将 ${vmName} 本期已用流量清零并解除停机断网限制？`, okText: '重置流量' })) return
    setBusy(true)
    try {
      await resetLightweightVmTraffic(owner, vmName)
      Toast.success('本期流量已重置')
      onSaved()
    } catch {
      // 请求层已提示
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="调整流量配额"
      visible
      onCancel={onCancel}
      footer={null}
      width={520}
    >
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, fontWeight: 500 }}>
          当前用量
          {limited && <span style={{ color: 'var(--semi-color-danger)' }}>（已超限停机断网）</span>}
        </div>
        <span className="qvm-num">
          {quota.traffic_mode === 'total'
            ? `${quota.used_traffic_total_gb || '0'} GB / ${quota.traffic_total_gb && quota.traffic_total_gb > 0 ? `${quota.traffic_total_gb} GB` : '不限'}`
            : `${((parseFloat(quota.used_traffic_down_gb || '0') + parseFloat(quota.used_traffic_up_gb || '0')) || 0).toFixed(2)} GB / 下行 ${quota.traffic_down_gb || 0} GB · 上行 ${quota.traffic_up_gb || 0} GB`}
        </span>
      </div>

      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, fontWeight: 500 }}>增加流量（总量模式）</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <InputNumber value={addGb} min={1} max={10000} onChange={(v) => setAddGb(Number(v) || 0)} style={{ flex: 1 }} />
          <Button theme="solid" type="primary" loading={busy} onClick={() => void submitAdd()}>
            增加 {addGb} GB
          </Button>
        </div>
      </div>

      <div style={{ marginBottom: 8, fontWeight: 500 }}>重置本期流量</div>
      <Button type="danger" theme="light" loading={busy} onClick={() => void submitReset()}>
        流量清零并解除限制
      </Button>

      <p style={{ marginTop: 12, fontSize: 12, color: "var(--semi-color-text-2)" }}>
        超限停机后需在此增加流量或重置流量，用户方可重新开机；流量每月按开通时间自动重置。
      </p>
    </Modal>
  )
}
