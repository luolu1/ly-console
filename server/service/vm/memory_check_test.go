package vm

import (
	"strings"
	"testing"
)

// 回归：模板 ram_mb=2048 换算为 2GB 后，传入 CheckHostMemory 的必须是 2048MB，
// 而不是 2048*1024=2097152MB（后者会误报宿主机内存不足）。
func TestCheckHostMemoryAcceptsTwoGBVM(t *testing.T) {
	const ramGB = 2
	ramMB := ramGB * 1024
	err := CheckHostMemory(ramMB)
	if err != nil && strings.Contains(err.Error(), "宿主机内存不足") {
		t.Fatalf("2GB 虚拟机的内存检查不应失败，实际: %v", err)
	}
}

// 确保错误信息里的“需要”值来自 MB，而不是把 GB 当 MB 放大 1024 倍。
func TestCheckHostMemoryRequiredValueIsMB(t *testing.T) {
	const ramMB = 2048
	if err := CheckHostMemory(ramMB); err != nil {
		if strings.Contains(err.Error(), "宿主机内存不足") {
			if strings.Contains(err.Error(), "2097152") {
				t.Fatalf("需要值疑似把 GB 当成 MB: %v", err)
			}
		}
	}
}
