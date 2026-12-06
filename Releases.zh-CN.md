# Release Notes

## v2.1.9

发布日期：2026-12-05

#### 修复

- 修复初始化存储池失败：`创建系统用户 admin 失败: exit status 9: useradd: group admin exists`。
  现在会优先复用同名主组（`-g <同名组>`），同名组不存在时用 `-U` 显式创建用户组；并在组被并发创建时自动重试一次。
- 同类问题同步修复：虚拟机克隆时 VM 内创建系统用户的脚本，同样按「同名组存在则复用、否则创建」处理。

## v2.1.8

发布日期：2026-12-05

#### 修复

- `--update` 流程此前不安装依赖，缺少 `sqlite3` 时无法同步数据库中的公网访问/端口设置，且仍打印「已开启」。现在更新前会自动安装 `sqlite3`，并区分「已同步」与「仅写入 .env」两种结果，后者给出明确的手动处理指引。

## v2.1.7

发布日期：2026-12-05

#### 新增

- 安装器交互式设置**监听地址**（`--host`）、**面板端口**（`--port`）与**公网访问开关**；非交互安装可用 `--host` / `--port` / `--no-public-access` 指定。
- 新增 `KVM_LISTEN_HOST` 配置：默认 `0.0.0.0`（全部网卡），也可绑定指定 IPv4 / IPv6 地址。
- 全新安装默认**开启公网访问**（`KVM_PUBLIC_ACCESS_ENABLED=true`），不再出现 `{"code":403,"message":"公网访问已关闭"}`；可用 `--no-public-access` 关闭。
- 安装器安装 `sqlite3` 命令行，用于同步面板系统设置（管理脚本依赖）。

#### 修复

- 已安装实例通过 `--update --port/--host` 修改监听参数时，同步更新数据库中的 `service_port`，避免被数据库设置覆盖而静默不生效。
- 端口占用检测按监听地址精确判断，并忽略即将重启的自身服务，避免误报。

## v2.1.6

Release date: 2026-12-05

#### Added

- Installer now supports `--port <N>`: set the panel port at install or update time; an occupied port fails with a clear error instead of looping.
- Non-interactive (piped/unattended) fresh installs auto-increment past an occupied default port 8080 (8081, 8082…) and report the final port.

#### Fixed

- `choose_port` looped forever printing "port in use" when non-interactive input was exhausted. The non-interactive path now decides once and never hangs.

## v2.1.5

Release date: 2026-12-05

#### Fixed

- `install.sh` left `.env` uncorrected after migration: `rewrite_env_paths` ran in `do_install` only after the interactive overwrite prompt, so any abort between the move and that step (e.g. `die` in non-interactive mode) left an unbootable state where the directory had moved but `KVM_DB_PATH` still pointed at the old layout. It is now rewritten inside the migration function.
- Migration did not remove `ly-console.db-wal` / `ly-console.db-shm`: after the database rename these companions no longer matched the new filename and could confuse SQLite. They are now deleted during migration.

## v2.1.4

Release date: 2026-12-04

#### Fixed

- `install.sh` did not rewrite `KVM_MAINTENANCE_SERVICE_UNITS` during migration: the key still listed the legacy service, so maintenance mode would target the now-absent `ly-console.service`. It is now rewritten along with the other paths.

## v2.1.3

Release date: 2026-12-04

#### Fixed

- `install.sh` detected the two-database conflict after `mv`: aborting left the old directory already moved, producing a half-migrated state, and a re-run silently skipped the conflict because the legacy directory was gone. Detection now precedes `mv` so an abort leaves the layout untouched.

## v2.1.2

Release date: 2026-12-04

#### Fixed

- `qvmc-manage.sh` database probe missed the new layout filename: under `/opt/ly-cloud` it only looked for `ly-console.db`. It now probes both `ly-cloud.db` and `ly-console.db`, and derives the default from the project directory.

## v2.1.1

Release date: 2026-12-04

#### Changed

- Installation layout unified under `ly-cloud`: install dir `/opt/ly-cloud`, service `ly-cloud.service`, database `ly-cloud.db`.
- `qvmc-manage.sh` now probes `/opt/ly-cloud` first and still falls back to `/opt/ly-console`, so existing deployments stay reachable after upgrade.
- `install.sh` gains automatic legacy-layout migration: on detecting `/opt/ly-console` it stops the old service, moves the directory, renames the database, and rewrites `KVM_DB_PATH` / `KVM_LOG_DIR` / `KVM_SERVICE_UNIT_NAME` in `.env`.
- Migration aborts for human confirmation when both directories coexist or two database files are present, preventing two backend instances on one host.

#### Fixed

- `install.sh` `cleanup_legacy_service` defaulted to destructive: in non-interactive mode an empty `read` fell through to the removal branch and deleted the legacy service unit. It now skips in non-interactive mode and defaults to `N` when interactive.
- `migrate_legacy_install` now aborts with a clear error when non-interactive and the legacy service is running, instead of hanging or stopping it unexpectedly.
- `install.sh` used `CONFIG_DIR` / `STATE_DIR` pointing at `/etc/ly-cloud` and `/var/lib/ly-cloud`, while the backend actually reads and writes `/etc/ly-console` and `/var/lib/ly-console`; the created directories were never used. Now aligned with the real backend paths.

## v2.0.1

Release date: 2026-12-04

#### Fixed

- Added the missing `KVM_SERVICE_UNIT_NAME`, `KVM_VPC_ACL_TABLE`, and `KVM_LOG_DIR` runtime configuration keys to `.env.example`.
- Aligned `KVM_SITE_TITLE` to `ly-cloud`.

## v2.0.0

Release date: 2026-12-04

**Architecture reset release**: the project has evolved from a single-host KVM console into the **ly-cloud** cloud platform.

#### Changes

- Renamed to **ly-cloud**; the repository tree was reset and only documentation was kept.
- Backend now builds with **statically linked CGO**, no longer depending on the host `glibc` version.
- Added the `netgo,osusergo` build tags so network and user lookups no longer depend on host NSS libraries.
- Distribution moved to **prebuilt GitHub Releases packages plus a one-click installer**, so no compilation is required on the server.
- The installer now handles host dependencies (KVM, libvirt, OVS, dnsmasq, nftables, and more).
- Added a GitHub Actions workflow that builds `amd64` / `arm64` and publishes a Release on tag push.

#### Documentation

- Rewrote `README.md` around project overview, quick start, core features, tech stack, and system requirements.

## v1.1.1

Release date: 2026-09-30

#### Added

- Added VM creation time to the **System Info** section of the VM detail page.
- Creation time is shown in the basic configuration area using existing VM detail API fields.

#### Fixed

- After a successful cross-node migration, the VM definition on the source node is now moved to the recycle bin instead of remaining as a source-node copy.
- Source VM disks stay in place and can be restored from the recycle bin.
- A failure to move the source copy to the recycle bin is recorded as a migration warning instead of incorrectly marking the completed migration as failed.
- Fixed migration failures caused by a missing CD-ROM ISO file on the source node while the target node did not have it.

#### Documentation

- Updated the sponsorship note in `README.md` to thank ForZTN for sponsoring test machines.
