import { useEffect, useState } from 'react'
import { Banner, Button, Checkbox, Input, Select } from '@douyinfe/semi-ui'
import { useNavigate } from 'react-router'
import { createNetworkBridge, getHostInterfaces, type HostInterface } from '@/api/network'
import { useUserStore } from '@/stores/user'

export default function BridgeCreationForm() {
  const navigate = useNavigate()
  const [interfaces, setInterfaces] = useState<HostInterface[]>([])
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [uplink, setUplink] = useState('')
  const [migrate, setMigrate] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState('')

  useEffect(() => {
    let active = true
    getHostInterfaces().then((response) => {
      if (active) setInterfaces((response.data || []).filter((item) => item.physical))
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : '物理网卡加载失败')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reload])

  const selected = interfaces.find((item) => item.name === uplink)
  const canSubmit = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,14}$/.test(name.trim()) &&
    !!selected && !selected.ovs_port && !selected.managed_bridge && confirmed && !loading && !result

  const submit = async () => {
    if (!useUserStore.getState().isAdmin() || !canSubmit || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const response = await createNetworkBridge({
        name: name.trim(), mode: 'bridge', uplink_if: uplink, migrate_host_ip: migrate,
      })
      const data = response.data
      const taskId = data && typeof data === 'object' && 'task_id' in data ? data.task_id : undefined
      setResult(typeof taskId === 'string' || typeof taskId === 'number'
        ? `网桥创建任务已提交，任务 ID：${taskId}。请在任务中心查看执行结果。`
        : response.message || '网桥创建请求已接受，请返回网络列表查看实际状态。')
      setConfirmed(false)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '网桥创建请求失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="network-create-form" aria-label="桥接网桥配置">
      <Banner type="warning" closeIcon={null}
        description="桥接物理网卡或迁移宿主机 IP 可能中断管理连接。请先准备带外控制台和回滚方式；提交后由后端要求高风险二次验证。" />
      <div className="network-create-field">
        <label htmlFor="bridge-name">网桥名称（必填）</label>
        <Input id="bridge-name" value={name} maxLength={15} disabled={submitting || !!result}
          onChange={(value) => { setName(value); setConfirmed(false) }} placeholder="例如 brpub0" />
        <p>最多 15 位，使用字母、数字、下划线、点或连字符，以字母、数字或下划线开头。类型：桥接直通。</p>
      </div>
      <div className="network-create-field">
        <label id="bridge-uplink-label">物理网卡（必填）</label>
        <Select aria-labelledby="bridge-uplink-label" className="network-create-select" filter loading={loading}
          value={uplink || undefined} disabled={loading || submitting || !!result} placeholder="选择物理网卡"
          onChange={(value) => { setUplink(String(value)); setConfirmed(false) }}
          optionList={interfaces.map((item) => ({ value: item.name,
            disabled: !!item.ovs_port || !!item.managed_bridge,
            label: `${item.name}${item.default_route ? '（默认路由）' : ''}${item.managed_bridge || item.ovs_port ? '（已加入网桥）' : ''}`,
          }))} />
        {!loading && !interfaces.length && <p>未找到物理网卡，请检查宿主机设备或重新加载。</p>}
        {selected && <p>状态：{selected.state}；地址：{selected.addresses?.join('、') || '无'}；网关：{selected.gateway || '无'}；风险：{selected.risk || '后端未提供风险说明'}</p>}
      </div>
      <Checkbox checked={migrate} disabled={submitting || !!result}
        onChange={(event) => { setMigrate(Boolean(event.target.checked)); setConfirmed(false) }}>
        迁移宿主机 IP 到网桥
      </Checkbox>
      <p>物理网卡承载管理 IP 或默认路由时通常需要迁移。不开启迁移也可能导致连接中断，请核对所选网卡。</p>
      <Checkbox checked={confirmed} disabled={submitting || !!result}
        onChange={(event) => setConfirmed(Boolean(event.target.checked))}>
        我确认所选网卡和迁移设置，已准备回滚方式，并接受管理连接中断的风险
      </Checkbox>
      {error && <Banner type="danger" closeIcon={null} description={error} />}
      {result && <Banner type="info" closeIcon={null} description={result} />}
      <div className="network-create-actions">
        <Button type="primary" theme="solid" disabled={!canSubmit} loading={submitting} onClick={() => void submit()}>提交网桥创建</Button>
        <Button disabled={submitting} onClick={() => { setLoading(true); setError(''); setInterfaces([]); setConfirmed(false); setReload((value) => value + 1) }}>重新加载网卡</Button>
        {result && <Button onClick={() => navigate('/task')}>查看任务中心</Button>}
      </div>
    </section>
  )
}
