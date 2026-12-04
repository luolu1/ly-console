import { useEffect, useState } from 'react'
import { Banner, Button, Checkbox, Input, Select } from '@douyinfe/semi-ui'
import { useNavigate } from 'react-router'
import { bindPublicIP, getPublicIPs, previewPublicIP, type PublicIpItem, type PublicIpMode, type PublicIpPreview } from '@/api/publicIp'
import { getUserList } from '@/api/user'
import { getVmList } from '@/api/vm'
import { useUserStore } from '@/stores/user'
import { ALL_PUBLIC_IP_MODES, publicIpModeLabel } from '@/views/public-ip/utils'

type VmOption = { readonly name: string; readonly username: string }

export default function PublicIpAllocationForm() {
  const navigate = useNavigate()
  const [ips, setIps] = useState<PublicIpItem[]>([])
  const [vms, setVms] = useState<VmOption[]>([])
  const [ipId, setIpId] = useState<number>()
  const [vmName, setVmName] = useState('')
  const [username, setUsername] = useState('')
  const [privateIp, setPrivateIp] = useState('')
  const [mode, setMode] = useState<PublicIpMode>('nat')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<PublicIpPreview | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([getPublicIPs(), getVmList(), getUserList()]).then(([ipResponse, vmResponse, userResponse]) => {
      if (!active) return
      setIps((ipResponse.data || []).filter((item) => !item.binding && (!item.status || item.status === 'free')))
      const owners = new Map((userResponse.data || []).flatMap((user) =>
        (user.vms || []).map((name) => [name, user.username] as const)))
      setVms((vmResponse.data || []).map((vm) => ({ name: vm.name, username: owners.get(vm.name) || '' })))
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : '公网 IP 或虚拟机加载失败')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reload])

  const selected = ips.find((item) => item.id === ipId)
  const isIPv6 = selected?.address_family === 'ipv6' || !!selected?.ip.includes(':')
  const modes = selected?.modes?.length ? selected.modes : ALL_PUBLIC_IP_MODES.filter((item) =>
    selected?.supported_modes ? selected.supported_modes.split(',').map((value) => value.trim()).includes(item) : item === 'nat')
  const supportedModes = modes.filter((item) => !isIPv6 || item !== 'nat')
  const canPreview = !!selected && vms.some((vm) => vm.name === vmName) && supportedModes.includes(mode) && !loading && !result
  const payload = { vm_name: vmName, mode, ...(username.trim() ? { username: username.trim() } : {}),
    ...(!isIPv6 && privateIp.trim() ? { vm_private_ip: privateIp.trim() } : {}) }
  const invalidate = () => { setPreview(null); setConfirmed(false); setError('') }

  const loadPreview = async () => {
    if (!useUserStore.getState().isAdmin() || !canPreview || busy || !selected) return
    setBusy(true)
    setError('')
    setPreview(null)
    setConfirmed(false)
    try {
      const response = await previewPublicIP(selected.id, payload)
      setPreview(response.data || null)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '规则预览失败')
    } finally { setBusy(false) }
  }

  const submit = async () => {
    if (!useUserStore.getState().isAdmin() || !canPreview || busy || !selected || !preview || !confirmed) return
    setBusy(true)
    setError('')
    try {
      const response = await bindPublicIP(selected.id, payload)
      setResult(response.data?.task_id
        ? `绑定任务已提交，任务 ID：${response.data.task_id}。规则尚需异步应用，请在任务中心查看结果。`
        : '绑定请求已接受，规则尚需异步应用，请在任务中心查看结果。')
      setConfirmed(false)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '绑定请求失败')
    } finally { setBusy(false) }
  }

  return (
    <section className="network-create-form" aria-label="公网 IP 分配配置">
      <Banner type="info" closeIcon={null} description="选择空闲公网 IP 和目标虚拟机，先预览规则，再提交绑定任务。绑定使用后端高风险二次验证。" />
      <div className="network-create-field">
        <label id="allocation-ip-label">空闲公网 IP（必填）</label>
        <Select aria-labelledby="allocation-ip-label" className="network-create-select" filter loading={loading}
          disabled={loading || busy || !!result} value={ipId} placeholder="选择空闲公网 IP"
          optionList={ips.map((item) => ({ value: item.id, label: item.ip }))}
          onChange={(value) => {
            invalidate()
            const row = ips.find((item) => item.id === value)
            setIpId(row?.id)
            const available = row?.modes?.length ? row.modes : ALL_PUBLIC_IP_MODES.filter((item) =>
              row?.supported_modes ? row.supported_modes.split(',').map((text) => text.trim()).includes(item) : item === 'nat')
            setMode(available.find((item) => !(row?.address_family === 'ipv6' || row?.ip.includes(':')) || item !== 'nat') || 'nat')
          }} />
        {!loading && !ips.length && <p>没有空闲公网 IP，请先在公网 IP 列表中添加资源或释放已有绑定。</p>}
      </div>
      <div className="network-create-field">
        <label id="allocation-vm-label">目标虚拟机（必填）</label>
        <Select aria-labelledby="allocation-vm-label" className="network-create-select" filter value={vmName || undefined}
          disabled={loading || busy || !!result} placeholder="选择虚拟机"
          optionList={vms.map((vm) => ({ value: vm.name, label: vm.username ? `${vm.name}（${vm.username}）` : vm.name }))}
          onChange={(value) => { invalidate(); setVmName(String(value)); setUsername(vms.find((vm) => vm.name === value)?.username || '') }} />
        {!loading && !vms.length && <p>没有可分配的虚拟机。</p>}
      </div>
      <div className="network-create-field">
        <label htmlFor="allocation-owner">归属用户名（可选）</label>
        <Input id="allocation-owner" value={username} disabled={busy || !!result}
          onChange={(value) => { invalidate(); setUsername(value) }} placeholder="留空由后端解析归属" />
      </div>
      <div className="network-create-field">
        <label id="allocation-mode-label">绑定模式（必填）</label>
        <Select aria-labelledby="allocation-mode-label" className="network-create-select" value={mode}
          disabled={!selected || busy || !!result} optionList={supportedModes.map((item) => ({ value: item, label: publicIpModeLabel(item) }))}
          onChange={(value) => { const next = supportedModes.find((item) => item === value); if (next) { invalidate(); setMode(next) } }} />
        {selected && !supportedModes.length && <p>该公网 IP 没有可用绑定模式，请检查资源配置。IPv6 不支持 NAT。</p>}
      </div>
      {!isIPv6 && <div className="network-create-field">
        <label htmlFor="allocation-private-ip">VM 私网 IP（可选）</label>
        <Input id="allocation-private-ip" value={privateIp} disabled={busy || !!result}
          onChange={(value) => { invalidate(); setPrivateIp(value) }} placeholder="留空由后端解析或使用静态绑定" />
      </div>}
      {preview && <div className="network-create-preview">
        <h3>规则预览</h3>
        <pre>{preview.commands?.join('\n') || '后端未返回命令，请核对配置提示。'}</pre>
        {preview.config_hint && <p>{preview.config_hint}</p>}
        {preview.warnings?.map((warning) => <Banner key={warning} type="warning" closeIcon={null} description={warning} />)}
        {isIPv6 && <p>请按预览提示配置 VM 主网卡上的公网 IPv6 /128 和链路本地默认网关。</p>}
        <Checkbox checked={confirmed} disabled={busy || !!result} onChange={(event) => setConfirmed(Boolean(event.target.checked))}>我已核对规则和配置提示，确认绑定到所选虚拟机</Checkbox>
      </div>}
      {error && <Banner type="danger" closeIcon={null} description={error} />}
      {result && <Banner type="info" closeIcon={null} description={result} />}
      <div className="network-create-actions">
        <Button type="primary" theme="solid" disabled={!canPreview || !preview || !confirmed} loading={busy} onClick={() => void submit()}>提交绑定任务</Button>
        <Button disabled={!canPreview || busy} onClick={() => void loadPreview()}>预览规则</Button>
        <Button disabled={busy} onClick={() => { invalidate(); setLoading(true); setIps([]); setVms([]); setReload((value) => value + 1) }}>重新加载资源</Button>
        <Button disabled={busy} onClick={() => navigate('/public-ip')}>公网 IP 列表</Button>
        {result && <Button onClick={() => navigate('/task')}>查看任务中心</Button>}
      </div>
    </section>
  )
}
