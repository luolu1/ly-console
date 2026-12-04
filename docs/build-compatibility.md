# 构建产物与兼容性

`build.sh` 只构建一个后端二进制和一个前端目录，不区分 compat/native 变体，也不使用 Zig：

```bash
CGO_ENABLED=1 bash ./build.sh
```

| 产物 | 说明 |
| --- | --- |
| `build/ly-console` | Go 后端二进制，`-trimpath`，注入 `main.Version` 与 `ly_console/handler.Version` |
| `build/web-dist/` | 前端构建产物，由后端同源提供 |

构建前会检查 `node`、`npm`、`go` 是否在 `PATH` 中，任一个缺失即失败退出。

## GLIBC 依赖

产物直接使用构建宿主机的 Go 工具链编译，GLIBC 依赖由该工具链决定，脚本不指定 GLIBC 上限，也不使用 `readelf` 做上限校验。

在目标机上检查实际依赖：

```bash
readelf --version-info -W /opt/ly-console/ly-console \
  | grep -oE 'GLIBC_[0-9.]+' | sort -Vu
```

若目标机 GLIBC 低于构建机，需要在目标机或更低版本的基础镜像中重新构建，而不是依赖构建参数降级。

## 交叉编译

Go 后端本身可用 `GOOS`/`GOARCH` 交叉编译，但本项目包含需要 CGO 的宿主机交互逻辑，默认要求 `CGO_ENABLED=1` 并在目标架构上构建。前端产物与架构无关。
