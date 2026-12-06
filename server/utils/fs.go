package utils

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// AtomicWriteFile 原子写文件：先写入临时文件，再通过 os.Rename 替换目标文件
// 保证并发安全，避免写入一半时其他进程读到不完整内容
func AtomicWriteFile(path string, content []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return fmt.Errorf("创建目录失败: %w", err)
	}

	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, content, perm); err != nil {
		return fmt.Errorf("写入临时文件失败: %w", err)
	}

	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("重命名临时文件失败: %w", err)
	}

	return nil
}

// linuxUserNamePattern 描述 Linux 允许的登录名（useradd 默认 NAME_REGEX）。
var linuxUserNamePattern = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_-]*$`)

// maxLinuxUserNameLen 是 Linux 用户名（sAMAccountName/utmp 兼容）的安全上限。
const maxLinuxUserNameLen = 32

const nologinShell = "/usr/sbin/nologin"

// LinuxName 把平台用户名确定性地映射为合法 Linux 登录名。
//
// 平台用户名允许邮箱等含 @ . 的形式，而 useradd 会直接拒绝这些字符。
// 映射规则保持幂等：合法的名字原样返回；否则把非法字符折叠为 '_'，
// 若首字符不合法则加 "u" 前缀，并追加短哈希后缀消除折叠后的歧义，
// 保证不同平台用户名不会映射到同一个 Linux 用户。
func LinuxName(username string) string {
	name := strings.TrimSpace(username)
	if name == "" {
		return ""
	}
	if linuxUserNamePattern.MatchString(name) && len(name) <= maxLinuxUserNameLen {
		return name
	}
	var builder strings.Builder
	for _, char := range name {
		switch {
		case char >= 'a' && char <= 'z', char >= 'A' && char <= 'Z',
			char >= '0' && char <= '9', char == '_', char == '-':
			builder.WriteRune(char)
		default:
			builder.WriteByte('_')
		}
	}
	safe := builder.String()
	if safe == "" || !linuxUserNamePattern.MatchString(safe) {
		safe = "u" + safe
	}
	digest := sha256.Sum256([]byte(name))
	suffix := hex.EncodeToString(digest[:3])
	limit := maxLinuxUserNameLen - len(suffix) - 1
	if len(safe) > limit {
		safe = safe[:limit]
	}
	return safe + "_" + suffix
}

// ResolvePlatformUserIDs 解析平台用户名对应的系统 UID/GID。
//
// 优先使用映射后的 Linux 用户；若历史上曾用原始用户名创建过系统用户
// （例如允许 --badname 的旧安装），则回退到原始名字，避免破坏既有环境。
func ResolvePlatformUserIDs(username string) (uid, gid int, err error) {
	linuxName := LinuxName(username)
	if linuxName == "" {
		return 0, 0, fmt.Errorf("用户名为空")
	}
	if uid, gid, err = GetUserIDs(linuxName, ""); err == nil {
		return uid, gid, nil
	}
	if linuxName != username {
		if uid, gid, legacyErr := GetUserIDs(username, ""); legacyErr == nil {
			return uid, gid, nil
		}
	}
	return 0, 0, fmt.Errorf("查找用户 %s（Linux 名 %s）失败: %w", username, linuxName, err)
}

// userAddArgs 生成创建平台系统用户的 useradd 参数。
// 优先复用同名主组（很多发行版预置 admin 等系统组，重复建组会导致 useradd 退出码 9）；
// 否则用 -U 显式创建同名用户组，行为不随 login.defs 的 USERGROUPS_ENAB 漂移。
func userAddArgs(linuxName string) []string {
	if _, err := user.LookupGroup(linuxName); err == nil {
		return []string{"-m", "-g", linuxName, "-s", nologinShell, linuxName}
	}
	return []string{"-m", "-U", "-s", nologinShell, linuxName}
}

// createLinuxUser 创建 Linux 账号；组在检查与执行之间被创建（竞争）导致失败时用 -g 重试一次。
func createLinuxUser(linuxName string) error {
	if output, err := exec.Command("useradd", userAddArgs(linuxName)...).CombinedOutput(); err == nil {
		return nil
	} else {
		if _, gerr := user.LookupGroup(linuxName); gerr != nil {
			return fmt.Errorf("%s", strings.TrimSpace(string(output)))
		}
		output2, err2 := exec.Command("useradd", "-m", "-g", linuxName, "-s", nologinShell, linuxName).CombinedOutput()
		if err2 != nil {
			return fmt.Errorf("%s", strings.TrimSpace(string(output2)))
		}
		return nil
	}
}

// EnsurePlatformLinuxUser 保证平台用户名有一个可用的 Linux 账号，返回其 Linux 名与 UID/GID。
//
// 平台允许用户名含 @ 等字符，但 useradd 会拒绝，因此实际创建的是 LinuxName 映射名。
func EnsurePlatformLinuxUser(username string) (string, int, int, error) {
	linuxName := LinuxName(username)
	if linuxName == "" {
		return "", 0, 0, fmt.Errorf("用户名为空")
	}
	if uid, gid, err := ResolvePlatformUserIDs(username); err == nil {
		return linuxName, uid, gid, nil
	}
	if err := createLinuxUser(linuxName); err != nil {
		if uid, gid, lookupErr := ResolvePlatformUserIDs(username); lookupErr == nil {
			return linuxName, uid, gid, nil
		}
		return "", 0, 0, fmt.Errorf("创建系统用户 %s 失败: %w", linuxName, err)
	}
	uid, gid, err := ResolvePlatformUserIDs(username)
	if err != nil {
		return "", 0, 0, err
	}
	return linuxName, uid, gid, nil
}

// GetUserIDs 查询系统用户的 UID 和组的 GID
// 如果 groupname 为空，则使用用户的主组 GID
func GetUserIDs(username, groupname string) (uid, gid int, err error) {
	u, err := user.Lookup(username)
	if err != nil {
		return 0, 0, fmt.Errorf("查找用户 %s 失败: %w", username, err)
	}

	uid, err = strconv.Atoi(u.Uid)
	if err != nil {
		return 0, 0, fmt.Errorf("解析 UID 失败: %w", err)
	}

	if groupname != "" {
		g, err := user.LookupGroup(groupname)
		if err != nil {
			return 0, 0, fmt.Errorf("查找组 %s 失败: %w", groupname, err)
		}
		gid, err = strconv.Atoi(g.Gid)
		if err != nil {
			return 0, 0, fmt.Errorf("解析 GID 失败: %w", err)
		}
	} else {
		gid, err = strconv.Atoi(u.Gid)
		if err != nil {
			return 0, 0, fmt.Errorf("解析主组 GID 失败: %w", err)
		}
	}

	return uid, gid, nil
}

// FileExists 使用 Go 原生 os.Stat 检查文件是否存在（非目录）
func FileExists(path string) bool {
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	return !info.IsDir()
}

// FileReadable 检查文件是否存在且可读
func FileReadable(path string) bool {
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	if info.IsDir() {
		return false
	}
	// 尝试打开文件验证可读性
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	f.Close()
	return true
}

var libvirtQEMUOwnershipCandidates = [][2]string{
	{"libvirt-qemu", "kvm"},
	{"libvirt-qemu", ""},             // 使用 libvirt-qemu 的主组
	{"libvirt-qemu", "libvirt-qemu"}, // Debian/Ubuntu 系列显式指定
	{"qemu", "qemu"},
}

// ResolveLibvirtQEMUUser 返回当前系统实际使用的 QEMU/libvirt 服务账号。
func ResolveLibvirtQEMUUser() (string, error) {
	var lookupErrors []string
	for _, candidate := range libvirtQEMUOwnershipCandidates {
		if _, _, err := GetUserIDs(candidate[0], candidate[1]); err == nil {
			return candidate[0], nil
		} else {
			lookupErrors = append(lookupErrors, err.Error())
		}
	}
	return "", fmt.Errorf("查找 QEMU/libvirt 服务账号失败: %s", strings.Join(lookupErrors, "; "))
}

// ChownLibvirtQEMU 尝试按优先级将文件 chown 为 QEMU/libvirt 进程用户/组
// 兼容不同发行版的用户/组命名差异：
//  1. libvirt-qemu:kvm       — RH/Fedora 系列
//  2. libvirt-qemu:<主组>     — libvirt-qemu 用户的主组（Debian/Ubuntu 通常为 libvirt-qemu）
//  3. libvirt-qemu:libvirt-qemu — 显式指定（兼容 ARM/Debian 系列）
//  4. qemu:qemu              — 通用回退
//
// 返回错误仅当所有尝试都失败时
func ChownLibvirtQEMU(path string) error {
	currentUID, currentGID, ownerKnown := GetFileOwnerIDs(path)
	resolvedOwners := make(map[string]bool)
	var lookupErrors []string
	var chownErrors []string
	for _, c := range libvirtQEMUOwnershipCandidates {
		uid, gid, err := GetUserIDs(c[0], c[1])
		if err != nil {
			lookupErrors = append(lookupErrors, err.Error())
			continue
		}

		ownerKey := fmt.Sprintf("%d:%d", uid, gid)
		if resolvedOwners[ownerKey] {
			continue
		}
		resolvedOwners[ownerKey] = true

		// 模板文件通常带有不可变属性。属主已经正确时直接返回，避免重复 chown
		// 被内核拒绝后产生误导性告警。
		if ownerKnown && currentUID == uid && currentGID == gid {
			return nil
		}
		if err := os.Chown(path, uid, gid); err != nil {
			chownErrors = append(chownErrors, fmt.Sprintf("目标 %s:%s（%d:%d）: %v", c[0], c[1], uid, gid, err))
			continue
		}
		return nil
	}

	if len(chownErrors) > 0 {
		return fmt.Errorf("chown %s 失败: %s", path, strings.Join(chownErrors, "; "))
	}
	return fmt.Errorf("chown %s 失败: 未找到可用的 QEMU/libvirt 服务账号: %s", path, strings.Join(lookupErrors, "; "))
}

// SetFileImmutable 对文件设置 Linux 不可变属性 (chattr +i)
// 设置后文件不可被修改、删除、重命名，即使 root 也无法直接操作
func SetFileImmutable(path string) error {
	result := ExecCommand("chattr", "+i", path)
	if result.Error != nil {
		return fmt.Errorf("设置文件不可变属性失败 %s: %s", path, result.Stderr)
	}
	return nil
}

// RemoveFileImmutable 移除文件的 Linux 不可变属性 (chattr -i)
func RemoveFileImmutable(path string) error {
	// 文件不存在时无需移除不可变属性，直接返回
	if !FileExists(path) {
		return nil
	}
	// 使用 Quiet 变体：chattr 可能因文件系统不支持等原因失败，不应打印 ERROR
	result := ExecCommandQuiet("chattr", "-i", path)
	if result.Error != nil {
		// 如果文件已经不可变或 chattr 不可用，不视为错误
		return nil
	}
	return nil
}

// IsFileImmutable 检查文件是否设置了不可变属性
func IsFileImmutable(path string) bool {
	result := ExecCommand("lsattr", path)
	if result.Error != nil {
		return false
	}
	// lsattr 输出格式: "----i---------e------- /path/to/file"
	// i 表示 immutable
	return strings.Contains(result.Stdout, "-i-") || strings.Contains(result.Stdout, "----i")
}

// ==================== 大文件上传落盘模式 ====================

// largeUploadDiskMode 标记当前是否启用了大文件上传落盘模式
// 当 /tmp 为 tmpfs 且空间有限时，Go multipart 解析的临时目录会被重定向到磁盘
var largeUploadDiskMode bool

// SetLargeUploadDiskMode 设置大文件上传落盘模式标记
func SetLargeUploadDiskMode(v bool) {
	largeUploadDiskMode = v
}

// IsLargeUploadDiskMode 返回当前是否处于大文件上传落盘模式
func IsLargeUploadDiskMode() bool {
	return largeUploadDiskMode
}
