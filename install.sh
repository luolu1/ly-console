#!/usr/bin/env bash
# ============================================================
# ly-cloud 一键安装 / 更新 / 卸载脚本
#
# 后端以 CGO 静态链接发布，不含 glibc / sqlite3 运行时依赖；
# 本脚本负责宿主机侧依赖（KVM、libvirt、OVS、dnsmasq 等）与下载部署。
# sqlite3 命令行仅用于面板管理脚本读写系统设置，不参与后端运行。
#
# 用法:
#   bash install.sh                  交互式菜单（安装时交互设置监听地址/端口/公网访问）
#   bash install.sh --install        直接安装
#   bash install.sh --update         更新到最新版本
#   bash install.sh --uninstall      卸载
#   bash install.sh --version v2.0.0 指定版本
#   bash install.sh --host 0.0.0.0   指定监听地址（0.0.0.0=全部网卡）
#   bash install.sh --port 9090      指定面板端口
#   bash install.sh --no-public-access  关闭公网访问（默认开启）
# ============================================================

set -Eeuo pipefail

# 管道运行（curl | bash）时 stdin 被管道占用；
# 交互输入统一从 /dev/tty 读取，bash 仍从原 stdin 继续读取脚本本身。
# -r 只测权限位，无控制终端时也会通过，因此用实际打开验证一次。
TTY_OPEN_OK=0
if [[ ! -t 0 ]]; then
    if { exec 3< /dev/tty; } 2>/dev/null; then
        TTY_OPEN_OK=1
        exec 3<&-
    fi
fi
interactive_ok() {
    [[ -t 0 ]] || [[ "$TTY_OPEN_OK" = 1 ]]
}
ask() {
    local prompt="$1" var="$2"
    if [[ "$TTY_OPEN_OK" = 1 ]]; then
        read -rp "$prompt" "$var" < /dev/tty
    else
        read -rp "$prompt" "$var"
    fi
}

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${GREEN}[INFO]${NC} $1"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
error()   { echo -e "${RED}[ERROR]${NC} $1"; }
success() { echo -e "${GREEN}[✓]${NC} $1"; }
die()     { error "$1"; exit 1; }

# ==================== 基本常量 ====================
APP_TITLE="ly-cloud 虚拟机管理平台"
INSTALL_DIR="/opt/ly-cloud"
LEGACY_INSTALL_DIR="/opt/ly-console"
BINARY_NAME="ly-cloud"
SERVICE_NAME="ly-cloud"
LEGACY_SERVICE_NAME="ly-console"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
ENV_FILE="${INSTALL_DIR}/.env"
DB_PATH="${INSTALL_DIR}/data/ly-cloud.db"
CONFIG_DIR="/etc/ly-console"
STATE_DIR="/var/lib/ly-console"
MANAGE_COMMAND="ly-cloud-manage"

GITHUB_REPO="luolu1/ly-console"
RELEASE_TAG=""
DEFAULT_PORT="8080"

CHOSEN_PORT=""
CHOSEN_HOST=""
PUBLIC_ACCESS="false"
CLI_HOST=""
CLI_PORT=""
CLI_PUBLIC_ACCESS=""
INITIAL_ADMIN_PASS=""
OLD_SERVICE_STOPPED=0
OLD_LAYOUT_MIGRATED=0

# 宿主侧依赖（Debian/Ubuntu 包名；RPM 系通过 RPM_MAP 转换）
APT_DEPS=(
    ca-certificates curl tar gzip openssl
    qemu-utils qemu-system-x86
    libvirt-daemon-system libvirt-daemon-driver-qemu libvirt-clients
    openvswitch-switch dnsmasq-base
    virtinst libguestfs-tools
    genisoimage ntfs-3g cloud-image-utils
    lvm2 quota e2fsprogs
    nftables iptables iproute2 sqlite3
    sshpass conntrack parted dmidecode
)

declare -A RPM_MAP=(
    ["qemu-utils"]="qemu-img"
    ["qemu-system-x86"]="qemu-kvm"
    ["libvirt-daemon-system"]="libvirt-daemon"
    ["libvirt-daemon-driver-qemu"]="libvirt-daemon-driver-qemu"
    ["libvirt-clients"]="libvirt-client"
    ["openvswitch-switch"]="openvswitch"
    ["dnsmasq-base"]="dnsmasq"
    ["virtinst"]="virt-install"
    ["libguestfs-tools"]="libguestfs-tools"
    ["genisoimage"]="genisoimage"
    ["ntfs-3g"]="ntfs-3g"
    ["cloud-image-utils"]="cloud-utils-growpart"
    ["lvm2"]="lvm2"
    ["quota"]="quota"
    ["e2fsprogs"]="e2fsprogs"
    ["nftables"]="nftables"
    ["iptables"]="iptables"
    ["iproute2"]="iproute"
    ["sshpass"]="sshpass"
    ["conntrack"]="conntrack-tools"
    ["parted"]="parted"
    ["dmidecode"]="dmidecode"
    ["ca-certificates"]="ca-certificates"
    ["curl"]="curl"
    ["tar"]="tar"
    ["gzip"]="gzip"
    ["openssl"]="openssl"
)

