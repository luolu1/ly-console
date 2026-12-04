/**
 * 轻量云配额编辑分区（编辑模式）
 * - expire 模式：服务器到期时间调整与快捷续期（放基础配置）
 * - network 模式：月流量总量（直接编辑）、NAT 端口数量、上下行带宽、重置本期流量（放网络管理）
 * 配额保存统一走编辑表单底部的「保存修改」按钮（savePendingLightweightQuota），
 * 重置本期流量为即时操作，不依赖表单保存。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Banner, Button, DatePicker, InputNumber, Toast } from '@douyinfe/semi-ui'
import { getVMVPCBinding, type VpcBindingInfo } from '@/api/vpc'
import { updateLightweightVmQuota, resetLightweightVmTraffic } from '@/api/user'
import { buildLightweightQuotaPayload } from '@/views/user/utils'
import type { LightweightVmQuotaPayload } from '@/api/user'
import { confirmModal } from '@/utils/confirm'
import SectionCard from './SectionCard'
import FormField from './FormField'
import { useUserStore } from '@/stores/user'

interface LightweightQuotaSectionProps {
  vmName: string
  mode: 'expire' | 'network'
}

type QuotaPendingSaver = () => Promise<void>

const quotaSavers = new Set<QuotaPendingSaver>()

function registerLightweightQuotaSaver(fn: QuotaPendingSaver): () => void {
  quotaSavers.add(fn)
  return () => {
    quotaSavers.delete(fn)
  }
}

/** 编辑表单「保存修改」时调用：保存所有已挂载配额分区中的未保存修改 */
export async function savePendingLightweightQuota(): Promise<void> {
  for (const save of Array.from(quotaSavers)) {
    await save()
  }
}

