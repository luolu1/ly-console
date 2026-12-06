# 发布记录

## v2.1.9

Release date: 2026-12-05

#### Fixed

- Storage pool initialization failed with `创建系统用户 admin 失败: exit status 9: useradd: group admin exists`. The backend now reuses an existing same-name group (`-g <name>`) when present, otherwise creates the user group explicitly (`-U`), and retries once if the group appears concurrently.
- The same class of bug was fixed in the VM-clone path that creates guest users.

## v2.1.8

Release date: 2026-12-05

#### Fixed

- `--update` never installed dependencies, so a missing `sqlite3` CLI silently skipped syncing `public_access_enabled` / `service_port` to the database while still reporting success. Updates now install `sqlite3` when missing and clearly distinguish a synced result from an `.env`-only write, with remediation guidance.

## v2.1.7

Release date: 2026-12-05

#### Added

- Interactive installer prompts for **listen address** (`--host`), **panel port** (`--port`) and the **public access** switch; unattended installs accept `--host` / `--port` / `--no-public-access`.
- New `KVM_LISTEN_HOST`: defaults to `0.0.0.0` (all interfaces); can bind a specific IPv4/IPv6 address.
- Fresh installs now enable **public access** by default (`KVM_PUBLIC_ACCESS_ENABLED=true`), so `{"code":403,"message":"公网访问已关闭"}` no longer appears; disable with `--no-public-access`.
- The installer now installs the `sqlite3` CLI used to sync panel settings (required by the management script).

#### Fixed

- `--update --port/--host` on an existing instance now also updates `service_port` in the database, so the change is not silently overridden by persisted settings.
- Port-conflict detection is bind-address aware and ignores the instance's own service that is about to restart.

## v2.1.6

发布日期：2026-12-05

#### 新增

- 安装器支持 `--port <端口>`：安装或更新时指定面板端口，被占用时报错退出而不是死循环。
- 非交互（管道/无人值守）全新安装且默认端口 8080 被占用时，自动递增避让（8081、8082…）并在结果中明示最终端口。

#### 修复

- `choose_port` 在非交互输入耗尽时会以默认端口无限循环打印「已被占用」。现非交互路径一次判定，不再挂起。

## v2.1.5

发布日期：2026-12-05

#### 修复

- `install.sh` 迁移后 `.env` 未即时修正：`rewrite_env_paths` 原本在 `do_install` 的交互确认之后调用，迁移完成到该步骤之间任何中止（如非交互模式下 `die`）都会留下「目录已迁移、`KVM_DB_PATH` 仍指旧路径」的不可启动状态。现改为迁移函数内就地改写。
- 迁移时未清理 `ly-console.db-wal` / `ly-console.db-shm`：数据库重命名后这两个伴随文件与新文件名失配，可能被 SQLite 误判。现随迁移删除。

## v2.1.4

发布日期：2026-12-04

#### 修复

- `install.sh` 迁移时未改写 `KVM_MAINTENANCE_SERVICE_UNITS`：该键含旧服务名，迁移后维护模式会操作已不存在的 `ly-console.service`。现随其他路径一并改写。

## v2.1.3

发布日期：2026-12-04

#### 修复

- `install.sh` 双数据库冲突检测原在 `mv` 之后执行：中止时旧目录已被移走，留下半迁移状态，且重跑因旧目录缺失而静默跳过该冲突。现检测前置于 `mv`，中止时目录保持原样。

## v2.1.2

发布日期：2026-12-04

#### 修复

- `qvmc-manage.sh` 数据库探测漏配新布局文件名：`/opt/ly-cloud` 下只查 `ly-console.db`。现同时探测 `ly-cloud.db` 与 `ly-console.db`，并按项目目录推导默认值。

## v2.1.1

发布日期：2026-12-04

#### 变更

- 安装布局统一为 `ly-cloud`：安装目录 `/opt/ly-cloud`、服务 `ly-cloud.service`、数据库 `ly-cloud.db`。
- `qvmc-manage.sh` 探测路径改为 `/opt/ly-cloud` 优先，并保留 `/opt/ly-console` 回退，已有部署不会因升级失联。
- `install.sh` 新增旧布局自动迁移：检测到 `/opt/ly-console` 时先停旧服务、迁移目录、重命名数据库，并改写 `.env` 中的 `KVM_DB_PATH` / `KVM_LOG_DIR` / `KVM_SERVICE_UNIT_NAME`。
- 迁移遇到新旧目录并存、或双数据库文件时中止并要求人工确认，避免同宿主出现两个后端实例。

#### 修复

- `install.sh` 的 `cleanup_legacy_service` 默认值为破坏性：非交互场景下 `read` 返回空即落入删除分支，会移除旧服务单元。现改为非交互跳过、交互默认 `N`。
- `migrate_legacy_install` 在非交互且旧服务运行中时改为明确报错中止，避免脚本挂起或误停服务。
- `install.sh` 的 `CONFIG_DIR` / `STATE_DIR` 原先指向 `/etc/ly-cloud`、`/var/lib/ly-cloud`，而后端实际读写 `/etc/ly-console`、`/var/lib/ly-console`，导致安装器创建的目录从未被使用。现已对齐为后端真实路径。

## v2.0.1

发布日期：2026-12-04

#### 修复

- 补齐 `.env.example` 缺失的 `KVM_SERVICE_UNIT_NAME`、`KVM_VPC_ACL_TABLE`、`KVM_LOG_DIR` 三个运行时配置键。
- `KVM_SITE_TITLE` 对齐为 `ly-cloud`。

## v2.0.0

发布日期：2026-12-04

**架构重置版本**：项目由单机 KVM 控制台演进为 **ly-cloud** 云平台形态。

#### 变更

- 项目更名为 **ly-cloud**，仓库原有文件全部重置，仅保留文档。
- 后端改为 **CGO 静态链接**构建，不再依赖宿主机 `glibc` 版本。
- 引入 `netgo,osusergo` 构建标签，网络与用户解析不再依赖宿主 NSS 库。
- 发行方式改为 **GitHub Releases 预编译包 + 一键安装脚本**，无需在服务器上编译。
- 一键安装脚本自动处理宿主依赖（KVM、libvirt、OVS、dnsmasq、nftables 等）。
- 新增 GitHub Actions 工作流，打 tag 自动构建 `amd64` / `arm64` 并发布 Release。

#### 文档

- 重写 `README.md`，按项目简介、快速部署、核心功能、技术栈、系统要求组织。

## v1.1.1

发布日期：2026-09-30

#### 新增

- 在虚拟机详情页的**系统信息**中增加虚拟机创建时间。
- 创建时间显示在基本配置区域，使用现有虚拟机详情接口字段。

#### 修复

- 跨节点迁移成功后，源节点上的虚拟机定义现在会自动移入回收站，不再作为源节点副本继续保留。
- 源虚拟机磁盘保持原位置，可通过回收站恢复。
- 源副本移入回收站失败时会记录为迁移警告，不会错误地将已经完成的迁移标记为失败。
- 修复源节点存在但目标节点不存在 CD-ROM ISO 文件时导致迁移失败的问题。

#### 文档

- 更新 `README.md` 赞助说明，改为感谢 ForZTN 赞助测试机器。
