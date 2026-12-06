package service

import (
	"context"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"strings"

	"ly_console/config"
	"ly_console/logger"
	"ly_console/model"
	"ly_console/service/appliance"
	"ly_console/service/imagedownload"
	"ly_console/service/template"
	"ly_console/taskqueue"
	"ly_console/utils"
)

func imageDownloadIdentity(username string) (imagedownload.Identity, error) {
	uid, gid, err := utils.ResolvePlatformUserIDs(username)
	if err != nil || uid <= 0 || gid < 0 || uint64(uid) > math.MaxUint32 || uint64(gid) > math.MaxUint32 {
		return imagedownload.Identity{}, imagedownload.ErrAccount
	}
	return imagedownload.Identity{UID: uint32(uid), GID: uint32(gid)}, nil
}

func imageDownloadJob(username string, request imagedownload.Request) (imagedownload.Job, error) {
	info, err := GetUserStorageInfo(username)
	if err != nil || !info.Initialized || info.Readonly {
		return imagedownload.Job{}, imagedownload.ErrStorage
	}
	if request.MaxBytes <= 0 {
		if info.MaxBytes > 0 {
			remaining := info.MaxBytes - info.UsedBytes
			if remaining <= 0 {
				return imagedownload.Job{}, imagedownload.ErrCapacity
			}
			request.MaxBytes = remaining
		} else {
			_, _, availableKB, err := utils.GetDiskSpace(GetStorageMountPoint())
			if err != nil || availableKB <= 0 {
				return imagedownload.Job{}, imagedownload.ErrCapacity
			}
			request.MaxBytes = availableKB * 1024
		}
	}
	download, err := imagedownload.Parse(request)
	if err != nil {
		return imagedownload.Job{}, err
	}
	filename := download.Filename()
	if err := validateStorageFileSuffix(request.Category, filename); err != nil {
		return imagedownload.Job{}, err
	}
	var administrators int64
	if err := model.DB.Model(&model.User{}).Where("username = ? AND role = ?", username, "admin").Count(&administrators).Error; err != nil || administrators != 1 {
		return imagedownload.Job{}, imagedownload.ErrAccount
	}
	writer, err := imageDownloadIdentity(username)
	if err == imagedownload.ErrAccount {
		_, _, _, createErr := utils.EnsurePlatformLinuxUser(username)
		if createErr != nil {
			return imagedownload.Job{}, imagedownload.ErrAccount
		}
		writer, err = imageDownloadIdentity(username)
	}
	if err != nil {
		return imagedownload.Job{}, err
	}
	if initErr := InitUserStorage(username); initErr != nil {
		logger.App.Warn("远程下载前自动修复用户存储映射失败", "user", username, "error", initErr)
	}
	ownerName, err := utils.ResolveLibvirtQEMUUser()
	if err != nil {
		return imagedownload.Job{}, imagedownload.ErrAccount
	}
	owner, err := imageDownloadIdentity(ownerName)
	if err != nil {
		return imagedownload.Job{}, err
	}
	if err := CheckStorageQuota(username, request.MaxBytes); err != nil {
		return imagedownload.Job{}, imagedownload.ErrCapacity
	}
	return imagedownload.Job{Download: download, Storage: imagedownload.Storage{
		Mount: GetStorageMountPoint(), Directory: userStorageDir(username, request.Category),
		Username: username, Writer: writer, Owner: owner,
	}}, nil
}

func ValidateImageDownload(username string, request imagedownload.Request) error {
	job, err := imageDownloadJob(username, request)
	if err != nil {
		return err
	}
	destination, err := imagedownload.OpenDestination(job.Storage, job.Download)
	if err != nil {
		return err
	}
	return destination.Close()
}

