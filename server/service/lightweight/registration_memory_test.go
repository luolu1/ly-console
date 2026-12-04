package lightweight

import "testing"

func TestMemoryMBToGB(t *testing.T) {
	cases := []struct {
		name     string
		memoryMB int
		want     int
	}{
		{"zero", 0, 0},
		{"negative", -1024, 0},
		{"tpl 2048MB is 2GB", 2048, 2},
		{"exact 1024MB", 1024, 1},
		{"4096MB", 4096, 4},
		{"1536MB rounds up to 2GB", 1536, 2},
		{"512MB rounds up to 1GB", 512, 1},
		{"2047MB rounds up to 2GB", 2047, 2},
		{"8192MB", 8192, 8},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := memoryMBToGB(tc.memoryMB); got != tc.want {
				t.Fatalf("memoryMBToGB(%d) = %d, want %d", tc.memoryMB, got, tc.want)
			}
		})
	}
}

// 模板 ram_mb=2048 必须换算成 2 GB，而不是当作 2048 GB 传给克隆层。
func TestMemoryMBToGBRegressesTemplateRAM(t *testing.T) {
	if got := memoryMBToGB(2048); got != 2 {
		t.Fatalf("模板 2048MB 应换算为 2GB，得到 %dGB", got)
	}
}
