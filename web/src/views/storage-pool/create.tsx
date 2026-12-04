import { useEffect, useState } from 'react'
import { Banner, Button, Checkbox, Input, Select } from '@douyinfe/semi-ui'
import { Link, useNavigate } from 'react-router'
import { getStoragePoolList, updateStoragePoolConfig, type HostStoragePoolInfo } from '@/api/storagePool'
import { ROLES } from '@/config/constants'
import { useUserStore } from '@/stores/user'
import { flattenChildren } from './utils'
import CreateVolumeDialog from './dialogs/CreateVolumeDialog'
import './storage-pool.css'
import './create.css'

export default function StoragePoolCreatePage() {
  const isAdmin = useUserStore((state) => state.role === ROLES.admin)
  const navigate = useNavigate()
  const [pools, setPools] = useState<HostStoragePoolInfo[]>([])
  const [poolId, setPoolId] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [volumeDialogOpen, setVolumeDialogOpen] = useState(false)
  const [volumeSubmitted, setVolumeSubmitted] = useState(false)

  useEffect(() => {
    if (!isAdmin) return
    let active = true
    getStoragePoolList().then((response) => {
      if (active) setPools(flattenChildren(response.data || []))
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : '存储设备加载失败')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [isAdmin, reload])

  const selected = pools.find((pool) => pool.id === poolId)
  const canEnable = !!selected?.can_use_for_vm && !selected.system_disk && !selected.readonly
  const canSave = !!selected && !selected.system_disk && !selected.readonly &&
    (!enabled || canEnable) && !!displayName.trim() && !loading && !saved

  const save = async () => {
    if (!useUserStore.getState().isAdmin() || !canSave || saving || !selected) return
    setSaving(true)
    setError('')
    try {
      await updateStoragePoolConfig(selected.id, { display_name: displayName.trim(), enabled })
      setSaved(true)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '存储池配置保存失败')
    } finally { setSaving(false) }
  }

  return (
    <main className="pool-create">
      <header className="pool-create-header">
        <h2>创建存储池</h2>
        <Button onClick={() => navigate('/storage-pool')}>返回存储池列表</Button>
      </header>
      {!isAdmin ? <Banner type="warning" closeIcon={null} description="仅管理员可注册或启用宿主机存储池。" /> : (
        <section className="pool-create-form" aria-label="注册已有存储设备">
          <h3>注册已有设备 / 配置启用</h3>
          <Banner type="info" closeIcon={null}
            description="此页面只保存现有设备的显示名称和启用状态，不创建分区、不格式化、不创建 LVM。系统盘和只读设备受保护，不可在此注册。" />
          <p>创建 LVM 存储卷是另一项操作，会初始化所选磁盘并清除数据。点击「创建 LVM 存储卷」打开配置向导；只有确认并提交任务后才会执行，高风险二次验证由请求层处理。</p>
          <div className="pool-create-field">
            <label id="pool-device-label">已有设备（必填）</label>
            <Select aria-labelledby="pool-device-label" className="pool-create-select" filter loading={loading}
              disabled={loading || saving || saved} value={poolId || undefined} placeholder="选择宿主机已有设备"
              optionList={pools.map((pool) => ({ value: pool.id,
                disabled: !!pool.system_disk || !!pool.readonly,
                label: `${pool.display_name || pool.name} · ${pool.device_path}${pool.system_disk ? '（系统盘，受保护）' : ''}${pool.readonly ? '（只读）' : ''}`,
              }))}
              onChange={(value) => {
                const pool = pools.find((item) => item.id === value)
                setPoolId(pool?.id || '')
                setDisplayName(pool?.display_name || pool?.name || '')
                setEnabled(!!pool?.enabled && !!pool.can_use_for_vm && !pool.system_disk && !pool.readonly)
                setError('')
              }} />
            {!loading && !pools.length && <p>没有可读取的存储设备，请检查宿主机或重新加载。</p>}
            {selected && <p>设备：{selected.device_path}；文件系统：{selected.fstype || '无'}；挂载位置：{selected.mount_path || selected.mountpoints?.join('、') || '未挂载'}</p>}
          </div>
          <div className="pool-create-field">
            <label htmlFor="pool-display-name">显示名称（必填）</label>
            <Input id="pool-display-name" value={displayName} disabled={!selected || saving || saved}
              onChange={setDisplayName} placeholder="供用户选择存储位置时识别" />
          </div>
          <Checkbox checked={enabled} disabled={!canEnable || saving || saved}
            onChange={(event) => setEnabled(Boolean(event.target.checked))}>启用为虚拟机存储位置</Checkbox>
          {selected && !canEnable && <Banner type="warning" closeIcon={null}
            description={selected.status_reason || '该设备目前不可用于虚拟机。请先在存储池列表检查挂载状态；本页面不会自动初始化设备。'} />}
          {error && <Banner type="danger" closeIcon={null} description={error} />}
          {saved && <Banner type="success" closeIcon={null} description="已有设备配置已保存。这是配置更新，不是异步 LVM 创建任务。" />}
          {volumeSubmitted && <Banner type="info" closeIcon={null} description={<>LVM 创建任务已提交，尚未完成。<Link to="/task">在任务中心查看进度</Link>，完成后重新加载设备。</>} />}
          <div className="pool-create-actions">
            <Button type="primary" theme="solid" disabled={!canSave} loading={saving} onClick={() => void save()}>保存存储池配置</Button>
            <Button disabled={saving} onClick={() => { setSaved(false); setLoading(true); setError(''); setPools([]); setReload((value) => value + 1) }}>重新加载设备</Button>
            <Button disabled={saving} onClick={() => setVolumeDialogOpen(true)}>创建 LVM 存储卷</Button>
          </div>
        </section>
      )}
      {isAdmin && volumeDialogOpen && <CreateVolumeDialog onClose={() => setVolumeDialogOpen(false)} onSubmitted={() => setVolumeSubmitted(true)} />}
    </main>
  )
}
