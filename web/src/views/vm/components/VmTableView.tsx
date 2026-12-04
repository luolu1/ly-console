/**
 * 虚拟机表格视图（Semi Table）
 * - 名称 / 配置 / IP 三列点击表头排序（受控）
 * - 状态与操作列纯图标展示，悬停 Tooltip
 * - 小屏隐藏次要列（模板 / IP / 运行时长 / 勾选列）
 */
import { useMemo } from 'react'
import { Empty, Table, Tooltip } from '@douyinfe/semi-ui'
import { IllustrationNoContent, IllustrationNoContentDark } from '@douyinfe/semi-illustrations'
import type { ColumnProps } from '@douyinfe/semi-ui/lib/es/table'
import { IconDesktop, IconLock, IconWrench } from '@douyinfe/semi-icons'
import type { VmListItem, VmPowerAction } from '@/api/vm'
import VmResourceBars from './VmResourceBars'
import VmIpCell from './VmIpCell'
import VmActionsCell, { type VmMenuCommand } from './VmActionsCell'
import { shouldOpenVmDetail } from '../utils'

export type VmSortField = 'name' | 'resource' | 'ip'
export type VmSortOrder = 'ascend' | 'descend'

interface VmTableViewProps {
  vms: VmListItem[]
  loading: boolean
  selectedKeys: string[]
  onSelectionChange: (keys: string[]) => void
  sortField: VmSortField
  sortOrder: VmSortOrder
  onSortChange: (field: VmSortField, order: VmSortOrder) => void
  operatingMap: Record<string, VmPowerAction | undefined>
  shutdownPendingMap: Record<string, boolean | undefined>
  isAdmin: boolean
  isLightweight: boolean
  onPower: (vm: VmListItem, action: VmPowerAction) => void
  onMenu: (cmd: VmMenuCommand, vm: VmListItem) => void
  onConsole: (vm: VmListItem) => void
  /** 点击虚拟机列表项跳转详情页 */
  onOpenDetail: (vm: VmListItem) => void
  /** 小屏模式：隐藏次要列与勾选列 */
  compact: boolean
}

/** 列排序字段映射（dataIndex ↔ 排序状态字段） */
const SORT_FIELD_BY_INDEX: Record<string, VmSortField> = {
  name: 'name',
  cpu_percent: 'resource',
  ip: 'ip',
}

export default function VmTableView({
  vms,
  loading,
  selectedKeys,
  onSelectionChange,
  sortField,
  sortOrder,
  onSortChange,
  operatingMap,
  shutdownPendingMap,
  isAdmin,
  isLightweight,
  onPower,
  onMenu,
  onConsole,
  onOpenDetail,
  compact,
}: VmTableViewProps) {
  const columns = useMemo<ColumnProps<VmListItem>[]>(() => {
    const sortState = (field: VmSortField) => (sortField === field ? sortOrder : false)
    return [
      {
        title: '名称',
        dataIndex: 'name',
        sorter: true,
        sortOrder: sortState('name'),
        width: 200,
        render: (_text, vm) => (
          <div className="qvm-vm-cell">
            <div className={`qvm-vm-ic ${vm.status === 'running' ? '' : 'off'}`}>
              <IconDesktop size="small" />
            </div>
            <Tooltip
              position="top"
              content={
                <div className="qvm-vm-name-tip">
                  <span className="qvm-vm-name-tip-name">{vm.name}</span>
                  {vm.remark && <span className="qvm-vm-name-tip-remark">{vm.remark}</span>}
                </div>
              }
            >
              <span className="qvm-vm-name-text">{vm.name}</span>
            </Tooltip>
            {vm.locked && (
              <Tooltip content="已锁定" position="top">
                <IconLock size="small" className="qvm-vm-badge lock" />
              </Tooltip>
            )}
            {vm.in_rescue && (
              <Tooltip content="救援系统中" position="top">
                <IconWrench size="small" className="qvm-vm-badge rescue" />
              </Tooltip>
            )}
            {vm.group && <span className="qvm-vm-group-tag">{vm.group}</span>}
          </div>
        ),
      },
      {
        title: '所属用户',
        dataIndex: 'owner',
        width: 110,
        render: (_text, vm) => (
          <span style={{ fontSize: 12 }}>{vm.owner || 'admin'}</span>
        ),
      },
      {
        title: '操作系统版本',
        dataIndex: 'os_version',
        width: 140,
        render: (_text, vm) => (
          <span style={{ fontSize: 12 }}>{vm.os_version || vm.os_type || '-'}</span>
        ),
      },
      {
        title: '配置 (资源使用)',
        dataIndex: 'cpu_percent',
        sorter: true,
        sortOrder: sortState('resource'),
        width: 230,
        render: (_text, vm) => <VmResourceBars vm={vm} />,
      },
      {
        title: 'IP 地址',
        dataIndex: 'ip',
        sorter: true,
        sortOrder: sortState('ip'),
        width: 140,
        className: 'col-hide-sm',
        onHeaderCell: () => ({ className: 'col-hide-sm' }),
        render: (_text, vm) => <VmIpCell vm={vm} />,
      },
      {
        title: '到期时间',
        dataIndex: 'expire_at',
        width: 150,
        className: 'col-hide-sm',
        onHeaderCell: () => ({ className: 'col-hide-sm' }),
        render: (_text, vm) => {
          if (!vm.expire_at) {
            return <span style={{ fontSize: 12, color: 'var(--semi-color-text-2)' }}>永久</span>
          }
          return (
            <span style={{ fontSize: 12 }}>
              {new Date(vm.expire_at).toLocaleString('zh-CN', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )
        },
      },
      {
        title: '操作',
        dataIndex: 'actions',
        width: 120,
        render: (_text, vm) => (
          <VmActionsCell
            vm={vm}
            isAdmin={isAdmin}
            isLightweight={isLightweight}
            pendingPowerAction={operatingMap[vm.name]}
            shutdownAcknowledged={!!shutdownPendingMap[vm.name]}
            onPower={onPower}
            onMenu={onMenu}
            onConsole={onConsole}
          />
        ),
      },
    ]
  }, [
    sortField,
    sortOrder,
    operatingMap,
    isAdmin,
    isLightweight,
    onPower,
    onMenu,
    onConsole,
  ])

  return (
    <div className="qvm-vm-table-wrap">
      <Table<VmListItem>
        rowKey="name"
        className="qvm-vm-table"
        columns={columns}
        dataSource={vms}
        loading={loading}
        pagination={false}
        size="middle"
        onRow={(vm) => ({
          className: 'qvm-vm-table-row-clickable',
          onClick: (event) => {
            if (vm && shouldOpenVmDetail(event.target)) onOpenDetail(vm)
          },
        })}
        rowSelection={
          compact
            ? undefined
            : {
                selectedRowKeys: selectedKeys,
                onChange: (keys) => onSelectionChange((keys || []) as string[]),
              }
        }
        onChange={({ sorter }) => {
          const field = SORT_FIELD_BY_INDEX[(sorter?.dataIndex as string) || '']
          if (field) {
            // Semi 排序循环含第三态 false（取消排序），本页始终保留排序，映射回升序
            const order = sorter?.sortOrder === 'descend' ? 'descend' : 'ascend'
            onSortChange(field, order)
          }
        }}
        empty={
          <Empty
            image={<IllustrationNoContent />}
            darkModeImage={<IllustrationNoContentDark />}
            title="暂无虚拟机"
            description={isLightweight ? '请联系管理员为您开通云主机' : '点击右上角「新建虚拟机」开始创建'}
          />
        }
      />
    </div>
  )
}
