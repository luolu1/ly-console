package bridge

import (
	"fmt"
	"path/filepath"

	ovspkg "ly_console/service/ovs"
	"ly_console/utils"
)

func writeBridgeRestoreUnit() error {
	ovsServiceName := ovspkg.DetectOpenvswitchServiceName()
	content := fmt.Sprintf(`[Unit]
Description=LY Console managed OVS bridge restore
After=network-online.target %s.service
Wants=network-online.target %s.service

[Service]
Type=oneshot
ExecStart=/bin/bash -c 'RC=0; for f in /etc/ly-console/bridges/*.sh; do [ -e "$f" ] && /bin/bash "$f" || RC=1; done; exit $RC'
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
`, ovsServiceName, ovsServiceName)
	changed, err := HookWriteFileIfChanged("/etc/systemd/system/ly-console-bridges.service", []byte(content), 0644)
	if err != nil {
		return fmt.Errorf("写入桥接网桥 systemd 服务失败: %w", err)
	}
	if changed {
		utils.ExecCommand("systemctl", "daemon-reload")
	}
	ensureSystemdUnitEnabled("ly-console-bridges.service")
	return nil
}

func disableBridgeRestoreUnitIfEmpty() {
	matches, err := filepath.Glob(filepath.Join(bridgeConfigDir, "*.sh"))
	if err != nil || len(matches) > 0 {
		return
	}
	utils.ExecCommand("systemctl", "disable", "--now", "ly-console-bridges.service")
	utils.ExecCommand("systemctl", "reset-failed", "ly-console-bridges.service")
}

func ensureSystemdUnitEnabled(unit string) {
	if result := utils.ExecCommand("systemctl", "is-enabled", "--quiet", unit); result.Error != nil {
		utils.ExecCommand("systemctl", "enable", unit)
	}
}
