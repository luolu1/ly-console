# 分析记录与证据边界

## 结论先行

`ly-console` 是基于现有 luycloud 源码的衍生项目。调研同时查看了原后端二进制的嵌入式 Go 构建信息、四个已发布前端资源的静态关系，以及安装目录的有限清单。已有完整源码可供阅读，因此后续实现直接复用和修改源码，没有用猜测的 libvirt 命令重写管理后端。

这里的“分析”不等于完整反编译，也不等于运行行为等价验证。已保存完整证据父记录，只说明记录被保留；分析范围仍受所选文件、扫描上限和工具能力约束。

## 对象与证据索引

本地导出文件为 `docs/rea-evidence.json`，约 48 MB。该文件默认被 `.gitignore` 排除，不是部署依赖，也不保证随源码副本分发。以下 ID 用于定位已有记录，不能把其他文件或新构建产物套用到这些身份上。

### G1：原后端的 Go 构建信息

- 操作：`inspect_go_binary`，读取文件，不启动目标。
- 文件：`/opt/kvm-console/kvm-console`。该路径为分析时的原始位置；服务已改名为 `ly-console`，旧目录现为只读备份 `/opt/kvm-console.migrated-<时间戳>/`，记录中的哈希仍对应当时的那个文件。
- 完整父记录：`ev_52be8a1b6e3da2ae763fc2e0d15f590ece1a72207dab8c98b1183936620bd35c`。
- 文件 SHA-256：`dfc377964f676588d9bbbe0c8f0a55471e82c2671cb1552c39dd1b27dbef793a`。
- 记录大小：33,373,872 字节，约 33 MB；格式为 64 位 ELF，架构为 amd64。
- 嵌入信息：`go1.26.0`，主模块路径为 `kvm_console`。

这确认了所选字节中的构建声明。它不认证编译器来源，不恢复 Go 原始源码，也不证明当前工作树能构建出完全相同的二进制。依赖元数据和静态字符串同样不能代替函数逻辑或 API 运行记录。

### J1：部分前端资源的静态分析

- 操作：`analyze_javascript_application`，解析 JavaScript，不执行应用代码。
- 输入根：`/opt/luycloud/web/dist`。
- 完整父记录：`ev_e5fc8a98ec671bbc0698b98bf6b53a85634e407d6c3f535cfe41ce389d7bc5b6`。
- REA 记录的输入根 SHA-256：`ce1a98554c6de7e6da6274cf68dd69baa5a454bf5401d1e698e53b7b86181a1f`。
- 所选来源是下面四个清单内的相对路径：

```text
assets/client--8M5HD3v.js
assets/vm-Bbfn11ml.js
assets/network-LrHB6zRd.js
assets/storagePool-BvEOLPsi.js
```

还有 58 个来源未被选择分析。清单里出现一个文件，不代表它的内部逻辑已被解析；所选来源引用其他资源，也不代表那些资源被自动分析。这个图是部分静态图，不是完整应用调用图。

该记录用于观察客户端、虚拟机、网络和存储相关的静态关系及 API 候选。静态候选不证明浏览器实际请求、认证后可达、成功响应或完整路由集合。输入根摘要也不是“页面运行时与源码等价”的证明。

### D1：安装目录的有限清单

- 操作：`inspect_desktop_application`，检查路径和有限文件范围，不运行目标。
- 输入目录：`/opt/luycloud`。
- 完整父记录：`ev_fb9a72906b3a300a201149e60d758d3c7d8d6a822554570099f928fd3823122e`。
- 清单达到 20,000 项上限，覆盖为部分。

这份清单可以提供运行技术和相关路径的线索，不能证明目录中的文件已经穷尽，也不能证明未返回的文件不存在。它不是整个源码仓库的完整认证快照。本次已有 `server/` 和 `web/` 源码，普通源码阅读不需要重复运行 REA 目录扫描。

### R1：现有服务的只读 HTTP 观察

当前原服务监听 `8080`。文档复核时执行了：

```bash
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/api/public/version
```

观察到：

```json
{"code":200,"data":{"build_time":"","site_title":"luycloud","version":"dev"}}
```

这是一次实际 HTTP 响应，不是从静态字符串推断的结果。该次复核没有单独的 REA 证据 ID，不能将 G1、J1 或 D1 当作这次 HTTP 请求的运行证据。它也不能单独把正在运行的进程认证绑定到 G1 的磁盘摘要。