MODE=""
PKG_MGR=""
ARCH=""
TMP_DIR=""
RELEASE_DIR=""

cleanup() {
    [[ -n "${TMP_DIR:-}" && -d "${TMP_DIR:-}" ]] && rm -rf -- "$TMP_DIR"
    return 0
}
trap cleanup EXIT

# ==================== 环境检测 ====================
check_root() {
    [[ "${EUID}" -eq 0 ]] || die "请使用 root 权限运行（sudo bash $0）"
}

detect_os() {
    [[ -f /etc/os-release ]] || die "无法识别系统：缺少 /etc/os-release"
    # shellcheck disable=SC1091
    . /etc/os-release
    OS_ID="${ID:-unknown}"
    OS_NAME="${PRETTY_NAME:-$OS_ID}"

    if command -v apt-get >/dev/null 2>&1; then
        PKG_MGR="apt"
    elif command -v dnf >/dev/null 2>&1; then
        PKG_MGR="dnf"
    elif command -v yum >/dev/null 2>&1; then
        PKG_MGR="yum"
    else
        die "不支持的包管理器（需要 apt / dnf / yum）"
    fi
    info "系统: ${OS_NAME} | 包管理器: ${PKG_MGR}"
}

detect_arch() {
    local m
    m="$(uname -m)"
    case "$m" in
        x86_64|amd64)  ARCH="amd64" ;;
        aarch64|arm64) ARCH="arm64" ;;
        *) die "不支持的 CPU 架构: $m（仅支持 x86_64 / aarch64）" ;;
    esac
    info "架构: ${m} -> ${ARCH}"
}

check_virtualization() {
    if [[ -r /proc/cpuinfo ]] && ! grep -qE 'vmx|svm' /proc/cpuinfo; then
        warn "CPU 未暴露 vmx/svm 标志，KVM 可能不可用（虚拟机无法启动）"
        warn "若本机为虚拟机，请在宿主机开启嵌套虚拟化"
    fi
    [[ -e /dev/kvm ]] || warn "/dev/kvm 不存在，KVM 加速可能不可用"
    return 0
}

# ==================== 依赖安装 ====================
map_pkg() {
    local p="$1"
    if [[ "$PKG_MGR" == "apt" ]]; then
        printf '%s' "$p"
    else
        printf '%s' "${RPM_MAP[$p]:-$p}"
    fi
}

pkg_installed() {
    local p="$1"
    if [[ "$PKG_MGR" == "apt" ]]; then
        dpkg -s "$p" >/dev/null 2>&1
    else
        rpm -q "$p" >/dev/null 2>&1
    fi
}

