/**
 * 全局常量配置
 * 所有硬编码的常量集中在此管理，避免散落在业务代码中
 */

/** API 基础路径（开发环境通过 Vite 代理到后端） */
export const API_BASE_URL: string = import.meta.env.VITE_APP_BASE_API || '/api'

/** 站点 Logo 图片地址（品牌标识，登录页/侧边栏统一引用；打包在 public/ 下随前端一起分发） */
export const LOGO_URL = '/logo.jpg'

/** ly-console 独立存储键位，不复用上游登录态 */
export const STORAGE_KEYS = {
  token: 'ly_console_token',
  username: 'ly_console_username',
  role: 'ly_console_role',
  cloudType: 'ly_console_cloud_type',
  security: 'ly_console_security',
  theme: 'ly_console_theme_mode',
  siteTitle: 'ly_console_site_title',
  sidebarCollapsed: 'ly_console_sidebar_collapsed',
  sponsorFirstVisit: 'ly_console_sponsor_first_visit',
  sponsorLastClosed: 'ly_console_sponsor_last_closed',
} as const

/** 外部链接（开源仓库 / 赞助相关） */
export const EXTERNAL_LINKS = {
  /** GitHub 开源仓库 */
  github: 'https://github.com/luolu1/luycloud',
  /** 爱发电赞助页 */
  sponsorPay: 'https://www.ifdian.net/item/ff67c598693811f1836452540025c377?utm_source=copylink&utm_medium=link',
  /** 赞助者权益说明文档 */
  sponsorBenefits: 'https://github.com/luolu1/luycloud',
} as const

/** 云类型 */
export const CLOUD_TYPES = {
  elastic: 'elastic',
  lightweight: 'lightweight',
} as const
export type CloudType = (typeof CLOUD_TYPES)[keyof typeof CLOUD_TYPES]

/** 用户角色 */
export const ROLES = {
  admin: 'admin',
  user: 'user',
} as const

/** 登录返回的阶段标识（多阶段登录流程） */
export const LOGIN_STAGES = {
  success: 'success',
  loginVerify: 'login_verify',
} as const
export type LoginStage = (typeof LOGIN_STAGES)[keyof typeof LOGIN_STAGES]

/** 主题模式 */
export const THEME_MODES = {
  light: 'light',
  dark: 'dark',
  system: 'system',
} as const
export type ThemeMode = (typeof THEME_MODES)[keyof typeof THEME_MODES]
