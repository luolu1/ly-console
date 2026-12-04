package imagedownload

import (
	"math"
	"unsafe"

	"golang.org/x/sys/unix"
)

type fsAttributes struct {
	Flags         uint32
	ExtentSize    uint32
	Extents       uint32
	ProjectID     uint32
	CowExtentSize uint32
	Padding       [8]byte
}

type quotaFileState struct {
	Inode   uint64
	Blocks  uint64
	Extents uint32
	Padding uint32
}

type quotaState struct {
	Version          int8
	Padding1         uint8
	Flags            uint16
	Incore           uint32
	User             quotaFileState
	Group            quotaFileState
	Project          quotaFileState
	BlockTime        int32
	InodeTime        int32
	RealtimeTime     int32
	BlockWarnings    uint16
	InodeWarnings    uint16
	RealtimeWarnings uint16
	Padding3         uint16
	Padding4         uint32
	Padding2         [7]uint64
}

type quotaBlocks struct {
	Hard      uint64
	Soft      uint64
	Space     uint64
	InodeHard uint64
	InodeSoft uint64
	Inodes    uint64
	BlockTime uint64
	InodeTime uint64
	Valid     uint32
	Padding   uint32
}

func projectAttributes(fd int) (fsAttributes, error) {
	var attributes fsAttributes
	_, _, errno := unix.Syscall(unix.SYS_IOCTL, uintptr(fd), 0x801c581f, uintptr(unsafe.Pointer(&attributes)))
	if errno != 0 {
		return attributes, ErrQuota
	}
	return attributes, nil
}

func checkCapacity(fd int, projectID uint32, maximum int64) error {
	state := quotaState{Version: 1}
	_, _, errno := unix.Syscall6(unix.SYS_QUOTACTL_FD, uintptr(fd), (0x5808<<8)|2, 0,
		uintptr(unsafe.Pointer(&state)), 0, 0)
	if errno != 0 || state.Version != 1 || state.Flags&0x30 != 0x30 {
		return ErrQuota
	}
	var blocks quotaBlocks
	_, _, errno = unix.Syscall6(unix.SYS_QUOTACTL_FD, uintptr(fd), (0x800007<<8)|2,
		uintptr(projectID), uintptr(unsafe.Pointer(&blocks)), 0, 0)
	if errno != 0 || blocks.Valid&3 != 3 || blocks.Hard > math.MaxInt64/1024 {
		return ErrQuota
	}
	if blocks.Hard > 0 {
		limit := blocks.Hard * 1024
		if blocks.Space >= limit || uint64(maximum) > limit-blocks.Space {
			return ErrCapacity
		}
	}
	var filesystem unix.Statfs_t
	if err := unix.Fstatfs(fd, &filesystem); err != nil || filesystem.Flags&unix.ST_RDONLY != 0 || filesystem.Bsize <= 0 {
		return ErrStorage
	}
	blockSize := uint64(filesystem.Bsize)
	neededBlocks := uint64(maximum) / blockSize
	if uint64(maximum)%blockSize != 0 {
		neededBlocks++
	}
	if neededBlocks > filesystem.Bavail {
		return ErrCapacity
	}
	return nil
}