export default function LightweightQuotaSection({ vmName, mode }: LightweightQuotaSectionProps) {
  const role = useUserStore((s) => s.role)
  const isAdmin = role === 'admin'
  const [vpcInfo, setVpcInfo] = useState<VpcBindingInfo | null>(null)
  const [expireAt, setExpireAt] = useState<Date | null>(null)
  const [portForwards, setPortForwards] = useState(0)
  const [downMbps, setDownMbps] = useState(0)
  const [upMbps, setUpMbps] = useState(0)
  const [trafficTotalGb, setTrafficTotalGb] = useState(0)
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const refresh = useCallback(() => {
    if (!vmName) return
    getVMVPCBinding(vmName)
      .then((res) => {
        setVpcInfo(res.data)
        const quota = res.data?.lightweight_quota
        if (quota) {
          setExpireAt(quota.expire_at ? new Date(quota.expire_at) : null)
          setPortForwards(quota.max_port_forwards || 0)
          setDownMbps(quota.bandwidth_down_mbps || 0)
          setUpMbps(quota.bandwidth_up_mbps || 0)
          setTrafficTotalGb(quota.traffic_total_gb || 0)
          baselineRef.current = {
            expireAtISO: quota.expire_at ?? null,
            trafficTotalGb: quota.traffic_total_gb || 0,
            portForwards: quota.max_port_forwards || 0,
            downMbps: quota.bandwidth_down_mbps || 0,
            upMbps: quota.bandwidth_up_mbps || 0,
          }
        }
      })
      .catch(() => setVpcInfo(null))
      .finally(() => setLoaded(true))
  }, [vmName])

  const quota = vpcInfo?.lightweight_quota ?? null

  const stateRef = useRef({ quota, expireAt, portForwards, downMbps, upMbps, trafficTotalGb })
  stateRef.current = { quota, expireAt, portForwards, downMbps, upMbps, trafficTotalGb }
  const baselineRef = useRef({
    expireAtISO: null as string | null,
    trafficTotalGb: 0,
    portForwards: 0,
    downMbps: 0,
    upMbps: 0,
  })
  const submitRef = useRef<(patch: Partial<LightweightVmQuotaPayload>, successText: string) => Promise<void>>(
    async () => {},
  )

  const submitQuota = useCallback(
    async (patch: Partial<LightweightVmQuotaPayload>, successText: string) => {
      const current = stateRef.current.quota
      if (!current) return
      setSaving(true)
      try {
        const payload = buildLightweightQuotaPayload({
          ...current,
          vm_name: vmName,
          ...patch,
        } as Partial<LightweightVmQuotaPayload> & { vm_name: string })
        await updateLightweightVmQuota(current.username || '', payload)
        Toast.success(successText)
        refresh()
      } catch {
        // 请求层已提示
      } finally {
        setSaving(false)
      }
    },
    [vmName, refresh],
  )
  submitRef.current = submitQuota

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    const unregister = registerLightweightQuotaSaver(async () => {
      const s = stateRef.current
      if (!s.quota) return
      if (mode === 'expire') {
        const current = s.expireAt ? s.expireAt.toISOString() : null
        if (current === baselineRef.current.expireAtISO) return
        await submitRef.current({ expire_at: current }, '到期时间已更新')
        return
      }
      if (
        s.trafficTotalGb === baselineRef.current.trafficTotalGb &&
        s.portForwards === baselineRef.current.portForwards &&
        s.downMbps === baselineRef.current.downMbps &&
        s.upMbps === baselineRef.current.upMbps
      ) {
        return
      }
      await submitRef.current(
        {
          traffic_mode: 'total',
          traffic_total_gb: s.trafficTotalGb,
          max_port_forwards: s.portForwards,
          bandwidth_down_mbps: s.downMbps,
          bandwidth_up_mbps: s.upMbps,
        },
        '网络配额已更新',
      )
    })
    return unregister
  }, [mode])

  if (!isAdmin || (loaded && !quota)) {
    return null
  }

  const renew = (months: number) => {
    const base = expireAt && expireAt.getTime() > Date.now() ? expireAt : new Date()
    const next = new Date(base)
    next.setMonth(next.getMonth() + months)
    setExpireAt(next)
  }

  const submitResetTraffic = async () => {
    if (!await confirmModal({ title: '重置本期流量', content: `将 ${vmName} 本期已用流量清零并解除停机断网限制？`, okText: '重置流量' })) return
    setSaving(true)
    try {
      await resetLightweightVmTraffic(quota?.username || '', vmName)
      Toast.success('本期流量已重置')
      refresh()
    } catch {
      // 请求层已提示
    } finally {
      setSaving(false)
    }
  }

  if (mode === 'expire') {
    return (
      <SectionCard title="服务器到期时间">
        <FormField label="到期时间" tip="留空表示永久不限制；到期后服务器将停机断网并移入回收站。修改后点击底部「保存修改」生效">
          <DatePicker
            type="dateTime"
            value={expireAt ?? undefined}
            onChange={(date) => setExpireAt(date instanceof Date ? date : null)}
            placeholder="留空表示永久不限制"
            style={{ width: '100%' }}
          />
        </FormField>
        <FormField label="快捷续期" tip="选择后点击底部「保存修改」生效">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="small" onClick={() => renew(1)}>+1 月</Button>
            <Button size="small" onClick={() => renew(3)}>+1 季</Button>
            <Button size="small" onClick={() => renew(6)}>+半年</Button>
            <Button size="small" onClick={() => renew(12)}>+1 年</Button>
          </div>
        </FormField>
      </SectionCard>
    )
  }

  return (
    <SectionCard title="网络配额">
      {quota ? (
        <Banner
          type="info"
          closeIcon={null}
          style={{ marginBottom: 12 }}
          description={
            quota.traffic_mode === 'total'
              ? `本期已用：${quota.used_traffic_total_gb || '0'} GB（每月按开通时间自动重置）`
              : `本期已用：下行 ${quota.used_traffic_down_gb || '0'} GB / 上行 ${quota.used_traffic_up_gb || '0'} GB`
          }
        />
      ) : null}
      <div className="qvm-vf-grid-2">
        <FormField label="月流量总量 (GB)" tip="0 表示不限；调小到低于已用量会触发超限停机断网。修改后点击底部「保存修改」生效">
          <InputNumber
            style={{ width: '100%' }}
            value={trafficTotalGb}
            min={0}
            step={1}
            precision={2}
            onChange={(v) => setTrafficTotalGb(Number(v) || 0)}
          />
        </FormField>
        <FormField label="NAT 端口数量" tip="0 表示不限制。修改后点击底部「保存修改」生效">
          <InputNumber style={{ width: '100%' }} value={portForwards} min={0} onChange={(v) => setPortForwards(Number(v) || 0)} />
        </FormField>
        <FormField label="下行带宽 (Mbps)" tip="0 表示不限制。修改后点击底部「保存修改」生效">
          <InputNumber style={{ width: '100%' }} value={downMbps} min={0} onChange={(v) => setDownMbps(Number(v) || 0)} />
        </FormField>
        <FormField label="上行带宽 (Mbps)" tip="0 表示不限制。修改后点击底部「保存修改」生效">
          <InputNumber style={{ width: '100%' }} value={upMbps} min={0} onChange={(v) => setUpMbps(Number(v) || 0)} />
        </FormField>
        <FormField label="重置本期流量" tip="立即清零已用流量并解除停机断网限制，无需保存">
          <Button type="danger" theme="light" loading={saving} onClick={() => void submitResetTraffic()}>
            流量清零
          </Button>
        </FormField>
      </div>
    </SectionCard>
  )
}