func RegisterImageDownloadTaskHandler() {
	taskqueue.RegisterHandler(model.TaskTypeImageDownload, func(ctx context.Context, task *model.Task, progress func(int, string)) (string, error) {
		var request imagedownload.Request
		if err := json.Unmarshal([]byte(task.Params), &request); err != nil {
			return "", imagedownload.ErrRequest
		}
		job, err := imageDownloadJob(task.CreatedBy, request)
		if err != nil {
			return "", err
		}
		result, err := imagedownload.Execute(ctx, job, progress)
		if err != nil {
			return "", err
		}
		// 下载完成后，无论前端选择的类别如何，只要文件是有效的磁盘镜像格式，
		// 就发布到模板目录，确保在创建 VM 时能看到下载的镜像模板。
		publishDownloadedDiskTemplate(task.CreatedBy, request, result)
		encoded, err := json.Marshal(result)
		return string(encoded), err
	})
}

func publishDownloadedDiskTemplate(username string, request imagedownload.Request, result imagedownload.Result) {
	templateDir := strings.TrimSpace(config.GlobalConfig.TemplateDir)
	if templateDir == "" {
		return
	}
	sourcePath := filepath.Join(userStorageDir(username, request.Category), result.Filename)
	if _, err := os.Stat(sourcePath); err != nil {
		return
	}
	templateName := strings.TrimSuffix(result.Filename, filepath.Ext(result.Filename))
	if templateName == "" {
		return
	}
	publishPath := filepath.Join(templateDir, templateName+".qcow2")

	switch strings.ToLower(filepath.Ext(result.Filename)) {
	case ".ova", ".ovf":
		publishApplianceTemplate(sourcePath, publishPath, templateName, request)
		return
	case ".mf":
		logger.App.Warn("下载镜像未发布为模板：.mf 只是虚拟机包的校验清单，请改用 .ova 或 .ovf 导入", "file", result.Filename)
		return
	}
	// 下载文件的后缀不代表磁盘格式（例如 Ubuntu cloud .img 实际是 qcow2）。
	// qcow2 直接软链接到模板目录；其他 qemu-img 可识别的单磁盘格式（raw/vmdk/vhd/vhdx/vfd 等）
	// 转换为 qcow2 后发布。ova/ovf/mf 等非单磁盘包不在此自动处理。
	info := utils.ExecCommand("qemu-img", "info", "-U", "--output=json", sourcePath)
	if info.Error != nil {
		logger.App.Warn("下载镜像发布失败：无法识别磁盘格式，若为 ova/ovf 请解包后使用其中的磁盘文件", "file", result.Filename, "error", info.Error)
		return
	}
	format := strings.ToLower(strings.TrimSpace(parseDownloadedImageFormat(info.Stdout)))
	if format == "" {
		logger.App.Warn("下载镜像发布失败：无法确定磁盘格式", "file", result.Filename)
		return
	}

	_ = utils.RemoveFileImmutable(publishPath)
	_ = os.Remove(publishPath)
	if format == "qcow2" || format == "" || format == "file" {
		if format == "qcow2" {
			// qcow2 直接做软链接，无需转换
			if err := os.Symlink(sourcePath, publishPath); err != nil {
				logger.App.Warn("下载镜像发布失败：创建模板链接失败", "file", result.Filename, "error", err)
				return
			}
		} else {
			// format 为空或 "file" 表示 qemu-img 无法从 JSON 中解析出具体格式，
			// 尝试不带 -f 参数让 qemu-img 自动检测镜像格式（适用于 qcow2/vmdk/raw 等）。
			convert := utils.ExecCommand("qemu-img", "convert", "-O", "qcow2", sourcePath, publishPath)
			if convert.Error != nil {
				logger.App.Warn("下载镜像发布失败：转换为 qcow2 失败，请确认文件是有效的虚拟机磁盘镜像", "file", result.Filename, "error", convert.Error)
				_ = os.Remove(publishPath)
				return
			}
			_ = os.Chmod(publishPath, 0644)
		}
	} else {
		convert := utils.ExecCommand("qemu-img", "convert", "-f", format, "-O", "qcow2", sourcePath, publishPath)
		if convert.Error != nil {
			logger.App.Warn("下载镜像发布失败：转换为 qcow2 失败", "file", result.Filename, "format", format, "error", convert.Error)
			_ = os.Remove(publishPath)
			return
		}
		_ = os.Chmod(publishPath, 0644)
	}

	meta := &template.TemplateMeta{
		Type:         strings.TrimSpace(request.OSType),
		Arch:         strings.TrimSpace(request.Arch),
		DisplayName:  templateName,
		CloneVisible: true,
	}
	if meta.Type == "" {
		meta.Type = "linux"
	}
	if err := template.SaveDiskTemplateMeta(publishPath, meta); err != nil {
		logger.App.Warn("下载镜像发布失败：保存模板元数据失败", "file", result.Filename, "error", err)
	}
}

