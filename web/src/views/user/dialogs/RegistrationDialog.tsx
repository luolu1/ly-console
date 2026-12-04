/**
 * 轻量云授权 VM 弹窗
 * - 授权已有 VM：从现有虚拟机中勾选并授权给用户（配额由配置模板定义，不再在此调整）
 * - 支持编辑授权 VM 的配额来源展示、移除授权，以及删除已开通 VM
 */
import { useEffect, useMemo, useState } from 'react'
import {
  Banner,
  Button,
  Modal,
  RadioGroup,
  Radio,
  Select,
  Table,
  Tag,
  Toast,
  Tooltip,
} from '@douyinfe/semi-ui'
import { IconDelete, IconRefresh } from '@douyinfe/semi-icons'
import type { ColumnProps } from '@douyinfe/semi-ui/lib/es/table'
import {
  assignVms,
  deleteLightweightRegisteredVm,
  deleteLightweightVmRegistration,
  removeLightweightRegisteredVm,
  type UserListItem,
} from '@/api/user'
import { getVmList, type VmListItem } from '@/api/vm'
import { vmConfigText } from '@/views/vm/utils'
import { confirmModal } from '@/utils/confirm'
import {
  registrationStatusLabel,
  registrationStatusTagColor,
} from '../utils'
import { useMountModalLifecycle } from '@/hooks/useMountModalLifecycle'

interface RegistrationDialogProps {
  row: UserListItem
  users: UserListItem[]
  onClose: () => void
  /** 任一提交成功后回调（父级刷新用户列表） */
  onChanged: () => void
}

/** 注册列表统一行结构（已保存注册 / 仅配额的已开通 VM / 本地草稿） */
interface RegRow {
  key: string
  id: number | null
  vm_name: string
  template: string
  vcpu: number | string
  ram: number | string
  disk_size: number | string
  status: string
  quota_only?: boolean
}

