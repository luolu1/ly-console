<div align="center">

<img width="1280" height="625" alt="ly-cloud 管理界面预览" src="README-preview.jpg" />

# ☁️ ly-cloud

**开箱即用的 KVM 私有云管理平台**

基于 KVM / QEMU / libvirt 深度集成，覆盖虚拟机全生命周期、VPC 网络编排、存储管理与安全治理的一体化控制台。

<br/>

[快速部署](#-快速部署) · [核心功能](#-核心功能) · [技术栈](#-技术栈) · [系统要求](#-系统要求) · [文档](#-文档索引)

</div>

---

## 📖 项目简介

**ly-cloud** 是一套面向生产环境的 KVM 私有云管理平台。它把散落在命令行里的 `virsh`、`qemu-img`、`ovs-vsctl`、`nft` 操作整合成一个可视化的 Web 控制台，让运维人员和终端用户都能通过浏览器完成虚拟机的完整生命周期管理。

平台采用 **Go 后端 + React 前端** 的架构，后端以 **CGO 静态链接**方式构建，单个二进制文件即可运行，不依赖宿主机 `glibc` 版本，也不需要在目标机器上安装 Go 环境或编译工具链。

### 设计取向

| 取向 | 说明 |
| --- | --- |
| **以 libvirt 为唯一事实来源** | 虚拟机状态、磁盘、网卡信息优先通过 libvirt RPC 与 `virsh` 实时获取，数据库只承载平台自身的业务数据，避免与宿主机实际状态脱节。 |
| **架构重置为云平台形态** | v2.0.0 起项目由单机 KVM 控制台演进为 **ly-cloud** 云平台，新增 VPC 交换机、安全组、ACL、配额与多租户模型。 |
| **静态二进制交付** | 后端静态链接交付，一键安装脚本从 Releases 下载预编译包，把宿主依赖限制在 KVM / libvirt / OVS 等运行时组件。 |
| **高风险操作显式确认** | 网络、存储、磁盘等会改动宿主真实状态的操作需要明确确认，不做静默变更。 |

> **重要提示**：后端启动会连接本机 libvirt，并创建或恢复网桥、VPC、端口转发、公网 IP 等运行状态。**不要在同一台 KVM 宿主机上启动第二个后端实例**来做试验，即使端口、数据库和目录都不同。测试请使用独立的 KVM 宿主机。

---

## 🚀 快速部署

### 支持的操作系统

| 发行版 | 版本 | 状态 |
| --- | --- | --- |
| Ubuntu | 22.04 / 24.04 LTS | ✅ 完全支持 |
| Debian | 12 (Bookworm) 及以上 | ✅ 完全支持 |
| Rocky / AlmaLinux | 9 及以上 | ✅ 支持 |
| OpenCloudOS / Anolis OS | 8 及以上 | ✅ 支持 |

### 一键安装

```bash
curl -fsSL https://raw.githubusercontent.com/luolu1/ly-console/main/install.sh | sudo bash
```

脚本会自动完成以下工作：

1. **识别系统**：自动判断 `apt` / `dnf` / `yum` 包管理器与 CPU 架构（`x86_64` / `aarch64`）。
2. **安装宿主依赖**：KVM、libvirt、QEMU、Open vSwitch、dnsmasq、libguestfs、nftables 等，缺少的包会自动安装。
3. **下载预编译包**：从本仓库 Releases 拉取对应架构的静态二进制包，无需在服务器上编译。
4. **生成配置**：自动生成随机管理员密码与 JWT / 加密密钥，写入权限为 `600` 的 `.env`；安装时交互设置**监听地址**（默认 `0.0.0.0`，即全部网卡）、**面板端口**（默认 `8080`，被占用时自动避让）和**是否开启公网访问**（默认开启）。
5. **注册并启动服务**：创建 `ly-cloud.service` 并设置为开机自启。
6. **健康检查**：轮询版本接口，确认服务真正可用后输出访问地址与管理员密码。

安装完成后终端会打印：

```
════════════════════════════════════════════════
ly-cloud 安装完成
════════════════════════════════════════════════
  监听地址:  0.0.0.0:8080
  访问地址:  http://<你的服务器IP>:8080
  公网访问:  已开启
  安装目录:  /opt/ly-cloud
  配置文件:  /opt/ly-cloud/.env
  数据库:    /opt/ly-cloud/data/ly-cloud.db

  初始管理员账号
    用户名:  admin
    密码:    <随机生成的强密码>
  首次登录后请立即修改密码
```

### 指定版本或手动安装

```bash
# 安装指定版本
curl -fsSL https://raw.githubusercontent.com/luolu1/ly-console/main/install.sh | sudo bash -s -- --version v2.0.0

# 已下载脚本时
sudo bash install.sh --install      # 安装
sudo bash install.sh --update       # 更新到最新版本
sudo bash install.sh --uninstall    # 卸载（保留数据）

# 非交互指定监听地址 / 端口 / 关闭公网访问（安装或更新时生效）
sudo bash install.sh --install --host 0.0.0.0 --port 9090
sudo bash install.sh --update  --port 9090 --no-public-access
```

也可以直接从 Releases 手动部署：

```bash
VERSION=v2.0.0
ARCH=amd64   # 或 arm64
curl -fLO https://github.com/luolu1/ly-console/releases/download/${VERSION}/ly-cloud-linux-${ARCH}.tar.gz
tar -xzf ly-cloud-linux-${ARCH}.tar.gz
sudo mkdir -p /opt/ly-cloud
sudo cp ly-cloud-linux-${ARCH}/ly-cloud /opt/ly-cloud/
sudo cp -r ly-cloud-linux-${ARCH}/web-dist /opt/ly-cloud/
```

### 安装后常用命令

```bash
systemctl status ly-cloud          # 查看服务状态
journalctl -u ly-cloud -f          # 实时日志
ly-cloud-manage                    # 交互式管理菜单
```

---

## ✨ 核心功能

### 虚拟机管理

| 功能 | 说明 |
| --- | --- |
| 创建虚拟机 | 支持 ISO 安装、磁盘导入、模板克隆、OVF / OVA 导入四种创建方式 |
| 生命周期 | 开机、关机、重启、强制断电、暂停、恢复、删除与回收站 |
| 配置调整 | 在线 / 离线调整 CPU、内存、磁盘、网卡、引导方式与机型 |
| 磁盘管理 | 添加、扩容、挂载、卸载磁盘，支持 qcow2 / raw / LVM 存储 |
| 快照 | 创建、恢复、删除快照，支持外部快照与增量链 |
| 重装系统 | 基于 qcow2 镜像快速重装，保留虚拟机配置与网络设置 |
| 控制台 | 内置 noVNC 与 SPICE 远程控制台 |
| 客机代理 | 集成 QEMU Guest Agent，读取客机 IP、文件系统与在线状态 |
| 硬件直通 | PCI / GPU 直通设备扫描与分配，支持 VFIO 绑定脚本 |

### 网络编排

| 功能 | 说明 |
| --- | --- |
| VPC 与交换机 | 创建 VPC 交换机，规划网段、VLAN 范围与 DHCP 地址池 |
| 安全组 | 定义入站 / 出站规则，按虚拟机绑定 |
| VPC ACL | 基于 nftables 的交换机级访问控制，规则预演后统一应用 |
| 端口安全 | 基于 OVS 的广播 / 邻居发现 / 总速率限速，防止广播风暴 |
| 网桥管理 | 创建与维护宿主机桥接网桥，绑定物理网卡 |
| 端口转发 | TCP / UDP 端口映射，支持全 IP 监听与多协议合并 |
| 公网 IP | 公网 IP 分配、绑定与解绑，自动维护 NAT 规则 |
| 端口镜像 | 将虚拟机流量镜像到指定网卡，用于抓包分析 |
| 带宽限制 | 按虚拟机或交换机设置入向 / 出向带宽与突发值 |
| 网络诊断 | 连通性测试、ARP 表、路由表、DHCP 租约查看 |

### 存储管理

| 功能 | 说明 |
| --- | --- |
| 存储池 | 注册与启用宿主已有设备，支持目录池与 LVM 池 |
| 磁盘分区 | 查看设备树、分区、格式化与挂载，危险操作需确认 |
| 镜像管理 | ISO 与磁盘镜像的上传、断点续传、下载、删除 |
| 远程下载 | 管理员提交远程镜像下载任务，后台异步执行 |
| 我的存储 | 弹性云用户管理个人 ISO、磁盘、共享文件与挂载 |
| 存储回收 | 磁盘空间回收、TRIM 调度与空间占用统计 |

### 多租户与权限

| 功能 | 说明 |
| --- | --- |
| 三种账户类型 | 管理员、弹性云用户、轻量云用户，菜单与权限各不相同 |
| 配额管理 | 按用户限制 CPU、内存、磁盘、虚拟机数量 |
| 配置模板 | 保存可复用的硬件与配额预设，创建时一键套用 |
| 邀请注册 | 支持邀请码注册与注册审核 |
| API 密钥 | 为账户签发 API Key，用于程序化调用 |
| 审计与日志 | 操作日志、请求日志、调度事件与任务中心 |

### 安全能力

| 功能 | 说明 |
| --- | --- |
| 认证 | JWT 双令牌（access / refresh）、会话指纹绑定 |
| 密码策略 | 强度校验、定期强制改密、泄露密码库比对 |
| 二次验证 | 邮件验证码与 TOTP 双因素认证 |
| 高风险确认 | 删除、重装、网络变更等操作需二次验证 |
| 登录防护 | 登录失败限流与账户锁定 |
| 公网访问控制 | 可开关的公网访问，配合 SSH 拒绝策略 |

### 运维与可观测

| 功能 | 说明 |
| --- | --- |
| 工作台 | 宿主机与个人资源概览、虚拟机状态、资源趋势 |
| 宿主机监控 | CPU、内存、磁盘、网络、负载实时采集与历史曲线 |
| 任务中心 | 异步任务进度与结果查询 |
| 调度事件 | 定时任务（快照、TRIM、密码检查、动态内存）执行记录 |
| 维护模式 | 一键进入维护状态，按序关闭虚拟机与服务 |
| 系统自检 | 内置兼容性检查脚本，安装前可验证宿主环境 |

---

## 🧱 技术栈

### 后端

| 组件 | 技术选型 | 说明 |
| --- | --- | --- |
| 语言 | **Go 1.26** | 模块名 `ly_console` |
| Web 框架 | 标准库 `net/http` + 自研路由 | 轻量、无重框架依赖 |
| 数据库 | **SQLite**（`mattn/go-sqlite3`） | 单文件存储，便于备份迁移 |
| ORM | **GORM** | 模型映射与自动迁移 |
| 虚拟化 | **libvirt**（RPC + `virsh`） | 虚拟机生命周期管理 |
| 虚拟机 | **QEMU / KVM** | 底层虚拟化引擎 |
| 虚拟网络 | **Open vSwitch** | VPC 交换机、端口安全、镜像 |
| 防火墙 | **nftables** / **iptables** | ACL、NAT、端口转发 |
| DHCP / DNS | **dnsmasq** | VPC 地址分配 |
| 镜像处理 | **libguestfs** / `qemu-img` | 镜像检查、转换、注入 |
| 认证 | **JWT**（HS256） | 双令牌机制 |

### 前端

| 组件 | 技术选型 |
| --- | --- |
| 框架 | **React 18** + **TypeScript** |
| 构建 | **Vite** |
| 路由 | **React Router** |
| 状态管理 | **Zustand** |
| UI 组件 | **Semi Design** |
| 图表 | **ECharts** |
| 终端 | **xterm.js** |
| 远程控制台 | **noVNC** / **SPICE** |

### 交付与部署

| 项目 | 方案 |
| --- | --- |
| 二进制构建 | `CGO_ENABLED=1` + `-linkmode external -extldflags "-static"` |
| 网络解析 | `netgo,osusergo` 构建标签，避免依赖宿主 NSS |
| 目标架构 | `linux/amd64`、`linux/arm64` |
| 发行方式 | GitHub Releases 预编译包 + 一键安装脚本 |
| 自动化 | GitHub Actions（打 tag 自动构建并发布） |
| 服务管理 | systemd |

---

## 💻 系统要求

### 硬件要求

| 项目 | 最低配置 | 推荐配置 |
| --- | --- | --- |
| CPU | 2 核，支持 VT-x / AMD-V | 8 核及以上 |
| 内存 | 4 GB | 16 GB 及以上 |
| 磁盘 | 20 GB 可用空间 | SSD，按虚拟机数量规划 |
| 网络 | 单网卡 | 双网卡（管理口 + 业务口） |

> CPU 必须支持硬件虚拟化（Intel VT-x 或 AMD-V）并在 BIOS 中开启。在虚拟机中部署时，需要在宿主机开启嵌套虚拟化。

### 软件要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Ubuntu 22.04+ / Debian 12+ / Rocky 9+ / OpenCloudOS 8+ |
| 架构 | x86_64（amd64）或 aarch64（arm64） |
| 权限 | 安装与服务运行需要 root |
| 内核 | 支持 KVM、OVS、nftables 的发行版内核 |
| 运行时依赖 | 由安装脚本自动安装，无需手动处理 |

### 宿主依赖清单

安装脚本会检测并安装以下组件（缺失时自动补齐）：

```
qemu-utils  qemu-system-x86  libvirt-daemon-system  libvirt-clients
openvswitch-switch  dnsmasq-base  virtinst  libguestfs-tools
genisoimage  ntfs-3g  cloud-image-utils  lvm2  quota  e2fsprogs
nftables  iptables  iproute2  sshpass  conntrack  parted  dmidecode
ovmf（x86）/ qemu-efi-aarch64（arm64）
```

> **后端本身不依赖上述任何 C 库运行时**：二进制为静态链接，`glibc` 版本不再构成限制。这些包是虚拟机运行与网络编排所需的宿主侧组件。

### 端口与网络

| 端口 | 用途 |
| --- | --- |
| 8080（可配置） | Web 控制台与 API |
| 5900+ | VNC 控制台（按虚拟机分配） |
| 随机高位端口 | 端口转发映射 |

### 目录布局

```text
/opt/ly-cloud/
├── ly-cloud            # 后端可执行文件（静态链接）
├── web-dist/           # 前端静态资源
├── .env                # 配置文件（权限 600）
├── data/
│   └── ly-cloud.db     # SQLite 数据库
├── log/                # 运行日志
├── qvmc-manage.sh      # 管理脚本
└── scripts/            # 辅助脚本

/etc/ly-cloud/          # OVS、VPC、网桥配置
/var/lib/ly-cloud/      # 运行状态数据
```

---

## 📚 文档索引

| 文档 | 内容 |
| --- | --- |
| [DEPENDENCIES.md](DEPENDENCIES.md) | 依赖清单与安装说明 |
| [Releases.md](Releases.md) | 版本发布记录 |
| [docs/](docs/) | 各功能模块的实现文档与操作说明 |
| [AGENTS.md](AGENTS.md) | 项目开发约定 |

---

## 🔧 从源码构建

```bash
# 依赖：Go 1.26+、Node.js 20+
git clone https://github.com/luolu1/ly-console.git
cd ly-console

# 构建两种架构的发行包
./build.sh --arch all -v 2.0.0

# 产物
# release/ly-cloud-linux-amd64.tar.gz
# release/ly-cloud-linux-arm64.tar.gz
```

交叉编译需要对应架构的交叉编译器：

```bash
# arm64
sudo apt-get install -y gcc-aarch64-linux-gnu libc6-dev-arm64-cross
```

---

## 📄 许可证

本项目基于 [luolu1/luycloud](https://github.com/luolu1/luycloud) 开源源码衍生，遵循仓库中的 [LICENSE](LICENSE) 与 [NOTICE](NOTICE) 条款。