func publishApplianceTemplate(sourcePath, publishPath, templateName string, request imagedownload.Request) {
	resolved, err := appliance.ResolveSource(context.Background(), sourcePath, config.GlobalConfig.ApplianceTempDir)
	if err != nil {
		logger.App.Warn("下载镜像发布失败：无法解包虚拟机包", "file", filepath.Base(sourcePath), "error", err)
		return
	}
	defer resolved.Cleanup()
	if len(resolved.DiskPaths) == 0 {
		logger.App.Warn("下载镜像发布失败：虚拟机包中没有磁盘", "file", filepath.Base(sourcePath))
		return
	}
	if len(resolved.DiskPaths) > 1 {
		logger.App.Warn("下载镜像仅发布虚拟机的系统盘，其余磁盘未纳入模板",
			"file", filepath.Base(sourcePath), "disks", len(resolved.DiskPaths))
	}

	systemDisk := resolved.DiskPaths[0]
	info := utils.ExecCommand("qemu-img", "info", "-U", "--output=json", systemDisk)
	if info.Error != nil {
		logger.App.Warn("下载镜像发布失败：无法识别虚拟机包系统盘格式", "file", filepath.Base(systemDisk), "error", info.Error)
		return
	}
	format := strings.ToLower(strings.TrimSpace(parseDownloadedImageFormat(info.Stdout)))
	if format == "" {
		logger.App.Warn("下载镜像发布失败：无法确定虚拟机包系统盘格式", "file", filepath.Base(systemDisk))
		return
	}

	_ = utils.RemoveFileImmutable(publishPath)
	_ = os.Remove(publishPath)
	// 解包目录在 Cleanup 后会被删除，因此必须把系统盘实体转换进模板目录，不能做软链接。
	convert := utils.ExecCommand("qemu-img", "convert", "-f", format, "-O", "qcow2", systemDisk, publishPath)
	if convert.Error != nil {
		logger.App.Warn("下载镜像发布失败：虚拟机包系统盘转换为 qcow2 失败",
			"file", filepath.Base(systemDisk), "format", format, "error", convert.Error)
		_ = os.Remove(publishPath)
		return
	}
	_ = os.Chmod(publishPath, 0644)

	meta := &template.TemplateMeta{
		Type:         firstNonEmptyTrim(request.OSType, resolved.Metadata.OSType, "linux"),
		Arch:         firstNonEmptyTrim(request.Arch, resolved.Metadata.Architecture),
		DisplayName:  templateName,
		CloneVisible: true,
	}
	if err := template.SaveDiskTemplateMeta(publishPath, meta); err != nil {
		logger.App.Warn("下载镜像发布失败：保存模板元数据失败", "file", filepath.Base(sourcePath), "error", err)
	}
}

func firstNonEmptyTrim(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func parseDownloadedImageFormat(infoJSON string) string {
	var info struct {
		Format string `json:"format"`
	}
	if err := json.Unmarshal([]byte(infoJSON), &info); err != nil {
		return ""
	}
	return info.Format
}
