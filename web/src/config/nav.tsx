/** 侧边栏导航配置（按角色区分）
 * - lightweight：工作台、虚拟机、任务中心、支持
 * - elastic：+ VPC + 存储
 * - admin：全部模块 + 系统管理
 */
import type { ReactNode } from 'react'
import {
  IconGridRectangle,
  IconDesktop,
  IconLayers,
  IconBranch,
  IconCreditCard,
  IconServer,
  IconServerStroked,
  IconFolder,
  IconUserGroup,
  IconClockStroked,
  IconCheckList,
  IconSetting,
  IconSafeStroked,
  IconCodeStroked,
  IconInfoCircle,
  IconDeleteStroked,
} from '@douyinfe/semi-icons'

export interface NavItem {
  readonly key: string
  readonly title: string
  readonly icon: ReactNode
  /** 目标路由（后续模块路由） */
  readonly path: string
  readonly activePaths?: readonly string[]
  /** 徽标类型：vm=虚拟机数量 task=活动任务数 */
  readonly badge?: 'vm' | 'task'
  /** 悬停时图标彩色（CSS 颜色值） */
  readonly color?: string
}

export interface NavGroup {
  readonly group: string
  readonly items: readonly NavItem[]
}

/** 导航图标彩色映射（悬停时点亮，两套导航共用同一键位保证一致） */
export const NAV_COLORS = {
  dashboard: 'var(--qvm-acc-ink)',
  vm: 'var(--qvm-acc3-ink)',
  'vm-recycle': 'var(--qvm-warn-ink)',
  template: 'var(--qvm-acc2-ink)',
  network: 'var(--qvm-acc3-ink)',
  vpc: 'var(--qvm-acc3-ink)',
  'storage-pool': 'var(--qvm-warn-ink)',
  'my-storage': 'var(--qvm-warn-ink)',
  user: 'var(--qvm-acc-ink)',
  nodes: 'var(--qvm-warn-ink)',
  scheduler: 'var(--qvm-acc3-ink)',
  task: 'var(--qvm-acc2-ink)',
  settings: 'var(--qvm-acc2-ink)',
  security: 'var(--qvm-acc-ink)',
  'api-docs': 'var(--qvm-acc2-ink)',
  about: 'var(--qvm-text-1)',
} as const

/** 管理员导航 */
export const ADMIN_NAV: readonly NavGroup[] = [
  {
    group: '概览',
    items: [{ key: 'dashboard', title: '工作台', icon: <IconGridRectangle />, path: '/dashboard', color: NAV_COLORS.dashboard }],
  },
  {
    group: '计算',
    items: [
      { key: 'vm', title: '虚拟机', icon: <IconDesktop />, path: '/vm', badge: 'vm', color: NAV_COLORS.vm },
      { key: 'vm-recycle', title: '回收站', icon: <IconDeleteStroked />, path: '/vm/recycle', color: NAV_COLORS['vm-recycle'] },
      { key: 'images', title: '镜像管理', icon: <IconLayers />, path: '/images', activePaths: ['/template'], color: NAV_COLORS.template },
      { key: 'quota-template', title: '创建模板', icon: <IconCreditCard />, path: '/quota-template', color: NAV_COLORS.template },
    ],
  },
  {
    group: '网络',
    items: [
      { key: 'network-create', title: '创建网络', icon: <IconBranch />, path: '/network/create', color: NAV_COLORS.network },
      { key: 'network', title: '查看网络', icon: <IconBranch />, path: '/network', color: NAV_COLORS.network },
    ],
  },
  {
    group: '存储',
    items: [
      { key: 'storage-pool-create', title: '创建存储池', icon: <IconServer />, path: '/storage-pool/create', color: NAV_COLORS['storage-pool'] },
      { key: 'storage-pool', title: '查看存储池', icon: <IconServer />, path: '/storage-pool', color: NAV_COLORS['storage-pool'] },
    ],
  },
  {
    group: '系统',
    items: [
      { key: 'user', title: '用户管理', icon: <IconUserGroup />, path: '/user', color: NAV_COLORS.user },
      { key: 'nodes', title: '节点管理', icon: <IconServerStroked />, path: '/nodes', color: NAV_COLORS.nodes },
      { key: 'scheduler', title: '调度事件', icon: <IconClockStroked />, path: '/scheduler', color: NAV_COLORS.scheduler },
      { key: 'task', title: '任务中心', icon: <IconCheckList />, path: '/task', badge: 'task', color: NAV_COLORS.task },
      { key: 'settings', title: '系统设置', icon: <IconSetting />, path: '/settings', color: NAV_COLORS.settings },
      { key: 'security', title: '安全中心', icon: <IconSafeStroked />, path: '/security', color: NAV_COLORS.security },
    ],
  },
  {
    group: '支持',
    items: [
      { key: 'api-docs', title: 'API文档', icon: <IconCodeStroked />, path: '/api-docs', color: NAV_COLORS['api-docs'] },
      { key: 'about', title: '关于项目', icon: <IconInfoCircle />, path: '/about', color: NAV_COLORS.about },
    ],
  },
]

/** 普通用户导航（弹性云：工作台、虚拟机、VPC、存储、任务中心；轻量云在基础上精简网络/存储） */
export const USER_NAV: readonly NavGroup[] = [
  {
    group: '概览',
    items: [{ key: 'dashboard', title: '工作台', icon: <IconGridRectangle />, path: '/dashboard', color: NAV_COLORS.dashboard }],
  },
  {
    group: '计算',
    items: [
      { key: 'vm', title: '我的虚拟机', icon: <IconDesktop />, path: '/vm', badge: 'vm', color: NAV_COLORS.vm },
    ],
  },
  {
    group: '网络',
    items: [
      { key: 'vpc', title: 'VPC 网络', icon: <IconBranch />, path: '/network', color: NAV_COLORS.vpc },
    ],
  },
  {
    group: '存储',
    items: [
      { key: 'my-storage', title: '我的存储', icon: <IconFolder />, path: '/my-storage', color: NAV_COLORS['my-storage'] },
    ],
  },
  {
    group: '系统',
    items: [
      { key: 'task', title: '任务中心', icon: <IconCheckList />, path: '/task', badge: 'task', color: NAV_COLORS.task },
      { key: 'security', title: '安全中心', icon: <IconSafeStroked />, path: '/security', color: NAV_COLORS.security },
    ],
  },
  {
    group: '支持',
    items: [
      { key: 'api-docs', title: 'API文档', icon: <IconCodeStroked />, path: '/api-docs', color: NAV_COLORS['api-docs'] },
      { key: 'about', title: '关于项目', icon: <IconInfoCircle />, path: '/about', color: NAV_COLORS.about },
    ],
  },
]