pkg_install() {
    [[ $# -eq 0 ]] && return 0
    if [[ "$PKG_MGR" == "apt" ]]; then
        DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$@"
    else
        "$PKG_MGR" install -y -q "$@"
    fi
}

ensure_sqlite3() {
    command -v sqlite3 >/dev/null 2>&1 && return 0
    info "安装 sqlite3 命令行（用于同步面板设置）..."
    [[ "$PKG_MGR" == "apt" ]] && DEBIAN_FRONTEND=noninteractive apt-get update -qq || true
    pkg_install sqlite3 >/dev/null 2>&1 || true
    command -v sqlite3 >/dev/null 2>&1
}

install_deps() {
    info "检查宿主机依赖..."
    local deps=("${APT_DEPS[@]}")

    if [[ "$ARCH" == "amd64" ]]; then
        if [[ "$PKG_MGR" == "apt" ]]; then deps+=("ovmf"); else deps+=("edk2-ovmf"); fi
    else
        if [[ "$PKG_MGR" == "apt" ]]; then deps+=("qemu-efi-aarch64"); else deps+=("edk2-aarch64"); fi
    fi

    local missing=() p mapped
    for p in "${deps[@]}"; do
        mapped="$(map_pkg "$p")"
        pkg_installed "$mapped" || missing+=("$mapped")
    done

    if [[ ${#missing[@]} -gt 0 ]]; then
        warn "缺失依赖: ${missing[*]}"
        if [[ "$PKG_MGR" == "apt" ]]; then
            DEBIAN_FRONTEND=noninteractive apt-get update -qq || warn "apt 索引更新失败，继续尝试安装"
        fi
        info "安装缺失依赖..."
        local failed=()
        for p in "${missing[@]}"; do
            pkg_install "$p" || failed+=("$p")
        done
        if [[ ${#failed[@]} -gt 0 ]]; then
            warn "以下依赖安装失败，将继续（相关功能可能受限）: ${failed[*]}"
        fi
    else
        success "宿主依赖已满足"
    fi

    if ! command -v genisoimage >/dev/null 2>&1 && \
       ! command -v xorriso >/dev/null 2>&1 && \
       ! command -v mkisofs >/dev/null 2>&1; then
        warn "未找到 ISO 生成工具，尝试安装 xorriso"
        pkg_install xorriso 2>/dev/null || true
    fi

    ensure_services
}

ensure_services() {
    info "启用核心服务..."
    local svc
    for svc in libvirtd openvswitch-switch; do
        if systemctl list-unit-files "${svc}.service" >/dev/null 2>&1; then
            systemctl enable --now "$svc" 2>/dev/null || warn "启动 ${svc} 失败"
        fi
    done
    if ! systemctl is-active --quiet openvswitch-switch 2>/dev/null; then
        systemctl enable --now openvswitch 2>/dev/null || true
    fi
    if ! systemctl is-active --quiet libvirtd 2>/dev/null; then
        warn "libvirtd 未运行，面板将无法管理虚拟机"
    fi
    return 0
}

check_commands() {
    info "校验关键命令..."
    local missing=() c
    for c in virsh qemu-img ovs-vsctl dnsmasq nft iptables ip ss; do
        command -v "$c" >/dev/null 2>&1 || missing+=("$c")
    done
    if [[ ${#missing[@]} -gt 0 ]]; then
        error "以下关键命令仍缺失: ${missing[*]}"
        error "请手动安装对应软件包后重新运行"
        exit 1
    fi
    success "关键命令齐备"
}

# ==================== 版本与下载 ====================
resolve_release_tag() {
    if [[ -n "$RELEASE_TAG" ]]; then
        info "使用指定版本: ${RELEASE_TAG}"
        return 0
    fi
    info "查询最新版本..."
    local api="https://api.github.com/repos/${GITHUB_REPO}/releases/latest"
    local tag
    tag="$(curl -fsSL --connect-timeout 10 "$api" 2>/dev/null \
        | grep -o '"tag_name"[[:space:]]*:[[:space:]]*"[^"]*"' \
        | head -1 | sed 's/.*"\([^"]*\)"$/\1/' || true)"
    if [[ -z "$tag" ]]; then
        die "无法获取最新版本。请使用 --version <版本号> 指定，或检查网络"
    fi
    RELEASE_TAG="$tag"
    info "最新版本: ${RELEASE_TAG}"
}

download_package() {
    local pkg="ly-cloud-linux-${ARCH}.tar.gz"
    local url="https://github.com/${GITHUB_REPO}/releases/download/${RELEASE_TAG}/${pkg}"
    TMP_DIR="$(mktemp -d)"
    local out="${TMP_DIR}/${pkg}"

    info "下载发行包: ${pkg}"
    if command -v curl >/dev/null 2>&1; then
        curl -fL --connect-timeout 15 --retry 3 --progress-bar -o "$out" "$url" \
            || die "下载失败，请检查网络或确认该版本存在 ${ARCH} 包"
    else
        wget -q --show-progress -O "$out" "$url" || die "下载失败"
    fi

    [[ -s "$out" ]] || die "下载的发行包为空"

    info "解压发行包..."
    tar -xzf "$out" -C "$TMP_DIR" || die "解压失败，发行包可能损坏"
    RELEASE_DIR="${TMP_DIR}/ly-cloud-linux-${ARCH}"
    [[ -d "$RELEASE_DIR" ]] || die "发行包结构异常"
    [[ -x "$RELEASE_DIR/${BINARY_NAME}" ]] || die "发行包缺少 ${BINARY_NAME} 可执行文件"
    success "发行包就绪"
}

# ==================== 配置生成 ====================
rand_secret() {
    local n="${1:-32}"
    if command -v openssl >/dev/null 2>&1; then
        openssl rand -hex "$n"
    else
        head -c "$((n * 2))" /dev/urandom | od -An -tx1 | tr -d ' \n'
    fi
}

detect_host_ip() {
    ip -4 route get 1.1.1.1 2>/dev/null \
        | grep -oP 'src \K[0-9.]+' | head -1 \
        || hostname -I 2>/dev/null | awk '{print $1}' \
        || echo "127.0.0.1"
}

write_env() {
    local port="$1"
    local host="${2:-0.0.0.0}"
    local public="${3:-false}"
    info "生成配置: ${ENV_FILE}"
    local jwt cred sec admin_pass
    jwt="$(rand_secret 32)"
    cred="$(rand_secret 32)"
    sec="$(rand_secret 32)"
    admin_pass="$(rand_secret 16)"

    umask 077
    cat > "$ENV_FILE" <<EOF
# ly-cloud 配置文件
# 含密钥，权限应为 600，请勿提交到版本库

KVM_LISTEN_HOST=${host}
KVM_PORT=${port}
KVM_DB_PATH=${DB_PATH}
KVM_SITE_TITLE=ly-cloud
KVM_PUBLIC_ACCESS_ENABLED=${public}
KVM_DEVELOPMENT_MODE=false

KVM_ADMIN_USER=admin
KVM_ADMIN_PASS='${admin_pass}'

KVM_JWT_SECRET='${jwt}'
KVM_VM_CREDENTIAL_SECRET='${cred}'
KVM_SECURITY_SECRET='${sec}'

KVM_SERVICE_UNIT_NAME=${SERVICE_NAME}.service
KVM_VPC_ACL_TABLE=ly_console_vpc_acl
KVM_LOG_DIR=${INSTALL_DIR}/log
EOF
    chmod 600 "$ENV_FILE"
    umask 022
    INITIAL_ADMIN_PASS="$admin_pass"
}

# ==================== 文件部署 ====================
ensure_dirs() {
    mkdir -p "$INSTALL_DIR"/{data,log} \
             "$CONFIG_DIR"/{ovs,vpc,bridges} \
             "$STATE_DIR" \
             /etc/kvm-portforward \
             /var/lib/libvirt/images/templates
    chmod 700 "$INSTALL_DIR/data"
    chown libvirt-qemu:kvm /var/lib/libvirt/images/templates 2>/dev/null || true
    chmod 755 /var/lib/libvirt/images/templates 2>/dev/null || true
}

deploy_files() {
    info "部署程序文件..."
    install -m 755 "$RELEASE_DIR/${BINARY_NAME}" "$INSTALL_DIR/${BINARY_NAME}"

    rm -rf "$INSTALL_DIR/web-dist"
    cp -r "$RELEASE_DIR/web-dist" "$INSTALL_DIR/web-dist"
    chmod -R a+rX "$INSTALL_DIR/web-dist"

    if [[ -f "$RELEASE_DIR/qvmc-manage.sh" ]]; then
        install -m 700 "$RELEASE_DIR/qvmc-manage.sh" "$INSTALL_DIR/qvmc-manage.sh"
        ln -sf "$INSTALL_DIR/qvmc-manage.sh" "/usr/local/bin/${MANAGE_COMMAND}"
    fi
    if [[ -f "$RELEASE_DIR/scripts/check-system-compatibility.sh" ]]; then
        mkdir -p "$INSTALL_DIR/scripts"
        install -m 700 "$RELEASE_DIR/scripts/check-system-compatibility.sh" \
            "$INSTALL_DIR/scripts/check-system-compatibility.sh"
    fi
    success "程序文件部署完成"
}

write_service() {
    info "写入 systemd 单元: ${SERVICE_FILE}"
    cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=${APP_TITLE}
After=network-online.target libvirtd.service openvswitch-switch.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${INSTALL_DIR}/${BINARY_NAME}
Restart=on-failure
RestartSec=5
LimitNOFILE=65535
User=root

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable "$SERVICE_NAME" >/dev/null 2>&1 || true
}

# ==================== 启动与验证 ====================
cleanup_legacy_service() {
    local legacy_unit="/etc/systemd/system/${LEGACY_SERVICE_NAME}.service"
    [[ -f "$legacy_unit" ]] || return 0

    warn "发现旧服务单元: ${legacy_unit}（若其指向已迁移目录，保留会导致重复后端）"

    if ! interactive_ok; then
        warn "非交互环境，跳过自动移除；请手动确认后执行:
  systemctl disable --now ${LEGACY_SERVICE_NAME}
  rm -f ${legacy_unit} && systemctl daemon-reload"
        return 0
    fi

    local ans=""
    ask "移除旧服务单元 ${legacy_unit}? [y/N]: " ans || ans=""
    [[ "$ans" =~ ^[Yy]$ ]] || {
        warn "已保留旧单元；请确认它不会与 ${SERVICE_NAME} 同时启动"
        return 0
    }

    systemctl stop "$LEGACY_SERVICE_NAME" 2>/dev/null || true
    systemctl disable "$LEGACY_SERVICE_NAME" 2>/dev/null || true
    rm -f "$legacy_unit"
    systemctl daemon-reload
    success "已移除旧服务单元"
}

start_service() {
    info "启动服务..."
    systemctl restart "$SERVICE_NAME"
    local i
    for i in $(seq 1 40); do
        if systemctl is-active --quiet "$SERVICE_NAME"; then
            success "服务已启动"
            return 0
        fi
        sleep 1
    done
    error "服务启动超时，最近日志："
    journalctl -u "$SERVICE_NAME" -n 40 --no-pager || true
    exit 1
}

env_value() {
    local v
    v="$(grep -oP "^${1}=\K.*" "$ENV_FILE" 2>/dev/null | tail -1 | tr -d "'\"" || true)"
    printf '%s' "${v:-${2:-}}"
}

read_port() {
    env_value KVM_PORT "$DEFAULT_PORT"
}

read_listen_host() {
    env_value KVM_LISTEN_HOST "0.0.0.0"
}

valid_port() {
    [[ "$1" =~ ^[0-9]+$ ]] && (( 10#$1 >= 1 && 10#$1 <= 65535 ))
}

valid_ipv4() {
    local ip="$1" o
    [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
    for o in ${ip//./ }; do
        (( 10#$o <= 255 )) || return 1
    done
}

valid_ipv6() {
    local s="$1" compressed=0 total=0 g l r
    [[ "$s" == *:* && "$s" =~ ^[0-9A-Fa-f:.]+$ && "$s" != *":::"* ]] || return 1
    if [[ "$s" == *"::"* ]]; then
        compressed=1
        l="${s%%::*}"
        r="${s#*::}"
        [[ "$r" == *"::"* ]] && return 1
        if [[ -z "$l" ]]; then
            s="$r"
        elif [[ -z "$r" ]]; then
            s="$l"
        else
            s="${l}:${r}"
        fi
    fi
    if [[ -z "$s" ]]; then
        (( compressed )) && return 0
        return 1
    fi
    while [[ -n "$s" ]]; do
        g="${s%%:*}"
        if [[ "$s" == *:* ]]; then
            [[ "$g" =~ ^[0-9A-Fa-f]{1,4}$ ]] || return 1
            s="${s#*:}"
            total=$((total + 1))
        else
            if valid_ipv4 "$g"; then
                total=$((total + 2))
            else
                [[ "$g" =~ ^[0-9A-Fa-f]{1,4}$ ]] || return 1
                total=$((total + 1))
            fi
            s=""
        fi
    done
    if (( compressed )); then (( total < 8 )); else (( total == 8 )); fi
}

valid_listen_host() {
    valid_ipv4 "$1" || valid_ipv6 "$1"
}

is_wildcard_host() {
    [[ -z "${1:-}" || "$1" == "0.0.0.0" || "$1" == "::" ]]
}

same_bind_host() {
    if is_wildcard_host "$1" && is_wildcard_host "$2"; then
        return 0
    fi
    [[ "$1" == "$2" ]]
}

url_host() {
    if [[ "$1" == *:* && "$1" != *"["* ]]; then
        printf '[%s]' "$1"
    else
        printf '%s' "$1"
    fi
}

probe_host() {
    if is_wildcard_host "$1"; then
        printf '127.0.0.1'
    else
        url_host "$1"
    fi
}

port_in_use() {
    local port="$1" host="${2:-}" own_pid=0
    own_pid="$(systemctl show -p MainPID --value "$SERVICE_NAME" 2>/dev/null || true)"
    [[ "$own_pid" =~ ^[0-9]+$ ]] || own_pid=0
    ss -H -tlnp 2>/dev/null | awk -v port="$port" -v host="$host" -v own="$own_pid" '
        {
            if (own > 0 && $0 ~ ("pid=" own ",")) next
            n = split($4, a, ":")
            if (n < 2 || a[n] != port) next
            addr = substr($4, 1, length($4) - length(port) - 1)
            gsub(/^\[|\]$/, "", addr)
            if (host == "" || host == "0.0.0.0" || host == "::") { found = 1; exit }
            if (addr == "*" || addr == "0.0.0.0" || addr == "::" || addr == host) { found = 1; exit }
        }
        END { exit !found }
    '
}

choose_listen_host() {
    if [[ -n "${CLI_HOST:-}" ]]; then
        valid_listen_host "$CLI_HOST" || die "监听地址非法: ${CLI_HOST}（请输入 IPv4 或 IPv6，如 0.0.0.0）"
        CHOSEN_HOST="$CLI_HOST"
        info "使用指定监听地址: ${CHOSEN_HOST}"
        return 0
    fi
    if ! interactive_ok; then
        CHOSEN_HOST="0.0.0.0"
        return 0
    fi
    local host=""
    while [[ -z "$host" ]]; do
        local input
        ask "监听地址 [0.0.0.0 = 全部网卡]: " input || true
        input="$(printf '%s' "$input" | tr -d '[:space:]')"
        host="${input:-0.0.0.0}"
        if ! valid_listen_host "$host"; then
            warn "监听地址非法，请输入 IPv4 或 IPv6 地址（如 0.0.0.0、192.168.1.10）"
            host=""
        fi
    done
    CHOSEN_HOST="$host"
}

choose_port() {
    local host="${1:-0.0.0.0}"
    if [[ -n "${CLI_PORT:-}" ]]; then
        local p="$CLI_PORT"
        valid_port "$p" || die "端口非法: ${p}（需 1-65535）"
        if port_in_use "$p" "$host"; then
            die "端口 ${p} 在 ${host} 上已被占用，请换一个：--port <端口>"
        fi
        CHOSEN_PORT="$p"
        info "使用指定端口: ${p}"
        return 0
    fi

    if ! interactive_ok; then
        local p="$DEFAULT_PORT"
        while port_in_use "$p" "$host" && (( p < 65535 )); do
            warn "端口 ${p} 已被占用，尝试 $((p + 1))"
            p=$((p + 1))
        done
        if port_in_use "$p" "$host"; then
            die "从 ${DEFAULT_PORT} 起未找到可用端口，请用 --port <端口> 指定"
        fi
        CHOSEN_PORT="$p"
        info "非交互模式，自动选择端口: ${p}"
        return 0
    fi

    local port=""
    while [[ -z "$port" ]]; do
        local input
        ask "面板端口 [${DEFAULT_PORT}]: " input || true
        input="${input:-$DEFAULT_PORT}"
        if ! valid_port "$input"; then
            warn "端口非法，请输入 1-65535"
            continue
        fi
        if port_in_use "$input" "$host"; then
            warn "端口 ${input} 已被占用，请换一个"
            continue
        fi
        port="$input"
    done
    CHOSEN_PORT="$port"
}

choose_public_access() {
    case "${CLI_PUBLIC_ACCESS:-}" in
        true|false)
            PUBLIC_ACCESS="$CLI_PUBLIC_ACCESS"
            return 0 ;;
    esac
    if ! interactive_ok; then
        PUBLIC_ACCESS="true"
        return 0
    fi
    local input
    ask "允许公网访问（非局域网可直接打开面板）? [Y/n]: " input || true
    case "$input" in
        n|N) PUBLIC_ACCESS="false" ;;
        *) PUBLIC_ACCESS="true" ;;
    esac
}

set_env_value() {
    local key="$1" value="$2"
    if grep -q "^${key}=" "$ENV_FILE"; then
        sed -i "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
    else
        printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
    fi
}

db_set_public_access() {
    local enabled="$1" db
    db="$(env_value KVM_DB_PATH "$DB_PATH")"
    [[ -f "$db" ]] || return 0
    command -v sqlite3 >/dev/null 2>&1 || return 1
    sqlite3 -cmd ".timeout 5000" "$db" \
        "INSERT INTO system_settings(key, value) VALUES ('public_access_enabled', '${enabled}') ON CONFLICT(key) DO UPDATE SET value=excluded.value;" >/dev/null 2>&1 || return 1
}

db_set_service_port() {
    local port="$1" db
    db="$(env_value KVM_DB_PATH "$DB_PATH")"
    [[ -f "$db" ]] || return 0
    command -v sqlite3 >/dev/null 2>&1 || return 1
    sqlite3 -cmd ".timeout 5000" "$db" \
        "UPDATE system_settings SET value='${port}' WHERE key='service_port';" >/dev/null 2>&1 || return 1
}

apply_cli_overrides() {
    [[ -f "$ENV_FILE" ]] || return 0
    [[ -n "${CLI_HOST:-}${CLI_PORT:-}${CLI_PUBLIC_ACCESS:-}" ]] || return 0
    local cur_host cur_port new_host new_port cur_public new_public
    cur_host="$(read_listen_host)"
    cur_port="$(read_port)"
    cur_public="$(env_value KVM_PUBLIC_ACCESS_ENABLED false)"
    new_host="${CLI_HOST:-$cur_host}"
    new_port="${CLI_PORT:-$cur_port}"
    new_public="${CLI_PUBLIC_ACCESS:-$cur_public}"

    valid_listen_host "$new_host" || die "监听地址非法: ${new_host}"
    valid_port "$new_port" || die "端口非法: ${new_port}（需 1-65535）"

    if same_bind_host "$new_host" "$cur_host" && [[ "$new_port" == "$cur_port" ]]; then
        info "监听地址保持 ${cur_host}:${cur_port}"
    else
        if port_in_use "$new_port" "$new_host"; then
            die "监听地址 ${new_host}:${new_port} 已被占用，请换一个"
        fi
        set_env_value KVM_LISTEN_HOST "$new_host"
        set_env_value KVM_PORT "$new_port"
        if db_set_service_port "$new_port"; then
            success "监听地址已改为 ${new_host}:${new_port}（重启服务后生效）"
        else
            warn "已写入 .env，但未能同步数据库；若端口未变化，请运行 sudo ${MANAGE_COMMAND} 修改端口"
        fi
    fi

    if [[ "$new_public" != "$cur_public" ]]; then
        set_env_value KVM_PUBLIC_ACCESS_ENABLED "$new_public"
        local synced=1
        db_set_public_access "$new_public" || synced=0
        if [[ "$synced" -ne 1 ]]; then
            warn "已写入 .env，但未能同步数据库设置"
            warn "若面板仍提示「公网访问已关闭」，请运行: sudo ${MANAGE_COMMAND} → 开启公网访问"
        elif [[ "$new_public" == "true" ]]; then
            success "已开启公网访问（请尽快设置复杂密码并启用 2FA）"
        else
            success "已关闭公网访问"
        fi
    fi
}

verify_install() {
    local port host
    port="$(read_port)"
    host="$(probe_host "$(read_listen_host)")"
    info "验证服务响应..."
    local i
    for i in $(seq 1 40); do
        if curl -fsS --max-time 3 "http://${host}:${port}/api/public/version" >/dev/null 2>&1; then
            success "接口响应正常"
            return 0
        fi
        sleep 1
    done
    warn "端口 ${port} 暂未响应，请查看日志: journalctl -u ${SERVICE_NAME} -f"
    return 1
}

print_result() {
    local port listen_host access_host public
    port="$(read_port)"
    listen_host="$(read_listen_host)"
    public="$(env_value KVM_PUBLIC_ACCESS_ENABLED false)"
    if is_wildcard_host "$listen_host"; then
        access_host="$(detect_host_ip)"
    else
        access_host="$(url_host "$listen_host")"
    fi
    echo ""
    echo -e "${CYAN}════════════════════════════════════════════════${NC}"
    success "ly-cloud 安装完成"
    echo -e "${CYAN}════════════════════════════════════════════════${NC}"
    echo "  监听地址:  ${listen_host}:${port}"
    echo "  访问地址:  http://${access_host}:${port}"
    if [[ "$public" == "true" ]]; then
        echo -e "  公网访问:  ${GREEN}已开启${NC}"
    else
        echo -e "  公网访问:  ${YELLOW}已关闭${NC}（仅局域网可打开，可在面板或 ${MANAGE_COMMAND} 中开启）"
    fi
    echo "  安装目录:  ${INSTALL_DIR}"
    echo "  配置文件:  ${ENV_FILE}"
    echo "  数据库:    ${DB_PATH}"
    echo "  版本:      ${RELEASE_TAG}"
    echo ""
    if [[ -n "${INITIAL_ADMIN_PASS:-}" ]]; then
        echo -e "  ${YELLOW}初始管理员账号${NC}"
        echo "    用户名:  admin"
        echo "    密码:    ${INITIAL_ADMIN_PASS}"
        echo -e "  ${YELLOW}首次登录后请立即修改密码${NC}"
        if [[ "$public" == "true" ]]; then
            echo -e "  ${YELLOW}公网访问已开启：请立即修改密码并启用 2FA${NC}"
        fi
        echo ""
    fi
    echo "  常用命令:"
    echo "    systemctl status ${SERVICE_NAME}"
    echo "    journalctl -u ${SERVICE_NAME} -f"
    echo "    ${MANAGE_COMMAND}"
    echo ""
}

# ==================== 模式实现 ====================

migrate_legacy_install() {
    [[ -d "$LEGACY_INSTALL_DIR" ]] || return 0

    if [[ -d "$INSTALL_DIR" ]]; then
        warn "同时存在旧目录 ${LEGACY_INSTALL_DIR} 与新目录 ${INSTALL_DIR}"
        die "无法自动判定应保留哪一份数据。请人工确认后删除多余目录再重试：
  旧: ${LEGACY_INSTALL_DIR}
  新: ${INSTALL_DIR}"
    fi

    local legacy_service="${LEGACY_SERVICE_NAME}.service"
    warn "检测到旧版安装目录: ${LEGACY_INSTALL_DIR}"
    warn "同名宿主上不允许同时运行两个后端实例（会重复恢复网桥/VPC/NAT）"

    if systemctl is-active --quiet "$legacy_service" 2>/dev/null; then
        if ! interactive_ok; then
            die "旧服务 ${legacy_service} 正在运行，非交互模式不自动停止。请先手动执行:
  systemctl disable --now ${legacy_service}
然后重新运行本脚本"
        fi
        local ans=""
        ask "需先停止旧服务 ${legacy_service} 才能迁移，继续? [y/N]: " ans || ans=""
        [[ "$ans" =~ ^[Yy]$ ]] || die "已取消；旧服务仍在运行，未做任何改动"
        info "停止旧服务: ${legacy_service}"
        systemctl stop "$legacy_service" || die "停止旧服务失败，请手动处理后重试"
        systemctl disable "$legacy_service" 2>/dev/null || true
        OLD_SERVICE_STOPPED=1
    fi

    # 必须前置于 mv：否则中止时旧目录已被移走，重跑会静默跳过该冲突。
    local legacy_db="${LEGACY_INSTALL_DIR}/data/ly-console.db"
    local legacy_db_new_name="${LEGACY_INSTALL_DIR}/data/ly-cloud.db"
    if [[ -f "$legacy_db" && -f "$legacy_db_new_name" ]]; then
        die "检测到两个数据库文件（${legacy_db} 与 ${legacy_db_new_name}），请人工确认保留哪个后重试"
    fi

    info "迁移 ${LEGACY_INSTALL_DIR} -> ${INSTALL_DIR}"
    mkdir -p "$(dirname "$INSTALL_DIR")"
    mv "$LEGACY_INSTALL_DIR" "$INSTALL_DIR" || die "迁移目录失败"

    local src_db="${INSTALL_DIR}/data/ly-console.db"
    local dst_db="${INSTALL_DIR}/data/ly-cloud.db"
    if [[ -f "$src_db" ]]; then
        mv "$src_db" "$dst_db" || die "重命名数据库失败；目录已迁移，请手动将 ${src_db} 改名为 ${dst_db}"
        success "数据库已重命名: ly-console.db -> ly-cloud.db"
    fi
    rm -f "${INSTALL_DIR}/data/ly-console.db-wal" "${INSTALL_DIR}/data/ly-console.db-shm"

    # 必须就地修正：留到调用方后续步骤时，中途中止会留下不可启动的旧路径配置。
    rewrite_env_paths

    success "目录迁移完成"
    OLD_LAYOUT_MIGRATED=1
}

rewrite_env_paths() {
    [[ -f "$ENV_FILE" ]] || return 0
    local changed=0
    if grep -q "^KVM_DB_PATH=.*ly-console\.db" "$ENV_FILE" 2>/dev/null; then
        sed -i "s|^KVM_DB_PATH=.*ly-console\.db.*|KVM_DB_PATH=${DB_PATH}|" "$ENV_FILE"
        changed=1
    fi
    if grep -q "^KVM_LOG_DIR=${LEGACY_INSTALL_DIR}" "$ENV_FILE" 2>/dev/null; then
        sed -i "s|^KVM_LOG_DIR=${LEGACY_INSTALL_DIR}|KVM_LOG_DIR=${INSTALL_DIR}|" "$ENV_FILE"
        changed=1
    fi
    if grep -q "^KVM_SERVICE_UNIT_NAME=${LEGACY_SERVICE_NAME}\.service" "$ENV_FILE" 2>/dev/null; then
        sed -i "s|^KVM_SERVICE_UNIT_NAME=${LEGACY_SERVICE_NAME}\.service|KVM_SERVICE_UNIT_NAME=${SERVICE_NAME}.service|" "$ENV_FILE"
        changed=1
    fi
    if grep -q "^KVM_MAINTENANCE_SERVICE_UNITS=.*${LEGACY_SERVICE_NAME}\.service" "$ENV_FILE" 2>/dev/null; then
        sed -i "/^KVM_MAINTENANCE_SERVICE_UNITS=/ s/${LEGACY_SERVICE_NAME}\.service/${SERVICE_NAME}.service/g" "$ENV_FILE"
        changed=1
    fi
    [[ "$changed" -eq 1 ]] && info "已更新 ${ENV_FILE} 中的旧路径"
    return 0
}

do_install() {
    check_root
    detect_os
    detect_arch
    check_virtualization
    install_deps
    check_commands

    migrate_legacy_install

    if [[ -f "$ENV_FILE" ]]; then
        warn "检测到已安装实例: ${ENV_FILE}"
        local ans
        ask "继续将覆盖程序文件（保留数据库与配置）? [y/N]: " ans || true
        [[ "$ans" =~ ^[Yy]$ ]] || die "已取消"
    fi

    resolve_release_tag
    download_package
    ensure_dirs
    deploy_files

    if [[ ! -f "$ENV_FILE" ]]; then
        choose_listen_host
        choose_port "$CHOSEN_HOST"
        choose_public_access
        write_env "$CHOSEN_PORT" "$CHOSEN_HOST" "$PUBLIC_ACCESS"
    else
        info "保留现有配置: ${ENV_FILE}"
        rewrite_env_paths
        apply_cli_overrides
    fi

    write_service
    cleanup_legacy_service
    start_service
    print_result
    verify_install || true
}

do_update() {
    check_root
    detect_os
    detect_arch
    [[ -f "$ENV_FILE" ]] || die "未检测到已安装实例（${ENV_FILE} 不存在），请先执行安装"
    ensure_sqlite3 || warn "sqlite3 不可用，若需同步面板设置将跳过数据库写入"
    resolve_release_tag
    download_package
    info "停止服务..."
    systemctl stop "$SERVICE_NAME" 2>/dev/null || true
    deploy_files
    apply_cli_overrides
    write_service
    start_service
    success "更新完成: ${RELEASE_TAG}"
    verify_install || true
}

do_uninstall() {
    check_root
    warn "即将卸载 ly-cloud"
    local ans
    ask "确认卸载? 数据库与配置将保留。 [y/N]: " ans || true
    [[ "$ans" =~ ^[Yy]$ ]] || die "已取消"
    systemctl stop "$SERVICE_NAME" 2>/dev/null || true
    systemctl disable "$SERVICE_NAME" 2>/dev/null || true
    rm -f "$SERVICE_FILE"
    systemctl daemon-reload
    rm -f "/usr/local/bin/${MANAGE_COMMAND}"
    info "已移除服务单元与命令入口"
    info "保留内容: ${INSTALL_DIR}（含数据库与配置）"
    info "彻底删除: rm -rf ${INSTALL_DIR} ${CONFIG_DIR} ${STATE_DIR}"
}

main() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --install)   MODE="install"; shift ;;
            --update)    MODE="update"; shift ;;
            --uninstall) MODE="uninstall"; shift ;;
            --version)   RELEASE_TAG="${2:-}"; shift 2 ;;
            --host)
                [[ -n "${2:-}" ]] || die "--host 需要一个监听地址"
                CLI_HOST="$2"; shift 2 ;;
            --port)
                [[ -n "${2:-}" ]] || die "--port 需要一个端口号"
                CLI_PORT="$2"; shift 2 ;;
            --enable-public-access) CLI_PUBLIC_ACCESS="true"; shift ;;
            --no-public-access)     CLI_PUBLIC_ACCESS="false"; shift ;;
            -h|--help)
                sed -n '3,16p' "$0" | sed 's/^# \{0,1\}//'
                exit 0 ;;
            *) error "未知参数: $1"; exit 1 ;;
        esac
    done

    if [[ -z "$MODE" ]]; then
        echo ""
        echo -e "${CYAN}╔══════════════════════════════════════════════════╗${NC}"
        echo -e "${CYAN}║        ly-cloud 安装向导                         ║${NC}"
        echo -e "${CYAN}╚══════════════════════════════════════════════════╝${NC}"
        echo "  1. 安装"
        echo "  2. 更新"
        echo "  3. 卸载"
        echo ""
        local c
        ask "请选择 [1]: " c || true
        case "${c:-1}" in
            1) MODE="install" ;;
            2) MODE="update" ;;
            3) MODE="uninstall" ;;
            *) die "无效选择" ;;
        esac
    fi

    case "$MODE" in
        install)   do_install ;;
        update)    do_update ;;
        uninstall) do_uninstall ;;
    esac
}

main "$@"
