package imagedownload

import (
	"encoding/hex"
	"errors"
	"net/netip"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"
)

const MaxJSONBytes = 16 << 10
const MaxSafeBytes int64 = 1<<53 - 1

var (
	ErrRequest  = errors.New("镜像下载参数无效，请检查文件名、类别、大小上限和校验值")
	ErrURL      = errors.New("仅支持不含凭据或片段的 HTTP(S) 最终直链，端口限 80 或 443")
	ErrAddress  = errors.New("下载地址或 DNS 解析包含非公网地址")
	ErrStorage  = errors.New("需要已初始化、可写且符合安全挂载要求的镜像目录")
	ErrQuota    = errors.New("下载需要 ext4 project quota 已启用强制限制，并为当前用户配置正数硬配额")
	ErrCapacity = errors.New("下载上限超过剩余用户配额或文件系统空间")
	ErrTransfer = errors.New("镜像传输失败，请检查最终直链或任务取消状态")
	ErrSize     = errors.New("镜像为空、超过下载上限或传输长度不完整")
	ErrChecksum = errors.New("镜像 SHA256 校验失败")
	ErrPublish  = errors.New("镜像发布失败，目标目录必须可写且不能存在同名文件")
	ErrAccount  = errors.New("需要管理员对应的非 root Linux 用户和有效 QEMU 服务用户，请检查账户初始化")
	ErrWget     = errors.New("需要 root 所有、无特权位且不可被其他用户改写的 /usr/bin/wget")
)

type Request struct {
	URL      string `json:"url"`
	Filename string `json:"filename"`
	Category string `json:"category"`
	MaxBytes int64  `json:"max_bytes,omitempty"`
	Arch     string `json:"arch,omitempty"`
	OSType   string `json:"os_type,omitempty"`
	SHA256   string `json:"sha256,omitempty"`
}

type Download struct {
	source   url.URL
	filename string
	category string
	maxBytes int64
	checksum string
}

func (d Download) Filename() string { return d.filename }

func Component(value string) bool {
	if value == "" || value == "." || len(value) > 255 || !utf8.ValidString(value) ||
		strings.Contains(value, "..") || strings.ContainsAny(value, `/\\`) || strings.TrimSpace(value) != value {
		return false
	}
	for _, char := range value {
		if unicode.IsControl(char) {
			return false
		}
	}
	return true
}

func Parse(req Request) (Download, error) {
	if !Component(req.Filename) || req.MaxBytes < 0 || req.MaxBytes > MaxSafeBytes {
		return Download{}, ErrRequest
	}
	maxBytes := req.MaxBytes
	if maxBytes == 0 {
		maxBytes = MaxSafeBytes
	}
	switch req.Category {
	case "iso", "disk":
	default:
		return Download{}, ErrRequest
	}
	if req.SHA256 != "" {
		decoded, err := hex.DecodeString(req.SHA256)
		if err != nil || len(decoded) != 32 {
			return Download{}, ErrRequest
		}
	}
	source, err := url.Parse(req.URL)
	if err != nil || source == nil || source.User != nil || source.Opaque != "" ||
		source.Hostname() == "" || strings.Contains(req.URL, "#") || strings.Contains(source.Hostname(), "%") {
		return Download{}, ErrURL
	}
	switch source.Scheme {
	case "http", "https":
	default:
		return Download{}, ErrURL
	}
	if port := source.Port(); port != "" && port != "80" && port != "443" {
		return Download{}, ErrURL
	}
	if strings.HasSuffix(source.Host, ":") {
		return Download{}, ErrURL
	}
	if address, err := netip.ParseAddr(source.Hostname()); err == nil && !PublicAddress(address) {
		return Download{}, ErrAddress
	}
	filename := req.Filename
	if !hasKnownSuffix(filename) {
		suffix := suffixFromURL(source.Path)
		if suffix == "" {
			return Download{}, ErrRequest
		}
		filename += suffix
	}
	return Download{source: *source, filename: filename, category: req.Category,
		maxBytes: maxBytes, checksum: strings.ToLower(req.SHA256)}, nil
}

var knownSuffixes = []string{".iso", ".qcow2", ".raw", ".vmdk", ".vhd", ".vhdx", ".img", ".vfd", ".ova", ".ovf", ".mf"}

func hasKnownSuffix(name string) bool {
	lower := strings.ToLower(name)
	for _, suffix := range knownSuffixes {
		if strings.HasSuffix(lower, suffix) {
			return true
		}
	}
	return false
}

func suffixFromURL(path string) string {
	base := path
	if index := strings.LastIndex(base, "/"); index >= 0 {
		base = base[index+1:]
	}
	dot := strings.LastIndex(base, ".")
	if dot <= 0 || dot == len(base)-1 {
		return ""
	}
	ext := base[dot+1:]
	for _, char := range ext {
		if !unicode.IsLetter(char) && !unicode.IsDigit(char) {
			return ""
		}
	}
	return strings.ToLower("." + ext)
}
