#!/usr/bin/env bash
# ============================================================
# ly-cloud 发行包构建脚本
# 产物: release/ly-cloud-linux-{amd64,arm64}.tar.gz
#
# 后端使用 CGO 静态链接（-linkmode external -extldflags "-static"）。
# 项目使用 mattn/go-sqlite3，该驱动必须依赖 CGO，因此不能用 CGO_ENABLED=0；
# 改用静态链接 libc/libsqlite3 后，二进制不再依赖宿主机 glibc 版本，
# 与上游 zig 兼容方案相比可覆盖更老的发行版且无需额外工具链。
# ============================================================
set -Eeuo pipefail

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
build_dir="$root_dir/build"
release_dir="$root_dir/release"
pkg_name="ly-cloud"

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${GREEN}[INFO]${NC} $1"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
error()   { echo -e "${RED}[ERROR]${NC} $1"; }
success() { echo -e "${GREEN}[✓]${NC} $1"; }

# ==================== 参数解析 ====================
VERSION=""
TARGET_ARCH=""
SKIP_WEB=0

usage() {
    cat <<EOF
用法: ./build.sh [选项]

选项:
  -v, --version <ver>   版本号，写入二进制与包名（默认 dev）
  -a, --arch <arch>     目标架构: amd64 | arm64 | all（默认 all）
      --skip-web        复用已有 web/dist，跳过前端构建
  -h, --help            显示帮助

产物:
  release/ly-cloud-linux-amd64.tar.gz
  release/ly-cloud-linux-arm64.tar.gz
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        -v|--version) VERSION="${2:-}"; shift 2 ;;
        -a|--arch)    TARGET_ARCH="${2:-}"; shift 2 ;;
        --skip-web)   SKIP_WEB=1; shift ;;
        -h|--help)    usage; exit 0 ;;
        *) error "未知参数: $1"; usage; exit 1 ;;
    esac
done

VERSION="${VERSION:-dev}"
TARGET_ARCH="${TARGET_ARCH:-all}"
BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

if [[ "$TARGET_ARCH" != "amd64" && "$TARGET_ARCH" != "arm64" && "$TARGET_ARCH" != "all" ]]; then
    error "不支持的架构: $TARGET_ARCH（可用: amd64, arm64, all）"
    exit 1
fi

# ==================== 工具检查 ====================
command -v go >/dev/null || { error "未找到 go，请先安装 Go 1.26+"; exit 1; }
if [[ "$SKIP_WEB" -eq 0 ]]; then
    command -v node >/dev/null || { error "未找到 node，请先安装 Node.js 20+"; exit 1; }
    command -v npm  >/dev/null || { error "未找到 npm，请先安装 npm"; exit 1; }
fi

mkdir -p -- "$build_dir" "$release_dir"

# ==================== 前端构建（架构无关，只构建一次） ====================
if [[ "$SKIP_WEB" -eq 0 ]]; then
    info "构建前端..."
    (
        cd -- "$root_dir/web"
        npm run build
    )
    success "前端构建完成"
else
    info "跳过前端构建，复用 web/dist"
    [[ -d "$root_dir/web/dist" ]] || { error "web/dist 不存在，无法跳过前端构建"; exit 1; }
fi

# ==================== 检测产物清单 ====================
collect_payload_dir() {
    local stage="$1"
    mkdir -p -- "$stage"

    # 前端静态资源
    cp -R -- "$root_dir/web/dist/." "$stage/web-dist/"

    # 管理脚本
    [[ -f "$root_dir/qvmc-manage.sh" ]] && install -m 700 "$root_dir/qvmc-manage.sh" "$stage/qvmc-manage.sh"

    # 兼容性检查脚本
    mkdir -p -- "$stage/scripts"
    if [[ -f "$root_dir/scripts/check-system-compatibility.sh" ]]; then
        install -m 700 "$root_dir/scripts/check-system-compatibility.sh" "$stage/scripts/check-system-compatibility.sh"
    fi

    # 默认环境变量模板
    [[ -f "$root_dir/.env.example" ]] && install -m 600 "$root_dir/.env.example" "$stage/.env.example"

    return 0
}

