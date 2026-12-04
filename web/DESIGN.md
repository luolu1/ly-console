# ly-console Design Contract

## 1. Atmosphere & Identity

ly-console is an independent Chinese KVM administration console adapted from
the copied Apache-licensed luycloud frontend. Preserve its existing Semi Design
components and backend workflows. Keep upstream attribution and licence files.
The application title defaults to ly-console; custom backend site titles remain
supported, while the upstream default title is treated as the copied default.

## 2. Color

The existing source of truth is `src/assets/styles/aurora.css`. New shell code
uses these semantic tokens rather than adding a palette.

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| Background | `--qvm-bg` | `#eef2f8` | `#060b16` |
| Primary text | `--qvm-text-0` | `#101b2e` | `#c9d2e0` |
| Body text | `--qvm-text-1` | `#49566f` | `#aab4c6` |
| Muted text | `--qvm-text-2` | `#8893a9` | `#6f7a90` |
| Accent ink | `--qvm-acc-ink` | `#1d4ed8` | `#60a5fa` |
| Secondary ink | `--qvm-acc2-ink` | `#4f46e5` | `#818cf8` |
| Information ink | `--qvm-acc3-ink` | `#0369a1` | `#38bdf8` |
| Warning ink | `--qvm-warn-ink` | `#b45309` | `#fbbf24` |
| Error ink | `--qvm-danger-ink` | `#dc2626` | `#f87171` |

Surfaces, hairlines, hover and selected backgrounds use the existing
`--qvm-sidebar-bg`, `--qvm-card-bg`, `--qvm-stroke`, `--qvm-hover-bg`, and
`--qvm-active-bg`. Semi focus uses `--semi-color-focus-border`.

## 3. Typography

Keep the installed system/CJK font fallback and existing type scale. Shell
brand and page titles are 16px; navigation is 13px; group labels are 10.5px;
secondary logo copy is 10px. These are inherited `layout.css` decisions, not
new font dependencies. New shell code does not introduce font sizes.

## 4. Spacing & Layout

Preserve `layout.css`: `--qvm-sidebar-w` is 248px expanded and 74px collapsed;
`--qvm-topbar-h` is 54px. The sidebar owns vertical navigation scrolling.
At 820px and below it becomes an off-canvas drawer; preference initialization
at 1180px and below retains the existing collapsed default. Navigation padding
is 9px/11px, group padding is 14px/10px/7px, and logo padding is 14px/18px/12px.
No geometry, breakpoints or spacing are redesigned in this shell adaptation.

## 5. Components & Screen Brief

Primary action: open the selected administration module. Information priorities:
1. current route, 2. grouped module destinations, 3. real VM/task counts.
Left out on purpose: synthetic statistics, coming-soon routes, extra admin
entries for public IP/firewall/my storage, new sponsor overlays, and dev tools.

Required administrator navigation, in order:

| Group | Label | Route |
| --- | --- | --- |
| 概览 | 工作台 | `/dashboard` |
| 计算 | 虚拟机 | `/vm` |
| 计算 | 回收站 | `/vm/recycle` |
| 计算 | 镜像管理 | `/images` |
| 计算 | 创建模板 | `/quota-template` |
| 网络 | 创建网络 | `/network/create` |
| 网络 | 查看网络 | `/network` |
| 存储 | 创建存储池 | `/storage-pool/create` |
| 存储 | 查看存储池 | `/storage-pool` |
| 系统 | 用户管理 | `/user` |
| 系统 | 节点管理 | `/nodes` |
| 系统 | 调度事件 | `/scheduler` |
| 系统 | 任务中心 | `/task` |
| 系统 | 系统设置 | `/settings` |
| 系统 | 安全中心 | `/security` |
| 支持 | API文档 | `/api-docs` |
| 支持 | 关于项目 | `/about` |

Sidebar: existing grouped shell composition, Semi icons and Tooltip, native
React Router links for keyboard access, open-in-new-tab and route semantics.
Selection uses the longest matching destination so create/recycle routes do
not select their list parents. `/template` remains reachable and selects images.
VM/task badges use API/SSE state only; failed VM reads leave the count unknown.
The fold button has an accessible label and expanded state. Mobile closed
navigation is inert and Escape closes the drawer. Ordinary-user navigation and
lightweight-cloud filtering keep their existing permissions.

Other shared primitives remain Semi Button, Modal, Input, Dropdown and Tooltip,
as used by TopBar, PreviewModal and HighRiskChallengeModal. Auth, security,
task cancellation and resource actions are not shell responsibilities.

## 6. Motion & Interaction

Preserve inherited hover/selected styling and fold/drawer transitions. Links
retain native keyboard focus; no animation or new motion dependency is added.

## 7. Depth & Surface

Preserve inherited mixed tonal surfaces and shadows. Existing radii are 11px
for navigation, 16px for panels and 20px for the mobile drawer. This work does
not redesign the inherited glass/background treatment or global stylesheet.

## 8. Accessibility Constraints & Verification Limits

Target WCAG 2.2 AA. Native links must be Tab/Enter accessible and expose one
`aria-current="page"` for a matched destination; the closed mobile sidebar
must not receive keyboard focus. No new acceptance of inherited accessibility
debt is implied. Global muted-text contrast, reduced-motion support, click-only
TopBar controls and existing colored active-edge CSS need separate assessment
outside the owned shell files. Browser and backend QA results must be reported
honestly; type/build success alone is not WCAG certification.

## Development Isolation & Environment Example

Development and preview bind to `127.0.0.1:5174` with strict port selection.
Vite's cache stays in the copied web directory at `.vite`, not in the temporary
upstream `node_modules` symlink.
Both proxy `/api` including WebSockets to `API_PROXY_TARGET`, without rewriting.
The default is `http://127.0.0.1:8080`; no copied backend is started.
Place these example values in a local `.env.local` when needed:

```dotenv
API_PROXY_TARGET=http://127.0.0.1:8080
VITE_APP_BASE_API=/api
```

`API_PROXY_TARGET` is config-only, not a browser-exposed VITE variable.
Central auth/theme/site/sidebar storage keys start with `ly_console_` and never
read or migrate upstream tokens. Page-specific copied keys in unowned modules
remain a scope follow-up (TaskBar, VM preferences, login agreement and intros).
No dependencies, instrumentation or test harness are installed for this work.