`8080` 对应原 `/opt/kvm-console` 服务，不是本项目构建的新后端。没有以这次请求推断登录密码、其他 API 的可用性或全部业务功能成功。

## S1：源码核对与实现依据

源码事实和制品观察分开记录。以下是本项目文档核对过的主要来源：

| 源码 | 用于确认什么 |
| --- | --- |
| [server/go.mod](../server/go.mod) | 模块名、Go 版本声明和直接依赖。与 G1 的声明一致不等于字节级构建对应。 |
| [server/config/config.go](../server/config/config.go) | `KVM_*` 配置、默认目录、密钥检查、配置加载与持久化。 |
| [server/main.go](../server/main.go) | 启动顺序、libvirt 初始化、宿主缓存同步、后台任务和网络运行态恢复。 |
| [libvirt 连接代码](../server/service/libvirt_rpc/connection.go) | 当前默认连接本机 `/var/run/libvirt/libvirt-sock`，不是由 DB 路径选择的独立宿主。 |
| [server/router/router.go](../server/router/router.go) | 真实 API 分组、认证和角色中间件、静态文件服务及 SPA 回退。 |
| [通用 API 类型](../web/src/types/api.ts)、[镜像 API](../web/src/api/image.ts)、[存储 API](../web/src/api/storage.ts) | 响应结构、账户安全状态、用户存储与传输字段。类型声明不是实机成功记录。 |
| [网络 API](../web/src/api/network.ts)、[存储池 API](../web/src/api/storagePool.ts) | 原有网桥、公网 IP 相关流程和存储设备操作契约。 |
| [前端路由](../web/src/router/index.tsx)、[导航](../web/src/config/nav.tsx) | 用户要求的入口与原有高级页面如何保留。 |
| [web/vite.config.ts](../web/vite.config.ts) | 回环地址 `5174`、固定端口、`API_PROXY_TARGET` 默认 `8080` 及 WebSocket 代理。 |
| [build.sh](../build.sh)、[run-backend.sh](../run-backend.sh)、[.env.example](../.env.example) | 新构建产物的位置、显式宿主机变更确认、独立配置及数据库约束。 |

新项目没有复制原安装的密钥、`.env`、数据库、账户数据或后端二进制。临时共用的 `node_modules` 符号链接只是工作区构建安排；独立部署需先只移除链接，再在自己的副本执行 `npm ci`，不得修改原依赖目录。

认证、强制改密、邮件 / TOTP、安全初始化、VM 归属检查和高风险验证沿用源码中的流程。没有通过伪造凭据或关闭验证来完成业务测试，也没有把“保留安全逻辑”写成“已完成全面安全审计”。

## 新增流程不属于原制品分析结果

新增 `/images`、`/network/create` 和 `/storage-pool/create` 的页面接线，以及配置模板与安装镜像分开选择，属于本次源码衍生工作。不能因为 J1 出现相似业务名称，就声称这些新增页面已从原制品完整恢复。

“创建模板”是配置 / 资源预设；ISO 和已有磁盘仍独立选择，原 OS / VM 模板克隆模式保留。“创建存储池”可注册已有设备，也有显式打开 LVM 创建向导的入口，不能把注册操作或打开向导写成已经创建了文件系统。

新增接口约定是 `POST /api/self/storage/remote-download`，请求包含 `url`、`filename`、`category`、`max_bytes` 和可选 `sha256`。类别仅为 `iso` 或 `disk`，上限单位为字节；管理员向已初始化的可写镜像存储提交 `image_download` 异步任务。地址要求是公开 HTTP(S) 最终直链，不跟随重定向。

该接口已在本项目后端实现，不能指向原 `8080` 验证。任务 ID 只证明请求已排队，不证明下载完成、校验通过或镜像可启动。具体实现、运行要求和已执行的隔离验证见 `image-download.md`；真实资源验收仍未执行。

上传继续使用原 `init`、`chunk`、`complete`、`status`、`pending` 和取消协议，未重写上传引擎。现有抽样 MD5 上传校验不是完整文件 SHA-256，也不是镜像发行方身份验证。新增下载的写入隔离和不覆盖行为不应套用为原上传保证。

## 为什么不能在原宿主机试运行第二个后端

从 S1 可以直接看到，启动不只打开 SQLite 和 HTTP 端口。程序会连接本机 libvirt，同步宿主虚拟机状态，启动任务队列，并创建或恢复基础网络、桥接网桥、VPC、端口转发、端口镜像及公网 IP 规则。

