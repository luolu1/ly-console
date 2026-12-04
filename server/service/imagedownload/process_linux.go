package imagedownload

import (
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

type fileSink struct {
	file     *os.File
	progress func(int, string)
}

func trustedWget() (string, error) {
	for _, path := range []string{"/usr", "/usr/bin", "/usr/bin/wget"} {
		var stat unix.Stat_t
		if err := unix.Lstat(path, &stat); err != nil || stat.Uid != 0 || stat.Mode&0022 != 0 ||
			stat.Mode&unix.S_IFMT == unix.S_IFLNK || stat.Mode&06000 != 0 {
			return "", ErrWget
		}
	}
	var stat unix.Stat_t
	if err := unix.Stat("/usr/bin/wget", &stat); err != nil || stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0111 == 0 {
		return "", ErrWget
	}
	n, err := unix.Getxattr("/usr/bin/wget", "security.capability", nil)
	if n > 0 || (err != nil && !errors.Is(err, unix.ENODATA) && !errors.Is(err, unix.ENOTSUP)) {
		return "", ErrWget
	}
	return "/usr/bin/wget", nil
}

func (job Job) command(ctx context.Context, sink fileSink, relayURL string) (*exec.Cmd, error) {
	wget, err := trustedWget()
	if err != nil {
		return nil, err
	}
	command := exec.CommandContext(ctx, wget, "--no-config", "--no-proxy", "--max-redirect=0", "--tries=1",
		"--timeout=0", "--output-document=-", "--input-file=-", "--")
	command.Env = []string{"PATH=/usr/bin:/bin", "HOME=/nonexistent", "LANG=C", "LC_ALL=C"}
	command.Dir = "/"
	command.Stdout = sink.file
	command.Stdin = strings.NewReader(relayURL + "\n")
	command.Stderr = io.Discard
	command.SysProcAttr = &syscall.SysProcAttr{Credential: &syscall.Credential{
		Uid: job.Storage.Writer.UID, Gid: job.Storage.Writer.GID, Groups: []uint32{},
	}}
	return command, nil
}

func (job Job) receiveImage(ctx context.Context, sink fileSink) (int64, error) {
	runContext, cancel := context.WithCancel(ctx)
	defer cancel()
	response, err := job.Download.fetch(runContext)
	if err != nil {
		return 0, err
	}
	transfer, err := startRelay(runContext, remoteStream{response: response, maximum: job.Download.maxBytes, progress: sink.progress})
	if err != nil {
		cancel()
		return 0, errors.Join(err, response.Body.Close())
	}
	command, err := job.command(runContext, sink, transfer.url)
	if err != nil {
		cancel()
		return 0, errors.Join(err, response.Body.Close(), transfer.close())
	}
	sink.progress(5, "正在下载镜像")
	runErr := command.Run()
	cancel()
	bodyErr := response.Body.Close()
	relayErr := transfer.close()
	var result relayResult
	if transfer.claimed.Load() {
		result = <-transfer.result
	} else {
		result.err = ErrTransfer
	}
	if ctx.Err() != nil {
		return result.bytes, ctx.Err()
	}
	if runErr != nil || bodyErr != nil || relayErr != nil {
		return result.bytes, ErrTransfer
	}
	return result.bytes, result.err
}
