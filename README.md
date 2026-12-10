# ly-console

基于 [luolu1/luycloud](https://github.com/luolu1/luycloud) 开源源码的 KVM 控制台衍生项目。项目保留 Go 后端的虚拟机、网络、存储和账户安全逻辑，按常用操作重新组织前端入口，并补充镜像管理流程。

这不是从二进制完整还原的项目，也不是净室实现。REA 调研用于确认原程序的构建信息和部分前端资源；实现主要依据已有源码。分析范围、证据 ID 和未验证事项见 [分析记录](docs/reverse-engineering.md)。

> **独立源码和数据库，不等于独立宿主机。** 后端启动会连接本机 libvirt，并创建或恢复网桥、VPC、端口转发、公网 IP 等运行状态。不要在原 KVM 宿主机上启动第二个后端来试验，即使端口、数据库和目录都不同。完整部署应使用单独的测试 KVM 宿主机。本次没有启动新后端，也没有执行生产资源变更。

## 功能入口

下表描述已实现的页面和 API 接线，不代表每项操作都已经实机验证。已执行的构建、隔离浏览器和传输检查见 [验证记录](docs/qa/validation.md)。

| 菜单或入口 | 路径 | 用途与边界 |
| --- | --- | --- |
| 工作台 | `/dashboard` | 查看宿主机或个人资源、虚拟机状态和配额；内容随账户角色变化。 |
| 虚拟机 | `/vm` | 查看、创建和管理虚拟机；保留 ISO 安装、磁盘导入、OS / VM 模板克隆及 OVF / OVA 导入模式。 |
| 虚拟机详情 | `/vm/detail/:id` | 编辑配置、管理网卡和磁盘、查看监控、快照及 VNC；操作受归属、角色和云类型限制。 |
| 镜像管理 | `/images` | 查看 ISO 和磁盘镜像，上传、续传、下载或删除文件；管理员可提交远程下载任务。 |
| 创建模板 | `/quota-template` | 管理配置 / 资源模板，保存可复用的硬件、配额和表单设置；不是上传操作系统镜像。此接口仅管理员可用。 |
| OS / VM 模板 | `/template` | 从镜像管理页进入，保留原模板制作、导入及克隆链路。 |
| 创建网络 | `/network/create` | 管理员创建宿主机桥接网桥，或把已有空闲公网 IP 分配给虚拟机；两项操作独立提交，不是一个事务。 |
| 查看网络 | `/network` | 查看网桥、交换机、安全组和 ACL；保留网络诊断、端口安全、端口镜像等操作。 |
| 公网 IP / 防火墙 | `/public-ip`、`/firewall` | 从网络页的操作入口进入；公网 IP 绑定、规则应用等会改变真实网络。 |
| 创建存储池 | `/storage-pool/create` | 管理员注册/启用已有设备，或显式打开 LVM 创建向导；只有确认并提交后才执行创建。系统盘和只读设备受保护。 |
| 查看存储池 | `/storage-pool` | 查看设备树和虚拟机磁盘占用，进入原有分区、格式化挂载、LVM 创建及删除操作。后几项可能清除数据。 |
| 我的存储 | `/my-storage` | 弹性云用户管理个人 ISO、磁盘、共享文件和挂载；与宿主机存储池不是同一概念。 |
| 任务中心 / 调度事件 | `/task`、`/scheduler` | 查看异步任务及后台事件。请求已接受或任务已排队，不等于操作已完成。 |
| 系统设置 / 安全中心 | `/settings`、`/security` | 保留系统配置、账户安全、强制改密、邮件验证和 TOTP 等流程。 |
| 其他保留页面 | `/vm/recycle`、`/user`、`/nodes`、`/api-docs`、`/about` | 回收站、用户与节点管理、API 文档及上游出处；不因主菜单重排而删除原功能。 |

管理员、弹性云用户和轻量云用户的菜单不同。轻量云用户不展示 VPC 网络和我的存储分组。隐藏菜单不是权限控制，最终权限由后端认证、归属检查和高风险验证决定。

### 配置模板与镜像分开选

1. 在“创建模板”保存 CPU、内存、配额等配置预设。
2. 在虚拟机创建向导中选择配置模板，再独立选择安装 ISO 或已有磁盘来源。
3. 需要克隆已有系统时，使用原来的“从模板快速克隆”模式，并选择 OS / VM 模板。

配置模板不等于系统盘，也不证明镜像可以启动。安装介质、引导方式、驱动和镜像来源仍需由操作者核对。配置模板是管理员接口：管理员 ISO/磁盘创建要求模板加镜像，普通用户保留其原有受权限约束的创建流程，不访问管理员模板中的敏感设置。

## 一键安装（交互式）

在目标 KVM 宿主机上以 root 运行：

```bash
curl -fsSL https://raw.githubusercontent.com/luolu1/ly-console/main/install.sh | sudo bash
```

脚本会进入交互式安装向导：

```text
╔══════════════════════════════════════════════════╗
║        ly-cloud 安装向导                         ║
╚══════════════════════════════════════════════════╝
  1. 安装
  2. 更新
  3. 卸载

监听地址 [0.0.0.0 = 全部网卡]:
面板端口 [8080]:
允许公网访问（非局域网可直接打开面板）? [Y/n]:
```

交互设置：

- **监听地址**：默认 `0.0.0.0`（全部网卡），可填指定 IPv4/IPv6 地址；填 `127.0.0.1` 仅本机访问。
- **面板端口**：默认 `8080`，被占用时会提示重输；非交互安装时自动避让到下一个空闲端口。
- **公网访问**：默认开启（`Y`），允许非局域网地址打开面板；选 `n` 则仅局域网可访问，可后续在面板或 `ly-cloud-manage` 中开启。

安装脚本自动完成：

1. **识别系统**：判断 `apt` / `dnf` / `yum` 包管理器与 CPU 架构（`x86_64` / `aarch64`）。
2. **安装宿主依赖**：KVM、libvirt、QEMU、Open vSwitch、dnsmasq、libguestfs、nftables、sqlite3 等。
3. **下载预编译包**：从本仓库 Releases 拉取对应架构的静态二进制包，无需在服务器上编译。
4. **生成配置**：生成随机管理员密码与 JWT / 加密密钥，写入权限 `600` 的 `.env`。
5. **创建目录**：安装目录、配置目录、OVS 目录及 `/var/lib/libvirt/images/templates` 模板目录。
6. **注册并启动服务**：创建 `ly-cloud.service` 并设为开机自启。
7. **健康检查**：轮询版本接口，确认服务可用后输出访问地址与管理员密码。

安装完成后终端打印：

```text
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

### 非交互参数

```bash
# 指定版本
curl -fsSL https://raw.githubusercontent.com/luolu1/ly-console/main/install.sh | sudo bash -s -- --version v2.0.0

# 指定监听地址 / 端口 / 关闭公网访问（安装或更新时生效）
curl -fsSL https://raw.githubusercontent.com/luolu1/ly-console/main/install.sh | sudo bash -s -- --install --host 0.0.0.0 --port 9090
curl -fsSL https://raw.githubusercontent.com/luolu1/ly-console/main/install.sh | sudo bash -s -- --update --port 9090 --no-public-access

# 已下载脚本时
sudo bash install.sh --install      # 安装
sudo bash install.sh --update       # 更新到最新版本
sudo bash install.sh --uninstall    # 卸载（保留数据）
sudo bash install.sh --help         # 查看全部参数
```

### 管理命令

安装后可用 `ly-cloud-manage`（或 `sudo bash /opt/ly-cloud/qvmc-manage.sh`）进行：

- 重置默认管理员密码（清除 TOTP/邮箱绑定）
- 修改管理员密码（保留 TOTP/邮箱绑定）
- 修改服务端口（自动更新 UFW 规则）
- 开启 / 关闭公网访问（开启时检查管理员 2FA）

## 目录与交付边界

```text
server/                    Go 后端，模块名为 ly_console
web/                       React / TypeScript 前端
build.sh                   构建前端和本项目后端，不启动服务
run-backend.sh             带显式宿主机变更确认的启动脚本
.env.example               不含可用密码或密钥的配置样例
build/ly-console           本项目构建的后端产物
build/web-dist/            与后端放在同一构建目录的前端产物
docs/reverse-engineering.md 分析方法、证据索引和局限
```

源码衍生时没有复制原服务的 `.env`、数据库、账户数据、密钥或后端二进制。`build/`、运行数据、依赖目录和调研证据不属于应提交的源码。

交付工作区可能临时把 `web/node_modules` 链接到已有依赖，用于本地构建。这不是独立部署方案，也不应把该链接当作可分发依赖。

## 构建环境

| 环境 | 要求 |
| --- | --- |
| Go | 满足 `server/go.mod` 的 `go 1.26.0` 要求。 |
| Node.js | 当前锁定的 React Router 要求 `>=22.22.0`；不要只按 Vite 的较低最低版本选择 Node。 |
| npm | 使用能读取当前 `package-lock.json` 的版本，安装采用 `npm ci`。 |
| C 编译环境 | 后端使用 `go-sqlite3`，构建需要 CGO、C 编译器及 libc 开发文件。 |
| 后端运行宿主 | 单独的 Linux 测试 KVM 宿主机，具备 QEMU/KVM、可访问的 libvirt、Open vSwitch 和对应操作所需工具及权限。 |

前端构建不需要启动 KVM 服务。后端运行不是跨平台无特权演示模式；存储配额、分区、LVM、网络及来宾系统操作各有宿主依赖。已有依赖文档保留了上游脚本和历史版本描述，本项目构建入口以本 README 和当前脚本为准。

### 安装独立前端依赖

以下命令用于你自己的部署副本，示例路径为 `/opt/ly-console`。如果 `node_modules` 是符号链接，先只删除该链接，再安装到本项目目录：

```bash
cd /opt/ly-console
if [ -L web/node_modules ]; then
    unlink web/node_modules
fi
npm --prefix web ci
```

`unlink` 不带尾部 `/`，也不删除链接目标。**不要沿链接清理 `/opt/luycloud` 的依赖，更不要在尚有该链接时运行 `npm ci`。** `npm ci` 会清理已有依赖，且在锁文件与包声明不一致时失败，不应通过随意升级依赖掩盖问题。

### 只构建，不启动

```bash
cd /opt/ly-console
CGO_ENABLED=1 bash ./build.sh
```

脚本执行前端类型检查与打包，构建 `build/ly-console`，再把前端产物放到 `build/web-dist/`。它不安装宿主机依赖，不部署 systemd，也不启动后端。

本项目构建标识为 `ly-console-dev`，构建脚本同时注入 `main.Version` 和公开接口使用的 `ly_console/handler.Version`。隔离 HTTP 驱动已核对接口注入，但不代表新后端已部署运行。

## 前端开发与现有服务

```bash
cd /opt/ly-console
API_PROXY_TARGET=http://127.0.0.1:8080 npm --prefix web run dev
```

浏览器访问 `http://127.0.0.1:5174`。Vite 开发和预览服务都绑定回环地址，端口固定为 `5174`；端口被占用时退出，不自动换端口。远程开发可用 SSH 端口转发，不必把开发服务器直接暴露到公网。

`API_PROXY_TARGET` 默认是 `http://127.0.0.1:8080`，`/api` 的 HTTP 和 WebSocket 请求都代理到该地址。变量可通过启动环境或 `web/` 下的 Vite 环境文件设置；根目录 `.env` 是后端配置，不会自动作为 Vite 配置读取。正式构建由后端同源提供页面时，开发代理不参与请求。

当前环境的 `8080` 由 `ly-console.service` 提供。版本请求返回：

```json
{"code":200,"data":{"build_time":"","site_title":"luycloud","version":"ly-console-dev"}}
```

前端使用自己的 `ly_console_*` 浏览器存储键，不复制上游登录态；登录仍需要目标后端的合法账户，本文不提供或猜测现有服务的密码。

**开发代理不是只读沙箱。** 登录后提交操作仍会改变目标服务的真实资源，部分读取接口也包含状态补全逻辑。不要对原服务试验创建、删除、绑定、格式化、上传或下载任务。新增远程镜像下载需要本项目后端，不能用现有 `8080` 验证。

## 在单独的测试 KVM 宿主机部署

### 1. 创建自己的配置

将本项目源码和构建产物放到测试机，不复制原安装目录的配置或数据。在本项目根目录创建新的配置文件，已有文件或符号链接时下面的命令会停止：

```bash
cd /opt/ly-console
test ! -e .env && test ! -L .env && install -m 600 .env.example .env
```

编辑你自己的 `.env`，至少填写独立的 `KVM_ADMIN_PASS`、`KVM_JWT_SECRET`、`KVM_VM_CREDENTIAL_SECRET` 和 `KVM_SECURITY_SECRET`。管理员密码应唯一且至少 16 个字符；三个密钥分别生成，不互相复用。例如每生成一个密钥，单独运行一次：

```bash
openssl rand -base64 48
```

不要把真实值写入源码、调研记录或截图。启动脚本要求 `.env` 是当前调用用户拥有的普通文件，不是符号链接，权限为 `600`。它会把文件作为 shell 代码加载，所以只使用自己审阅过的配置，不加载别人提供的未知脚本内容。

新数据库中没有管理员时，源码会按 `KVM_ADMIN_USER` 和 `KVM_ADMIN_PASS` 创建管理员，并要求首次改密。已有管理员时，改环境变量不会重置其密码。随后按实际安全提示完成初始化；保留 `KVM_DEVELOPMENT_MODE=false`，不要靠关闭安全验证解决登录问题。

### 2. 核对宿主配置

| 配置范围 | 需要核对的内容 |
| --- | --- |
| 端口、数据库、站点 | 启动脚本默认 `KVM_PORT=8081`、`KVM_SITE_TITLE=ly-console`，数据库强制为本项目根目录下 `data/ly-console.db`；搬迁目录后相应调整样例中的绝对路径。 |
| 监听与访问 | 后端按 `:端口` 监听，不是只绑定回环地址。默认关闭公网访问不替代宿主防火墙；公开部署还需 TLS、可信代理和访问控制配置。 |
| 网桥与交换机 | 审阅 `KVM_DEFAULT_NETWORK`、`KVM_NETWORK_BACKEND`、`KVM_OVS_BRIDGE`、`KVM_OVS_UPLINK`、DHCP、子网和 VPC 配置。默认值仍包括 `default`、`ovs`、`br-ovs`，留空上联可能自动探测。 |
| 镜像与磁盘 | 审阅 `KVM_TEMPLATE_DIR`、`KVM_ISO_DIR`、`KVM_CLONE_DIR` 及导入导出目录，使用测试宿主自己的位置、容量和权限。 |
| 用户存储 | 当前用户存储挂载点仍是 `/var/lib/kvm-user-storage`；`KVM_USER_STORAGE_IMAGE` 可影响镜像文件选择，但不是独立挂载命名空间，已有挂载还可能优先。 |
| 持久化规则 | 审阅 `KVM_PORTFORWARD_DIR`、`KVM_VM_ACCESS_DIR`、`KVM_VPC_ACL_TABLE` 和抓包目录。不同数据库不隔离这些宿主状态。 |
| 服务维护 | 审阅 `KVM_SERVICE_UNIT_NAME`、`KVM_MAINTENANCE_SERVICE_UNITS`；默认维护列表为 `ly-console.service` 与 libvirt 服务（`libvirtd.service`、`libvirtd.socket`、`libvirtd-ro.socket`、`libvirtd-admin.socket`）。 |
| 日志与临时文件 | 可在自己的 `.env` 设置绝对的 `KVM_LOG_DIR` 和 `KVM_TMPDIR`，避免误用其他安装目录。原生后端在加载 `.env` 前选择大文件临时目录，启动脚本会先导出配置。 |

原生后端的配置加载顺序是进程环境优先，其次 `.env`，再是可持久化的数据库设置和默认值。启动脚本会先加载自己的 `.env`，其中同名变量会覆盖调用环境；`KVM_ENV_FILE` 和数据库路径由脚本限定到本项目。

端口、DB 路径、目录、容器或单独的 libvirt / 网络命名空间都不能在本实现中作为宿主隔离保证。除了业务请求，启动阶段的恢复逻辑和后台任务也会操作宿主机。默认 JWT 密钥会在正常模式下被拒绝，但不要把故意使用错误配置当作安全的试运行手段。

### 3. 明确确认后再启动

**下面的命令仅用于已核对配置的单独测试 KVM 宿主机，不能在原宿主机执行。**

```bash
cd /opt/ly-console
LY_CONSOLE_ALLOW_HOST_MUTATIONS=1 bash ./run-backend.sh
```

该确认变量只放在本次调用环境，不写进 `.env`。没有显式确认时脚本拒绝启动；确认不代表风险消失。脚本要求已有构建产物，切换到 `build/` 后执行后端，因此二进制旁的 `web-dist/` 会由后端提供。

不要绕过脚本直接启动二进制。`main.go` 没有通用的 `--help` / `--version` 退出路径，不能假设这些参数是无副作用探测。

启动后，在测试机另一个终端做只读版本检查：

```bash
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8081/api/public/version
```

核对 `data.site_title` 和实际构建版本，再用自己配置的账户访问同端口页面。若继续用 Vite 开发，把 `API_PROXY_TARGET` 改为 `http://127.0.0.1:8081`。版本检查成功不等于虚拟机、网络或存储操作已经验收。

## 镜像传输契约

### 上传

镜像管理沿用原用户存储分片协议，不另造上传接口：

| 阶段 | API 与关键字段 |
| --- | --- |
| 初始化 / 续传 | `POST /api/self/storage/upload/init`，JSON 包含 `category`、`file_name`、`total_size`、`file_hash`；返回会话、分片大小及已收分片。 |
| 传分片 | `POST /api/self/storage/upload/chunk`，multipart 字段是 `file`、`session_key`、`index`。 |
| 完成 | `POST /api/self/storage/upload/complete`，JSON 包含 `session_key`、`file_hash`；缺片时按返回清单补传。 |
| 查询 / 取消 | 原有 `status`、`pending` 和取消接口继续使用。 |

默认分片大小是 1 MiB，单分片 HTTP 请求体上限是 4 MiB，后者含 multipart 开销，不是整文件上限。原协议的 `file_hash` 使用现有抽样 MD5 方案，不能当作完整文件 SHA-256 或镜像可信证明。

上传沿用原分片引擎及其配额检查、续传和校验行为。本次没有重写或宣称加固原上传引擎；新增下载的匿名暂存、非 root 写入及不覆盖保证不应套用到原上传接口。

### 远程下载

新增契约为 `POST /api/self/storage/remote-download`，**仅管理员提交，且必须使用本项目后端**。

| JSON 字段 | 含义 |
| --- | --- |
| `url` | 直接返回文件的公开 HTTP(S) 最终 URL，不带 URL 用户名或密码，不支持重定向。 |
| `filename` | 目标文件名，不是路径；后缀必须符合所选类别。 |
| `category` | `iso` 或 `disk`。 |
| `max_bytes` | 必填的正数字节上限；界面的 GiB 输入会换算成字节，不是最终下载大小。 |
| `sha256` | 可选的 64 位十六进制完整文件校验值。 |

目标是已初始化、可写且有正数内核硬配额的个人镜像存储。后端负责地址与 DNS 校验、实际连接限制、大小、配额、同名冲突和可选校验值，不应只依赖前端检查。返回 `data.task_id` 只表示 `image_download` 任务已排队，需到任务中心确认完成后刷新文件列表。Linux/账户/wget 要求和受控传输方式见 [镜像链接下载](docs/image-download.md)。

没有对现网执行远程下载、上传、镜像删除或真实磁盘导入。新增接口已实现并完成隔离传输与 HTTP 拒绝路径检查；这些结果不是认证后的公网下载或真实配额耗尽的实机成功记录。

## 验证状态与限制

- 已核对源码中的配置、启动顺序、路由、请求类型和存储单位，已保留 REA 静态证据索引。
- 已观察原服务 `GET /api/public/version` 的响应；没有据此推断其他 API 成功或新后端已上线。
- 已执行的构建、浏览器和后端隔离检查见验证记录；依赖仍使用临时链接，独立部署的 `npm ci` 未在本次工作区执行。
- 虚拟机、网络、公网 IP、存储、上传和下载等真实变更未做实机验收；上线前应在测试宿主验证成功、失败、取消及权限拒绝路径。
- 账户安全逻辑来自上游并予以保留。这不是一次完整安全审计，也不承诺所有发行版、镜像或硬件组合都兼容。

## 许可证与出处

项目按 Apache License 2.0 保留上游许可与归属，见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。分发时保留复用文件中的原有版权及署名，按许可证要求标明修改。第三方依赖仍适用各自许可证。

`ly-console` 是独立衍生项目名，不表示上游官方发布、授权背书或全部行为等价。源码中保留的 `kvm_console`、QVMConsole 和 luycloud 名称也不应被误写成从二进制恢复出来的新代码。