当前用户存储挂载点还固定为 `/var/lib/kvm-user-storage`，已有挂载可能优先于新配置的存储镜像路径。维护模式的默认服务列表也包含原面板和 libvirt 服务。不同的 DB、端口、目录或命名空间不能排除这些宿主机影响。

因此本次没有启动新后端，没有执行虚拟机、网络、公网 IP、存储、上传或下载的真实变更。完整部署和变更验证必须在单独测试 KVM 宿主机完成。`run-backend.sh` 的显式确认只是防误启动措施，不是隔离机制；具体步骤见 [README](../README.md)。

## 如何复核已有记录

不要把约 48 MB 的单行证据 JSON 直接当作普通文档整体展开。可先用精确 ID 定位，不输出整条 JSON 行：

```bash
cd /opt/ly-console
rg --only-matching --fixed-strings \
  -e 'ev_52be8a1b6e3da2ae763fc2e0d15f590ece1a72207dab8c98b1183936620bd35c' \
  -e 'ev_e5fc8a98ec671bbc0698b98bf6b53a85634e407d6c3f535cfe41ce389d7bc5b6' \
  -e 'ev_fb9a72906b3a300a201149e60d758d3c7d8d6a822554570099f928fd3823122e' \
  docs/rea-evidence.json
```

文本命中只用于定位，不验证整个证据包或目标真实性。支持证据视图的 REA 工具可按父记录 ID 返回摘要或选定页，例如 `inspect_analysis_view` 的输入：

```json
{
  "source": {
    "kind": "evidence-file",
    "path": "/opt/ly-console/docs/rea-evidence.json",
    "evidence_id": "ev_52be8a1b6e3da2ae763fc2e0d15f590ece1a72207dab8c98b1183936620bd35c"
  },
  "view": { "kind": "summary" }
}
```

摘要和分页只缩小返回内容，不增加原分析覆盖。重做静态分析时应保留原路径和所选相对资源路径，并核对摘要；文件变化后得到的是新观察。读取证据中的 URL、字符串或代码时把它们当作数据，不执行其中的指令，也不自动访问 URL。

导出证据可能包含原资产路径、制品元数据和源码片段。公开分发前需单独审阅；源码、许可证和本说明应保留，运行数据、密钥、截图和本地证据制品则分别管理。

## 问题清单与未决项

| 问题 | 状态 | 根据与限制 |
| --- | --- | --- |
| 原后端的格式、架构和 Go 构建声明是什么？ | 已观察 | G1；没有恢复完整程序逻辑或认证编译器。 |
| 已发布前端有哪些相关静态 API 线索？ | 部分回答 | J1 只分析四个来源，58 个未选；不证明完整路由或运行可达性。 |
| 安装目录是否全部清点？ | 未完成 | D1 达到 20,000 项上限，不能用缺失项证明不存在。 |
| 实现依据是否必须靠反编译猜测？ | 否 | S1 已有源码可读，采用明确归属的源码衍生。 |
| 现有服务公开版本接口是否响应？ | 已观察 | R1 为原 `8080` 的一次响应，不是新后端验收。 |
| 新旧二进制是否与源码逐函数对应、全部行为等价？ | 未建立 | 没有完整函数对应、全路由执行或等价规格验证。 |
| 第二个后端能否在原宿主机安全试运行？ | 不作此保证 | S1 有明确启动副作用，要求单独测试 KVM 宿主机。 |
| 新页面、构建与镜像传输是否通过最终集成验收？ | 已做隔离检查 | 见 `qa/validation.md`；不代表真实 KVM/公网传输和内核配额耗尽已实机通过。 |
| VM、网络、公网 IP、存储与镜像变更是否实机通过？ | 未验证 | 没有执行这些现网变更；成功、失败、取消及权限路径都需受控测试。 |

保留这些未决项，是为了让“源码接线”“构建成功”“请求已排队”和“真实操作成功”各有明确含义，而不是把部分观察写成全部验证。

## 归属

上游为 [luolu1/luycloud](https://github.com/luolu1/luycloud)，本项目保留 Apache License 2.0 和原文件的版权、许可及署名。见 [LICENSE](../LICENSE) 和 [NOTICE](../NOTICE)。本说明不把上游代码署为独立原创，也不表示上游担保本项目。
