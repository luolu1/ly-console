/**
 * 贴边侧边栏
 * - 按角色渲染导航分组（管理员 / 普通用户）
 * - 支持手动折叠（仅图标模式，折叠状态持久化）
 * - 小屏时转为抽屉模式
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link, matchPath, useLocation } from 'react-router'
import { Tooltip } from '@douyinfe/semi-ui'
import { IconChevronLeft } from '@douyinfe/semi-icons'
import { ADMIN_NAV, USER_NAV, type NavItem } from '@/config/nav'
import { useUserStore } from '@/stores/user'
import { useAppStore } from '@/stores/app'
import { useTaskStore } from '@/stores/task'
import { getVmList, getSelfVMs } from '@/api/vm'
import { CLOUD_TYPES, ROLES, LOGO_URL } from '@/config/constants'

interface SidebarProps {
  readonly mobileOpen: boolean
  readonly onCloseMobile: () => void
}

export default function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const location = useLocation()
  const role = useUserStore((s) => s.role)
  const cloudType = useUserStore((s) => s.cloudType)
  const siteTitle = useAppStore((s) => s.siteTitle)
  const collapsed = useAppStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const tasks = useTaskStore((s) => s.tasks)
  // 活动任务数（选择器不返回新引用，避免无限渲染）
  const taskActiveCount = tasks.filter((t) => t.status === 'pending' || t.status === 'running').length

  const isAdmin = role === ROLES.admin
  const [vmBadge, setVmBadge] = useState<{ readonly isAdmin: boolean; readonly count: number } | null>(null)
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 820px)').matches)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 820px)')
    const handleChange = () => setIsMobile(media.matches)
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  // 轻量云用户不展示 VPC 菜单（轻量云走宿主机网桥直通）与我的存储菜单
  const navGroups = useMemo(() => {
    const base = isAdmin ? ADMIN_NAV : USER_NAV
    if (!isAdmin && cloudType === CLOUD_TYPES.lightweight) {
      return base.filter((g) => g.group !== '网络' && g.group !== '存储')
    }
    return base
  }, [isAdmin, cloudType])

  // 加载虚拟机列表（用于徽标）
  useEffect(() => {
    let mounted = true
    const load = async () => {
      try {
        const res = isAdmin ? await getVmList() : await getSelfVMs()
        if (mounted) setVmBadge({ isAdmin, count: (res.data || []).length })
      } catch (error) {
        if (!(error instanceof Error)) throw error
        if (mounted) setVmBadge(null)
      }
    }
    void load()
    return () => {
      mounted = false
    }
  }, [isAdmin])

  const activeItem = navGroups
    .flatMap((group) => group.items)
    .flatMap((item) => [item.path, ...(item.activePaths || [])].map((path) => ({ item, path })))
    .filter(({ path }) => matchPath({ path, end: false }, location.pathname))
    .sort((left, right) => right.path.length - left.path.length)[0]?.item

  const badgeValue = (item: NavItem): number | null => {
    if (item.badge === 'vm') return vmBadge?.isAdmin === isAdmin ? vmBadge.count : null
    if (item.badge === 'task') return taskActiveCount
    return null
  }

  return (
    <aside
      className={`qvm-sidebar ${mobileOpen ? 'mobile-open' : ''}`}
      aria-label="ly-console 侧边栏"
      inert={isMobile && !mobileOpen}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && mobileOpen) {
          event.preventDefault()
          onCloseMobile()
        }
      }}
    >
      {/* 折叠/展开开关（悬浮于侧边栏右缘，小屏抽屉模式隐藏） */}
      <Tooltip content={collapsed ? '展开侧边栏' : '折叠侧边栏'} position="right">
        <button
          type="button"
          className="qvm-side-fold"
          aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}
          aria-expanded={!collapsed}
          aria-controls="ly-console-navigation"
          onClick={toggleSidebar}
        >
          <IconChevronLeft size="small" />
        </button>
      </Tooltip>

      <div className="qvm-logo-zone">
        <img className="qvm-logo-img" src={LOGO_URL} alt="ly-console" />
        <div className="qvm-logo-txt">
          <div className="qvm-logo-name">{siteTitle}</div>
          <div className="qvm-logo-sub">KVM 虚拟化管理平台</div>
        </div>
      </div>

      <nav className="qvm-nav" id="ly-console-navigation" aria-label="主导航">
        {navGroups.map((group) => (
          <div key={group.group}>
            <div className="qvm-nav-group">{group.group}</div>
            {group.items.map((item) => {
              const active = item.key === activeItem?.key
              const badge = badgeValue(item)
              const navStyle: CSSProperties & { '--nav-ic': string | undefined } = {
                '--nav-ic': item.color,
                textDecoration: 'none',
              }
              const navNode = (
                <Link
                  to={item.path}
                  aria-label={item.title}
                  aria-current={active ? 'page' : undefined}
                  className={`qvm-nav-item ${active ? 'on' : ''}`}
                  style={navStyle}
                  onClick={onCloseMobile}
                >
                  {item.icon}
                  <span className="qvm-nav-txt">{item.title}</span>
                  {badge !== null && badge > 0 && (
                    <span className={`qvm-nav-bdg ${item.badge === 'task' ? 'purple' : ''}`}>
                      {badge}
                    </span>
                  )}
                </Link>
              )
              return (
                <div key={item.key}>
                  {/* 折叠状态下仅剩图标，用 Tooltip 提示菜单名 */}
                  {collapsed && !mobileOpen ? (
                    <Tooltip content={item.title} position="right">
                      {navNode}
                    </Tooltip>
                  ) : (
                    navNode
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </nav>
    </aside>
  )
}
