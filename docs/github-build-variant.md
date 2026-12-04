# 构建方式

当前仓库没有内置 GitHub Actions 工作流，也只有一个构建入口：

```bash
CGO_ENABLED=1 bash ./build.sh
```

`build.sh` 不接受 `--variant`、`--compat-glibc` 等参数；传入未知参数不会被处理。它固定产出：

| 产物 | 说明 |
| --- | --- |
| `build/ly-console` | Go 后端二进制 |
| `build/web-dist/` | 前端产物 |

## 在 CI 中使用

若需要在自己的流水线中构建，直接调用 `build.sh`，并确保 `node`、`npm`、`go` 在 `PATH` 中、`CGO_ENABLED=1`。产物位于 `build/`，部署时拷贝 `build/ly-console` 与 `build/web-dist/` 到安装目录即可。

不同架构需在对应架构的运行器或容器中构建，前端产物与架构无关。
