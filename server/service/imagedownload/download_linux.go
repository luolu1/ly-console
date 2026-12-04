package imagedownload

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"

	"golang.org/x/sys/unix"
)

type Job struct {
	Download Download
	Storage  Storage
}

type Result struct {
	Filename string `json:"filename"`
	Category string `json:"category"`
	Bytes    int64  `json:"bytes"`
	SHA256   string `json:"sha256"`
}

func Execute(ctx context.Context, job Job, progress func(int, string)) (result Result, failure error) {
	if err := ctx.Err(); err != nil {
		return result, err
	}
	destination, err := OpenDestination(job.Storage, job.Download)
	if err != nil {
		return result, err
	}
	defer func() { failure = errors.Join(failure, destination.Close()) }()
	progress(1, "正在检查镜像目录和配额")
	stage, err := destination.createPart()
	if err != nil {
		return result, err
	}
	defer func() { failure = errors.Join(failure, stage.close()) }()
	if err := stage.file.Chown(int(job.Storage.Writer.UID), int(job.Storage.Writer.GID)); err != nil {
		return result, ErrAccount
	}
	// The child writes directly to this inode; root never copies image data into it.
	bytes, err := job.receiveImage(ctx, fileSink{file: stage.file, progress: progress})
	if err != nil {
		return result, err
	}
	stat, err := stage.file.Stat()
	if err != nil || bytes <= 0 || stat.Size() != bytes || bytes > job.Download.maxBytes {
		return result, ErrSize
	}
	progress(92, "正在校验镜像")
	if _, err := stage.file.Seek(0, io.SeekStart); err != nil {
		return result, ErrChecksum
	}
	digest := sha256.New()
	if _, err := io.Copy(digest, stage.file); err != nil {
		return result, ErrChecksum
	}
	checksum := hex.EncodeToString(digest.Sum(nil))
	if job.Download.checksum != "" && checksum != job.Download.checksum {
		return result, ErrChecksum
	}
	if err := ctx.Err(); err != nil {
		return result, err
	}
	if err := stage.file.Sync(); err != nil {
		return result, ErrPublish
	}
	if err := stage.file.Chown(int(job.Storage.Owner.UID), int(job.Storage.Owner.GID)); err != nil {
		return result, ErrAccount
	}
	if err := stage.file.Chmod(0644); err != nil {
		return result, ErrStorage
	}
	if err := unix.Linkat(int(stage.file.Fd()), "", int(destination.directory.Fd()), job.Download.filename, unix.AT_EMPTY_PATH); err != nil {
		return result, ErrPublish
	}
	progress(100, "镜像下载及校验完成")
	return Result{Filename: job.Download.filename, Category: job.Download.category, Bytes: bytes, SHA256: checksum}, nil
}
