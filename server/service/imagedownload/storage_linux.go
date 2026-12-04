package imagedownload

import (
	"errors"
	"os"
	"strconv"
	"strings"

	"golang.org/x/sys/unix"
)

type Identity struct {
	UID uint32
	GID uint32
}

type Storage struct {
	Mount     string
	Directory string
	Username  string
	Writer    Identity
	Owner     Identity
}

type Destination struct {
	directory *os.File
	projectID uint32
}

func secureOpen(fd int, path string, flags uint64) (int, error) {
	return unix.Openat2(fd, path, &unix.OpenHow{Flags: flags | unix.O_CLOEXEC | unix.O_NOFOLLOW,
		Resolve: unix.RESOLVE_BENEATH | unix.RESOLVE_NO_SYMLINKS | unix.RESOLVE_NO_MAGICLINKS | unix.RESOLVE_NO_XDEV})
}

func OpenDestination(storage Storage, download Download) (*Destination, error) {
	if !Component(storage.Username) || storage.Writer.UID == 0 || os.Geteuid() != 0 ||
		storage.Directory != storage.Mount+"/"+storage.Username+"/"+download.category {
		return nil, ErrStorage
	}
	rootFD, err := unix.Open("/", unix.O_PATH|unix.O_DIRECTORY|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, ErrStorage
	}
	defer unix.Close(rootFD)
	mountFD, err := unix.Openat2(rootFD, strings.TrimPrefix(storage.Mount, "/"), &unix.OpenHow{
		Flags:   unix.O_RDONLY | unix.O_DIRECTORY | unix.O_CLOEXEC | unix.O_NOFOLLOW,
		Resolve: unix.RESOLVE_BENEATH | unix.RESOLVE_NO_SYMLINKS | unix.RESOLVE_NO_MAGICLINKS})
	if err != nil {
		return nil, ErrStorage
	}
	defer unix.Close(mountFD)
	var stat unix.Stat_t
	if err := unix.Fstat(mountFD, &stat); err != nil || stat.Uid != 0 || stat.Mode&0022 != 0 {
		return nil, ErrStorage
	}
	if err := verifyMount(mountFD, storage.Mount); err != nil {
		return nil, err
	}
	for _, category := range []string{"iso", "share", "disk"} {
		fd, openErr := secureOpen(mountFD, storage.Username+"/"+category, unix.O_RDONLY|unix.O_DIRECTORY)
		if openErr != nil {
			return nil, ErrStorage
		}
		attributes, attrErr := projectAttributes(fd)
		closeErr := unix.Close(fd)
		if attrErr != nil || closeErr != nil || attributes.ProjectID != storage.Writer.UID || attributes.Flags&0x200 == 0 {
			return nil, ErrQuota
		}
	}
	fd, err := secureOpen(mountFD, storage.Username+"/"+download.category, unix.O_RDONLY|unix.O_DIRECTORY)
	if err != nil {
		return nil, ErrStorage
	}
	destination := &Destination{directory: os.NewFile(uintptr(fd), "image-destination"), projectID: storage.Writer.UID}
	if err := destination.Check(download); err != nil {
		destination.Close()
		return nil, err
	}
	return destination, nil
}

func verifyMount(fd int, mount string) error {
	var stat unix.Statx_t
	if err := unix.Statx(fd, "", unix.AT_EMPTY_PATH, unix.STATX_MNT_ID, &stat); err != nil || stat.Mask&unix.STATX_MNT_ID == 0 {
		return ErrStorage
	}
	data, err := os.ReadFile("/proc/self/mountinfo")
	if err != nil {
		return ErrStorage
	}
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 10 || fields[0] != strconv.FormatUint(stat.Mnt_id, 10) {
			continue
		}
		separator := -1
		for index, field := range fields {
			if field == "-" {
				separator = index
				break
			}
		}
		if separator < 0 || separator+3 >= len(fields) || fields[4] != mount || fields[3] != "/" || fields[separator+1] != "ext4" {
			return ErrStorage
		}
		if !strings.Contains(","+fields[5]+",", ",rw,") {
			return ErrStorage
		}
		return nil
	}
	return ErrStorage
}

func (destination *Destination) Close() error { return destination.directory.Close() }

func (destination *Destination) Check(download Download) error {
	fd := int(destination.directory.Fd())
	attributes, err := projectAttributes(fd)
	if err != nil || attributes.ProjectID != destination.projectID || attributes.Flags&0x200 == 0 {
		return ErrQuota
	}
	if err := checkCapacity(fd, destination.projectID, download.maxBytes); err != nil {
		return err
	}
	var stat unix.Stat_t
	err = unix.Fstatat(fd, download.filename, &stat, unix.AT_SYMLINK_NOFOLLOW)
	if !errors.Is(err, unix.ENOENT) {
		return ErrPublish
	}
	return nil
}

type staging struct {
	file *os.File
}

func (destination *Destination) createPart() (*staging, error) {
	parentFD := int(destination.directory.Fd())
	fileFD, err := unix.Openat(parentFD, ".", unix.O_TMPFILE|unix.O_RDWR|unix.O_CLOEXEC, 0600)
	if err != nil {
		return nil, ErrStorage
	}
	stage := &staging{file: os.NewFile(uintptr(fileFD), "image-part")}
	attributes, err := projectAttributes(fileFD)
	if err != nil || attributes.ProjectID != destination.projectID {
		return nil, errors.Join(ErrQuota, stage.close())
	}
	return stage, nil
}

func (stage *staging) close() error {
	return stage.file.Close()
}