export default function RegistrationDialog({
  row,
  users,
  onClose,
  onChanged,
}: RegistrationDialogProps) {
  const { modalVisible, requestClose, afterModalClose } = useMountModalLifecycle(onClose)
  const [submitting, setSubmitting] = useState(false)
  const [removingVm, setRemovingVm] = useState('')
  // 已保存注册项 / 已开通 VM 单配额（本地副本，操作后局部更新）
  const [registrations, setRegistrations] = useState(
    (row.lightweight_vm_registrations || []).map((item) => ({ ...item })),
  )
  const [quotas, setQuotas] = useState((row.lightweight_quotas || []).map((item) => ({ ...item })))
  // 分配已有 VM（列表同时用于已开通 VM 规格回显）
  const [existingVms, setExistingVms] = useState<string[]>([])
  const [allVms, setAllVms] = useState<VmListItem[]>([])
  const [loadingVms, setLoadingVms] = useState(false)
  const [vmsLoaded, setVmsLoaded] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<RegRow | null>(null)
  const [deleteMode, setDeleteMode] = useState<'remove' | 'delete'>('remove')

  /** 懒加载全部 VM */
  const ensureVmList = async () => {
    if (vmsLoaded || loadingVms) return
    setLoadingVms(true)
    try {
      const res = await getVmList()
      setAllVms(res.data || [])
      setVmsLoaded(true)
    } catch {
      // 请求层已提示
    } finally {
      setLoadingVms(false)
    }
  }

  // 存在仅配额的已开通 VM（无注册记录）时，加载 VM 列表用于规格回显
  useEffect(() => {
    const registeredNames = new Set(registrations.map((item) => item.vm_name))
    if (quotas.some((item) => !registeredNames.has(item.vm_name))) {
      void ensureVmList()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** VM 是否已被其他用户占用 */
  const isVmAssigned = (vmName: string) =>
    users.some((u) => u.username !== row.username && (u.vms || []).includes(vmName))

  /** 合并展示行：已保存注册 + 仅配额的已开通 VM + 本地草稿 */
  const rows = useMemo<RegRow[]>(() => {
    const registeredNames = new Set(registrations.map((item) => item.vm_name))
    const persisted: RegRow[] = registrations.map((item) => ({
      key: `reg-${item.id}`,
      id: item.id,
      vm_name: item.vm_name,
      template: item.template || '-',
      vcpu: item.vcpu,
      ram: item.ram,
      disk_size: item.disk_size,
      status: item.status || 'pending',
    }))
    const quotaOnly: RegRow[] = quotas
      .filter((item) => !registeredNames.has(item.vm_name))
      .filter((item) => (row.vms || []).includes(item.vm_name))
      .map((item) => ({
        key: `quota-${item.vm_name}`,
        id: null,
        vm_name: item.vm_name,
        template: '已开通 VM',
        vcpu: '-',
        ram: '-',
        disk_size: '-',
        status: 'active',
        quota_only: true,
      }))
    return [...persisted, ...quotaOnly]
  }, [registrations, quotas, row.vms])

  /** 删除待注册项（草稿直接移除；已保存的调接口） */
  const handleRemoveRegistration = async (regRow: RegRow) => {
    const ok = await confirmModal({
      title: '删除注册项',
      content: `确定删除待注册 VM ${regRow.vm_name}？`,
      okText: '确定删除',
      danger: true,
    })
    if (!ok) return
    if (!regRow.id) return
    setRemovingVm(regRow.vm_name)
    try {
      await deleteLightweightVmRegistration(row.username, regRow.id)
      Toast.success('注册项已删除')
      setRegistrations((prev) => prev.filter((item) => item.id !== regRow.id))
      onChanged()
    } catch {
      // 请求层已提示
    } finally {
      setRemovingVm('')
    }
  }

  /** 处理已开通 VM 的移除或删除。 */
  const handleDeleteActive = async () => {
    if (!deleteTarget) return
    const regRow = deleteTarget
    setRemovingVm(regRow.vm_name)
    try {
      const res =
        deleteMode === 'delete'
          ? await deleteLightweightRegisteredVm(row.username, regRow.vm_name)
          : await removeLightweightRegisteredVm(row.username, regRow.vm_name)
      Toast.success(res.message || (deleteMode === 'delete' ? '删除任务已提交' : '轻量云 VM 已移除'))
      setRegistrations((prev) => prev.filter((item) => item.vm_name !== regRow.vm_name))
      setQuotas((prev) => prev.filter((item) => item.vm_name !== regRow.vm_name))
      setDeleteTarget(null)
      onChanged()
    } catch {
      // 请求层已提示
    } finally {
      setRemovingVm('')
    }
  }


  /** 分配已有 VM（附带单 VM 配额） */
  const handleSubmitExisting = async () => {
    if (!existingVms.length) return
    setSubmitting(true)
    try {
      const res = await assignVms(row.username, { vms: existingVms })
      Toast.success(res.message || '已有 VM 分配成功')
      onChanged()
      requestClose()
    } catch {
      // 请求层已提示
    } finally {
      setSubmitting(false)
    }
  }


  const columns: ColumnProps<RegRow>[] = [
    { title: '名称', dataIndex: 'vm_name', width: 140 },
    { title: '模板', dataIndex: 'template', width: 150, ellipsis: true },
    {
      title: '规格',
      dataIndex: 'vcpu',
      width: 130,
      render: (_t, r) => {
        // 已开通 VM 无注册记录，从 VM 列表回显真实规格
        if (r.quota_only) {
          const vm = allVms.find((item) => item.name === r.vm_name)
          return vm ? vmConfigText(vm) : '-'
        }
        return `${r.vcpu}C / ${r.ram}GB / ${r.disk_size}GB`
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (_t, r) => (
        <Tag size="small" color={registrationStatusTagColor(r.status)}>
          {registrationStatusLabel(r.status)}
        </Tag>
      ),
    },
    {
      title: '操作',
      dataIndex: 'actions',
      width: 90,
      render: (_t, r) => {
        const removing = removingVm === r.vm_name
        return (
          <div className="usr-act-cell">
            {r.status === 'active' && (
              <Tooltip content="删除" position="top">
                <span
                  className="usr-act-ic danger"
                  onClick={() => {
                    setDeleteMode('remove')
                    setDeleteTarget(r)
                  }}
                >
                  {removing ? <IconRefresh spin /> : <IconDelete />}
                </span>
              </Tooltip>
            )}
            {r.status !== 'active' && r.status !== 'provisioning' && (
              <Tooltip content="删除" position="top">
                <span
                  className="usr-act-ic danger"
                  onClick={() => void handleRemoveRegistration(r)}
                >
                  {removing ? <IconRefresh spin /> : <IconDelete />}
                </span>
              </Tooltip>
            )}
          </div>
        )
      },
    },
  ]

  const footer = (
    <>
      <Button onClick={requestClose}>关闭</Button>
      <Button
        type="primary"
        loading={submitting}
        disabled={!existingVms.length}
        onClick={() => void handleSubmitExisting()}
      >
        授权已有 VM
      </Button>
    </>
  )

  return (
    <>
      <Modal
        title="授权 VM"
        visible={modalVisible}
        afterClose={afterModalClose}
        onCancel={requestClose}
        footer={footer}
        width={920}
        closeOnEsc
        bodyStyle={{ maxHeight: '68vh', overflowY: 'auto' }}
      >
        <Banner
          type="info"
          closeIcon={null}
          description={
            <span>
              用户：<strong>{row.username}</strong>，可将已有 VM 授权给该用户；未开通的授权记录仍会随邀请流程开通。
            </span>
          }
          style={{ marginBottom: 16 }}
        />

        <div className="qvm-form-item">
          <div className="qvm-form-label">选择 VM</div>
          <Select
            multiple
            filter
            value={existingVms}
            onChange={(v) => setExistingVms(v as string[])}
            onFocus={() => void ensureVmList()}
            loading={loadingVms}
            placeholder="选择要分配给该用户的已有 VM"
            style={{ width: '100%' }}
            maxTagCount={6}
            optionList={allVms.map((vm) => ({
              label: isVmAssigned(vm.name) ? `${vm.name}（已被占用）` : vm.name,
              value: vm.name,
              disabled: isVmAssigned(vm.name),
            }))}
          />
        </div>

        <Table<RegRow>
          rowKey="key"
          columns={columns}
          dataSource={rows}
          pagination={false}
          size="small"
          empty="暂无注册 VM"
        />
      </Modal>

      <Modal
        title="删除轻量云 VM"
        visible={!!deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onOk={() => void handleDeleteActive()}
        okText={deleteMode === 'delete' ? '确认删除' : '确认移除'}
        cancelText="取消"
        okButtonProps={{
          type: 'danger',
          loading: !!deleteTarget && removingVm === deleteTarget.vm_name,
        }}
        width={520}
        closeOnEsc
      >
        <RadioGroup
          value={deleteMode}
          onChange={(event) => setDeleteMode(event.target.value as 'remove' | 'delete')}
        >
          <Radio value="remove">仅移除分配</Radio>
          <Radio value="delete">同时删除虚拟机</Radio>
        </RadioGroup>
        <Banner
          type={deleteMode === 'delete' ? 'danger' : 'warning'}
          closeIcon={null}
          style={{ marginTop: 16 }}
          description={
            deleteMode === 'delete'
              ? `将删除虚拟机 ${deleteTarget?.vm_name || ''} 及其磁盘文件。删除成功后会同时清理注册记录、单 VM 配额和访问授权，此操作不可恢复。`
              : `将仅移除虚拟机 ${deleteTarget?.vm_name || ''} 的注册记录、单 VM 配额和访问授权，虚拟机本体及磁盘会保留。`
          }
        />
      </Modal>


    </>
  )
}