# ==================== 按架构构建 ====================
build_one() {
    local arch="$1"
    local out_name="${pkg_name}-linux-${arch}"
    local stage="$release_dir/${out_name}"

    # 交叉编译需要对应架构的 C 编译器（mattn/go-sqlite3 依赖 CGO）
    local cc_env=""
    if [[ "$arch" != "$(go env GOARCH)" ]]; then
        case "$arch" in
            arm64) cc_env="aarch64-linux-gnu-gcc" ;;
            amd64) cc_env="x86_64-linux-gnu-gcc" ;;
        esac
        if ! command -v "$cc_env" >/dev/null 2>&1; then
            error "交叉编译 ${arch} 需要 ${cc_env}，请先安装对应交叉编译器"
            exit 1
        fi
    fi

    info "构建后端 ${arch}（CGO 静态链接）..."
    rm -rf -- "$stage"
    rm -f -- "$build_dir/${pkg_name}-${arch}"

    (
        cd -- "$root_dir/server"
        if [[ -n "$cc_env" ]]; then
            CGO_ENABLED=1 CC="$cc_env" GOOS=linux GOARCH="$arch" go build -tags "netgo,osusergo" -trimpath \
                -ldflags="-s -w -linkmode external -extldflags \"-static\" \
                  -X main.Version=ly-cloud-${VERSION} \
                  -X ly_console/handler.Version=ly-cloud-${VERSION} \
                  -X ly_console/handler.BuildTime=${BUILD_TIME}" \
                -o "$build_dir/${pkg_name}-${arch}" .
        else
            CGO_ENABLED=1 GOOS=linux GOARCH="$arch" go build -tags "netgo,osusergo" -trimpath \
                -ldflags="-s -w -linkmode external -extldflags \"-static\" \
                  -X main.Version=ly-cloud-${VERSION} \
                  -X ly_console/handler.Version=ly-cloud-${VERSION} \
                  -X ly_console/handler.BuildTime=${BUILD_TIME}" \
                -o "$build_dir/${pkg_name}-${arch}" .
        fi
    )

    # 静态链接校验：ldd 对静态可执行文件会返回 "not a dynamic executable"
    if command -v ldd >/dev/null 2>&1; then
        local ldd_out
        ldd_out="$(ldd "$build_dir/${pkg_name}-${arch}" 2>&1 || true)"
        if ! grep -q "not a dynamic executable" <<<"$ldd_out"; then
            error "构建产物仍为动态链接，未达到静态链接目标: ${arch}"
            echo "$ldd_out" | head -5
            exit 1
        fi
    fi
    success "后端 ${arch} 构建完成（静态链接）"

    # 组装发行目录
    rm -rf -- "$stage"
    mkdir -p -- "$stage"
    install -m 755 "$build_dir/${pkg_name}-${arch}" "$stage/${pkg_name}"
    collect_payload_dir "$stage"

    # 写入版本信息，便于安装脚本与运维识别
    cat > "$stage/VERSION" <<EOF
name=${pkg_name}
version=${VERSION}
arch=${arch}
build_time=${BUILD_TIME}
go_version=$(go version | awk '{print $3}')
linkage=static
EOF

    # 打包
    (
        cd -- "$release_dir"
        tar -czf "${out_name}.tar.gz" "${out_name}/"
    )
    rm -rf -- "$stage"

    local size
    size=$(du -sh "$release_dir/${out_name}.tar.gz" | cut -f1)
    success "产物: release/${out_name}.tar.gz (${size})"
}

# ==================== 主流程 ====================
echo ""
echo -e "${CYAN}╔══════════════════════════════════════════════════╗${NC}"
echo -e "${CYAN}║           ly-cloud 发行包构建                    ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════════════════╝${NC}"
echo "  版本:   ${VERSION}"
echo "  架构:   ${TARGET_ARCH}"
echo "  时间:   ${BUILD_TIME}"
echo ""

case "$TARGET_ARCH" in
    all)   build_one amd64; build_one arm64 ;;
    *)     build_one "$TARGET_ARCH" ;;
esac

echo ""
success "全部构建完成，产物位于 ${release_dir}/"
ls -lh "$release_dir"/*.tar.gz 2>/dev/null | awk '{print "  " $5 "\t" $9}'
