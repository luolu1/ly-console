/**
 * 创建虚拟机向导（全屏弹窗）
 * 左侧步骤导航 + 中间分区表单 + 底部导航按钮，最后一步确认信息并提交。
 * 表单状态 / 校验 / 联动全部来自 features/vm-form 共享模块，
 * 与详情页编辑表单（EditVmForm）共用同一套规则。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Modal, Steps, Toast, Input, Spin } from '@douyinfe/semi-ui'
import {
  IconBolt,
  IconCheckList,
  IconServer,
  IconDisc,
  IconGlobe,
  IconInfoCircle,
  IconPuzzle,
  IconSetting,
} from '@douyinfe/semi-icons'
import { DiskIcon } from './icons'
import { useUserStore } from '@/stores/user'
import { ROLES } from '@/config/constants'
import { adminImportDisk, batchCloneVm, cloneVm, createVm } from '@/api/vm'
import { importAppliance, importVM, selfCreateVm } from '@/api/storage'
import { selfCloneVm } from '@/api/user'
import { checkPasswordBreachAsync } from '@/utils/validate'
import { resolveTemplateMinDiskSize } from '@/views/vm/utils'
import { VmFormProvider } from './scope'
import { useVmForm } from './useVmForm'
import { useVmFormOptions } from './useVmFormOptions'
import { collectMissingRequired, validateCreateStep, type ValidateContext } from './validators'
import {
  buildBatchClonePayload,
  buildClonePayload,
  buildCreatePayload,
  buildImportPayload,
  buildCPUAffinityPayload,
} from './payload'
import type { RegistrationContext, VmCreateMode } from './types'
import CreateModeSection from './sections/CreateModeSection'
import BasicInfoSection from './sections/BasicInfoSection'
import TemplateSection from './sections/TemplateSection'
import CpuMemorySection from './sections/CpuMemorySection'
import VirtEngineSection from './sections/VirtEngineSection'
import StoragePoolSection from './sections/StoragePoolSection'
import IsoStorageSection from './sections/IsoStorageSection'
import SystemDiskSection from './sections/SystemDiskSection'
import ExtraDiskSection from './sections/ExtraDiskSection'
import NicSection from './sections/NicSection'
import TrafficBandwidthSection from './sections/TrafficBandwidthSection'
import SnapshotQuotaSection from './sections/SnapshotQuotaSection'
import BootOrderSection from './sections/BootOrderSection'
import SystemBehaviorSection from './sections/SystemBehaviorSection'
import AdvancedSection from './sections/AdvancedSection'
import PassthroughSection from './sections/PassthroughSection'
import ConfirmSection from './sections/ConfirmSection'
import ConfigurationTemplateSection from './sections/ConfigurationTemplateSection'
import ImportStorageSection from './sections/ImportStorageSection'
import './vm-form.css'

/** 轻量云登记草稿（用户管理页登记服务器时回传） */
export interface RegistrationDraft {
  vm_name: string
  template: string
  template_type: string
  clone_mode: string
  quota_template_id?: number
  vcpu: number
  ram: number
  disk_size: number
  hostname: string
  autostart: boolean
  freeze: boolean
  apic: boolean
  pae: boolean
  rtc_offset: string
  rtc_startdate: string
  guest_agent: unknown
  smbios1: unknown
  disk_bus: string
  video_model: string
  cpu_topology_mode: string
  cpu_limit_percent?: number
  cpu_affinity?: string
  first_boot_reboot_mode: string
  nic_model: string
  storage_pool_id: string
  extra_disks: unknown
  preserve_fnos_device_id: boolean
  fnos_device_id: string
  traffic_mode: string
  traffic_down_gb: number
  traffic_up_gb: number
  traffic_total_gb: number
  bandwidth_down_mbps: number
  bandwidth_up_mbps: number
  max_port_forwards: number
  max_snapshots: number
  max_runtime_hours: number
  expire_at: string | null
}

interface CreateVmWizardProps {
  visible: boolean
  onClose: () => void
  onSuccess: () => void
  /** 初始创建方式（默认 iso） */
  initialMode?: VmCreateMode
  /** 轻量云登记模式（用户管理页使用，本轮列表页不启用） */
  registration?: RegistrationContext
  onDraft?: (draft: RegistrationDraft) => void
  /** 拦截提交（用于配置模板创建） */
  interceptSubmit?: boolean
  /** 拦截提交时的回调 */
  onCreated?: (payload: any, formState: any) => Promise<void>
  /** 配置模板模式 */
  isTemplateMode?: boolean
  /** 模板信息 */
  templateInfo?: {
    name: string
    displayName: string
    description: string
    setDisplayName: (v: string) => void
    setDescription: (v: string) => void
  }
  /** 编辑模式（用于区分创建/编辑） */
  isEditMode?: boolean
  /** 初始表单状态（编辑时恢复） */
  initialFormState?: any
}

interface StepDef {
  name: string
  title: string
  icon: React.ReactNode
}

export default function CreateVmWizard({
  visible,
  onClose,
  onSuccess,
  initialMode = 'iso',
  registration,
  onDraft,
  interceptSubmit = false,
  onCreated,
  isTemplateMode = false,
  templateInfo,
  isEditMode = false,
  initialFormState,
}: CreateVmWizardProps) {
  const role = useUserStore((s) => s.role)
  const isAdmin = role === ROLES.admin

  const reg: RegistrationContext = registration || {
    enabled: false,
    dedicated_vpc_switch_id: 0,
    dedicated_vpc_label: '',
  }
  const options = useVmFormOptions({ isAdmin })
  const form = useVmForm({ isEdit: false, isAdmin, registration: reg, hostArch: options.hostArch })
  const [step, setStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [ready, setReady] = useState(false)
  const [initializationError, setInitializationError] = useState('')
  const opening = useRef(0)
  const submission = useRef(false)

  // ==================== 打开初始化 ====================
  useEffect(() => {
    const generation = ++opening.current
    setReady(false)
    setInitializationError('')
    if (!visible) return
    setStep(0)
    setSubmitting(false)
    void (async () => {
      try {
      const base = await options.ensureBaseLoaded()
      if (generation !== opening.current) return
      
      form.resetForCreate({
        createMode: isEditMode ? 'template' : reg.enabled ? 'template' : initialMode,
        hostArch: base.hostArch,
        spiceDefault: base.spiceDefault,
        registration: isEditMode ? false : reg.enabled,
      })
      
      const targets = await options.loadStorageTargets()
      if (generation !== opening.current) return
      const defaultTarget = targets.find((t) => t.is_default)
      if (defaultTarget && !isEditMode) form.setField('storage_pool_id', defaultTarget.id)
      if (reg.enabled) {
        form.setField('switch_id', reg.dedicated_vpc_switch_id || null)
      } else {
        const { groups } = await options.loadVPCOptions()
        if (generation !== opening.current) return
        if (!isEditMode) {
          const defaultGroup = groups.find((g) => g.is_default)
          form.setField('security_group_id', defaultGroup?.id || groups[0]?.id || null)
        }
      }
      // 始终加载模板列表，确保创建页面的模板下拉框始终可见
      await options.loadTemplates(true)
      if (generation !== opening.current) return
      if ((initialMode === 'import' || initialMode === 'appliance') && !reg.enabled) void options.loadDiskFiles()
      if (generation !== opening.current) return

      if (isEditMode && initialFormState && Object.keys(initialFormState).length > 0) {
        form.patch(
          Object.fromEntries(
            Object.entries(initialFormState).filter(([, value]) => value !== undefined && value !== null),
          ),
        )
      }
      setReady(true)
      } catch (error) {
        if (!(error instanceof Error)) throw error
        if (generation === opening.current) setInitializationError(`创建配置读取失败：${error.message}。请关闭向导后重试。`)
      }
    })()
    return () => { opening.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  // ==================== 步骤定义 ====================
  const steps = useMemo<StepDef[]>(() => {
    const templateInfoStep = isTemplateMode
      ? [{ name: 'template-info', title: '模板信息', icon: <IconInfoCircle /> }]
      : []

    if (reg.enabled) {
      return [
        ...templateInfoStep,
        { name: 'basic', title: '基础信息', icon: <IconInfoCircle /> },
        { name: 'configuration', title: '配置模板', icon: <IconServer /> },
        { name: 'advanced', title: '高级选项', icon: <IconBolt /> },
        { name: 'confirm', title: '确认信息', icon: <IconCheckList /> },
      ]
    }

    if (isTemplateMode) {
      return [
        ...templateInfoStep,
        { name: 'hardware', title: '硬件规格', icon: <IconServer /> },
        { name: 'storage', title: '存储介质', icon: <DiskIcon /> },
        { name: 'network', title: '网络设置', icon: <IconGlobe /> },
        { name: 'security', title: '系统配置', icon: <IconSetting /> },
        ...(isAdmin ? [{ name: 'passthrough', title: '硬件直通', icon: <IconPuzzle /> }] : []),
        { name: 'confirm', title: '确认信息', icon: <IconCheckList /> },
      ]
    }

    return [
      { name: 'mode', title: '创建方式', icon: <IconDisc /> },
      { name: 'basic', title: '基础信息', icon: <IconInfoCircle /> },
      ...(isAdmin ? [{ name: 'configuration', title: '配置模板', icon: <IconServer /> }] : []),
      { name: 'advanced', title: '高级选项', icon: <IconBolt /> },
      { name: 'confirm', title: '确认信息', icon: <IconCheckList /> },
    ]
  }, [reg.enabled, isAdmin, isTemplateMode])

  const maxStep = steps.length - 1
  const currentStepName = steps[step]?.name

  // ==================== 校验上下文 ====================
  const validateCtx: ValidateContext = useMemo(() => {
    const selectedTemplate = options.templates.find((tpl) => tpl.name === form.form.template) || null
    return {
      isAdmin,
      hostArch: options.hostArch,
      isTemplateMode: form.isTemplateSourceMode,
      isWindowsTemplate: form.isWindowsTemplate,
      isFnOSTemplate: form.isFnOSTemplate,
      isOpenWrtTemplate: form.isOpenWrtTemplate,
      isNoInitTemplate: selectedTemplate?.cloud_init_mode === 'none',
      disableSystemInit: form.disableSystemInit,
      registrationMode: reg.enabled,
      templateMinDiskSize: resolveTemplateMinDiskSize(selectedTemplate),
      requireConfigurationTemplate: isAdmin && !isTemplateMode && !reg.enabled && (form.form.create_mode === 'iso' || form.form.create_mode === 'import'),
      configurationTemplateSelected: options.configurationTemplates.some((template) => template.id === form.configurationTemplate?.id),
      isoMinDiskSize: form.form.create_mode === 'iso' ? form.imageMinDiskSize : 0,
      templateMetadataReady: form.templateMetadataReady,
      configurationAuthoring: isTemplateMode,
      isEditMode,
    }
  }, [isAdmin, form, options.templates, options.configurationTemplates, options.hostArch, reg.enabled, isTemplateMode, isEditMode])

  const missing = useMemo(() => collectMissingRequired(form.form, validateCtx), [form.form, validateCtx])
  const submitDisabledReason =
    missing.length > 0 ? `以下必填项未完成：${missing.join('、')}` : ''

  // ==================== 步骤导航 ====================
  const goNext = () => {
    if (!ready || submitting) return
    if (currentStepName === 'template-info' && templateInfo && (!templateInfo.name.trim() || !templateInfo.displayName.trim())) {
      Toast.warning('请填写模板标识和模板名称')
      return
    }
    const err = validateCreateStep(currentStepName, form.form, validateCtx)
    if (err) {
      Toast.warning({ content: err, duration: 3 })
      return
    }
    setStep((s) => Math.min(s + 1, maxStep))
  }

  const goPrev = () => setStep((s) => Math.max(s - 1, 0))

  const handleSelectMode = (mode: VmCreateMode) => {
    if (!ready || submitting) return
    const selectedTemplate = options.templates.find((t) => t.name === form.form.template) || null
    form.onCreateModeChange(mode, selectedTemplate)
    if (mode === 'template') void options.loadTemplates(true)
    if (mode === 'import') void options.loadDiskFiles()
    setStep((s) => Math.min(s + 1, maxStep))
  }

  // ==================== 提交 ====================
  const submitCurrentForm = async (generation: number) => {
    if (missing.length > 0) {
      Toast.warning({ content: submitDisabledReason, duration: 3 })
      return
    }
    // CPU 亲和性格式校验
    const affinity = buildCPUAffinityPayload(form.form, isAdmin)
    if (affinity === null) {
      Toast.warning('CPU 亲和性格式不正确，请使用数字、逗号、空格或连字符（如 0,2,4 或 0-3）')
      return
    }
    // 密码泄露检测（HIBP）
    if (form.form.import_password) {
      const breach = await checkPasswordBreachAsync(form.form.import_password)
      if (generation !== opening.current) return
      if (breach.enabled && breach.breached) {
        Toast.error('该密码已在已知泄露数据库中发现，请更换为更安全的密码')
        return
      }
    }

    const f = form.form
    
    if (interceptSubmit && onCreated) {
      setSubmitting(true)
      try {
        const quotaContext = {
          quotaTemplateId: form.configurationTemplate?.id || 0,
          activationMonths: f.activation_months || 0,
        }
        const payload = f.create_mode === 'template' 
          ? buildClonePayload(f, {
              isAdmin,
              hostCores: options.hostCores,
              isWindowsTemplate: form.isWindowsTemplate,
              isOpenWrtTemplate: form.isOpenWrtTemplate,
              shouldPreserveFnosDeviceId: form.shouldPreserveFnosDeviceId,
              customFnosDeviceId: form.hasCustomFnosDeviceId ? form.normalizedFnosDeviceId : '',
              ...quotaContext,
            })
          : buildCreatePayload(f, { isAdmin, hostCores: options.hostCores, ...quotaContext })
        
        await onCreated(payload, { ...f, quota_template_id: quotaContext.quotaTemplateId })
        if (generation !== opening.current) return
        setSubmitting(false)
        onClose()
      } catch (error) {
        if (!(error instanceof Error)) throw error
        if (generation === opening.current) setSubmitting(false)
      }
      return
    }
    
    setSubmitting(true)
    try {
      if (f.create_mode === 'appliance') {
        const base = buildImportPayload(f, { isAdmin, hostCores: options.hostCores })
        await importAppliance(
          {
            ...base,
            appliance_file: f.appliance_file || undefined,
            appliance_path: f.appliance_path || undefined,
            source_type: isAdmin && f.appliance_source_type === 'path' ? 'path' : 'storage',
            config_mode: f.appliance_config_mode,
            copy_source: f.copy_source,
            storage_pool_id: f.storage_pool_id,
          },
          isAdmin,
        )
        Toast.success('虚拟机包导入任务已提交，请在任务中查看进度')
      } else if (f.create_mode === 'import') {
        // 导入模式
        const payload = buildImportPayload(f, { isAdmin, hostCores: options.hostCores })
        if (isAdmin && f.disk_source_type === 'path') {
          await adminImportDisk(payload)
          Toast.success('导入磁盘任务已提交，请在任务中查看进度')
        } else {
          await importVM(payload)
          Toast.success('导入任务已提交，请在任务中查看进度')
        }
      } else if (form.isTemplateSourceMode) {
        // 模板克隆模式
        form.ensureTemplateDefaults(options.templates.find((t) => t.name === f.template) || null)
        const cloneCtx = {
          isAdmin,
          hostCores: options.hostCores,
          isWindowsTemplate: form.isWindowsTemplate,
          isOpenWrtTemplate: form.isOpenWrtTemplate,
          shouldPreserveFnosDeviceId: form.shouldPreserveFnosDeviceId,
          customFnosDeviceId: form.hasCustomFnosDeviceId ? form.normalizedFnosDeviceId : '',
          quotaTemplateId: form.configurationTemplate?.id || 0,
          activationMonths: f.activation_months || 0,
        }
        if (f.batch_count > 1) {
          if (reg.enabled) {
            Toast.warning('批量创建暂不支持服务器登记模式')
            setSubmitting(false)
            return
          }
          if (f.host_devices.length > 0) {
            Toast.warning('批量克隆不能复用同一组物理直通设备，请改为单台克隆')
            setSubmitting(false)
            return
          }
          await batchCloneVm(buildBatchClonePayload(f, cloneCtx))
          Toast.success(`批量克隆任务已提交（${f.batch_count} 台），请在任务中查看进度`)
        } else {
          const payload = buildClonePayload(f, cloneCtx)
          if (reg.enabled) {
            let draftExpireAt = f.expire_at || null
            if (!draftExpireAt && f.activation_months > 0) {
              const expireDate = new Date()
              expireDate.setMonth(expireDate.getMonth() + f.activation_months)
              draftExpireAt = expireDate.toISOString()
            }
            const draft: RegistrationDraft = {
              vm_name: payload.name,
              template: payload.template,
              template_type: payload.template_type || '',
              clone_mode: payload.clone_mode,
              vcpu: payload.vcpu,
              ram: payload.ram,
              disk_size: payload.disk_size,
              hostname: payload.hostname || '',
              autostart: !!payload.autostart,
              freeze: !!payload.freeze,
              apic: !!payload.apic,
              pae: !!payload.pae,
              rtc_offset: payload.rtc_offset || 'utc',
              rtc_startdate: payload.rtc_startdate || 'now',
              guest_agent: payload.guest_agent,
              smbios1: payload.smbios1,
              disk_bus: payload.disk_bus || 'virtio',
              video_model: payload.video_model || 'virtio',
              cpu_topology_mode: payload.cpu_topology_mode || 'auto',
              cpu_limit_percent: payload.cpu_limit_percent,
              cpu_affinity: payload.cpu_affinity,
              first_boot_reboot_mode: payload.first_boot_reboot_mode || 'normal',
              nic_model: payload.nic_model || 'virtio',
              storage_pool_id: payload.storage_pool_id || '',
              extra_disks: payload.extra_disks,
              preserve_fnos_device_id: !!payload.preserve_fnos_device_id,
              fnos_device_id: payload.fnos_device_id || '',
              traffic_mode: f.traffic_mode || 'single',
              traffic_down_gb: f.traffic_down_gb || 0,
              traffic_up_gb: f.traffic_up_gb || 0,
              traffic_total_gb: f.traffic_total_gb || 0,
              bandwidth_down_mbps: f.bandwidth_down_mbps || 0,
              bandwidth_up_mbps: f.bandwidth_up_mbps || 0,
              max_port_forwards: f.max_port_forwards ?? 10,
              max_snapshots: f.max_snapshots ?? 2,
              max_runtime_hours: f.max_runtime_hours || 0,
              expire_at: draftExpireAt,
            }
            onDraft?.(draft)
            Toast.success('已加入注册列表，请在列表中确认后保存')
            onClose()
            return
          }
          if (isAdmin) {
            await cloneVm(payload)
          } else {
            await selfCloneVm(payload)
          }
          Toast.success('克隆任务已提交，请在任务中查看进度')
        }
      } else {
        // ISO 安装模式
        const payload = buildCreatePayload(f, {
          isAdmin,
          hostCores: options.hostCores,
          quotaTemplateId: form.configurationTemplate?.id || 0,
          activationMonths: f.activation_months || 0,
        })
        if (isAdmin) {
          await createVm(payload)
        } else {
          await selfCreateVm(payload)
        }
        Toast.success('创建任务已提交，请在任务中查看进度')
      }
      if (generation === opening.current) onClose()
      onSuccess()
    } catch {
      // 错误提示由请求层统一处理
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async () => {
    if (!ready || submission.current) return
    const generation = opening.current
    submission.current = true
    setSubmitting(true)
    try {
      await submitCurrentForm(generation)
    } finally {
      submission.current = false
      if (generation === opening.current) setSubmitting(false)
    }
  }

  // ==================== 步骤内容 ====================
  const renderStepContent = () => {
    switch (currentStepName) {
      case 'template-info':
        return templateInfo ? (
          <div style={{ padding: 24, maxWidth: 800, margin: '0 auto' }}>
            <h3>模板基本信息</h3>
            <div style={{ marginTop: 24, marginBottom: 20 }}>
              <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>
                模板名称 <span style={{ color: 'red' }}>*</span>
              </label>
              <Input
                placeholder="例如: 标准配置 2C2G"
                value={templateInfo.displayName}
                onChange={templateInfo.setDisplayName}
                style={{ width: '100%' }}
                size="large"
              />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>
                模板描述
              </label>
              <Input
                placeholder="简要描述这个配置模板的用途和特点"
                value={templateInfo.description}
                onChange={templateInfo.setDescription}
                style={{ width: '100%' }}
                size="large"
              />
            </div>
          </div>
        ) : null
      case 'mode':
        return <CreateModeSection onSelect={handleSelectMode} />
      case 'basic':
        return (
          <>
            <BasicInfoSection />
            {form.isTemplateSourceMode && <TemplateSection />}
            {form.form.create_mode === 'iso' && <IsoStorageSection />}
            {form.form.create_mode === 'import' && <ImportStorageSection />}
          </>
        )
      case 'hardware':
        return (
          <>
            <CpuMemorySection />
            <VirtEngineSection />
          </>
        )
      case 'storage':
        return (
          <>
            <StoragePoolSection />
            <div style={{ marginTop: 24 }}>
              <SystemDiskSection />
            </div>
            <div style={{ marginTop: 24 }}>
              <ExtraDiskSection tip="额外磁盘会在模板克隆完成后自动挂载，并计入普通用户硬盘配额" />
            </div>
          </>
        )
      case 'network':
        return (
          <>
            <NicSection />
            {isTemplateMode && (
              <div style={{ marginTop: 24 }}>
                <TrafficBandwidthSection />
              </div>
            )}
          </>
        )
      case 'security':
        return (
          <>
            <BootOrderSection />
            <SystemBehaviorSection />
            <div style={{ marginTop: 24 }}>
              <SnapshotQuotaSection />
            </div>
          </>
        )
      case 'configuration':
        return isAdmin && !isTemplateMode ? <ConfigurationTemplateSection /> : null
      case 'advanced':
        return (
          <>
            <StoragePoolSection />
            <CpuMemorySection />
            <VirtEngineSection />
            <NicSection />
            <BootOrderSection />
            <SystemBehaviorSection />
            {form.isTemplateSourceMode && (
              <ExtraDiskSection tip="额外磁盘会在模板克隆完成后自动挂载，并计入普通用户硬盘配额" />
            )}
            <AdvancedSection />
            {isAdmin && <PassthroughSection />}
          </>
        )
      case 'passthrough':
        return <PassthroughSection />
      case 'confirm':
        return <ConfirmSection />
      default:
        return null
    }
  }

  const stepHeader = useMemo(() => {
    const meta: Record<string, { title: string; desc: string }> = {
      mode: { title: '选择创建方式', desc: '选择使用 ISO 镜像安装或磁盘镜像克隆方式创建' },
      basic: { title: '基础信息', desc: '设置虚拟机名称、镜像来源和系统信息' },
      configuration: { title: '配置模板', desc: '应用 CPU、内存、磁盘和网络预设，可在高级选项中继续调整' },
      hardware: { title: '硬件规格', desc: '配置 CPU、内存和虚拟化引擎参数' },
      storage: { title: '存储介质', desc: '配置存储位置和额外数据盘' },
      network: { title: '网络设置', desc: '配置网卡类型、网口和流量带宽' },
      security: { title: '系统配置', desc: '设置引导顺序、守护服务和开机自启' },
      advanced: { title: '高级选项', desc: '存储、硬件、网络与底层参数，应用配置模板后一般保持默认即可' },
      passthrough: { title: '硬件直通', desc: '将宿主机 PCI 设备直接分配给虚拟机，获得接近原生的性能' },
      confirm: { title: '确认信息', desc: '核对全部配置后提交创建任务' },
    }
    return meta[currentStepName] || { title: '', desc: '' }
  }, [currentStepName])

  return (
    <Modal
      title={interceptSubmit ? (isEditMode ? '编辑配置模板' : '创建配置模板') : (reg.enabled ? '登记轻量云服务器' : '新建虚拟机')}
      visible={visible}
      onCancel={onClose}
      fullScreen
      maskClosable={false}
      className="qvm-vf-wizard"
      footer={
        <div className="qvm-vf-wizard-footer">
          <Button onClick={onClose}>取消</Button>
          <div className="qvm-vf-wizard-footer-right">
            {step > 0 && <Button onClick={goPrev}>上一步</Button>}
            {step < maxStep && (
              <Button type="primary" theme="solid" disabled={!ready || submitting} onClick={goNext}>
                下一步
              </Button>
            )}
            <Button
              type="warning"
              theme="solid"
              loading={submitting}
              disabled={!ready || missing.length > 0}
              onClick={() => void handleSubmit()}
            >
              {interceptSubmit
                ? (isEditMode ? '保存配置模板' : '创建配置模板')
                : reg.enabled
                  ? '加入注册列表'
                  : '创建虚拟机'}
            </Button>
          </div>
        </div>
      }
    >
      <VmFormProvider
        value={{
          form,
          options,
          ctx: {
            mode: 'create',
            isAdmin,
            vmStatus: 'shut off',
            guestType: form.form.os_type,
            guestAgentConnected: false,
            hostArch: options.hostArch,
            hostCores: options.hostCores,
            spiceSupported: options.spiceSupported,
            registration: reg,
            isTemplateMode: isTemplateMode,
          },
        }}
      >
        <div className="qvm-vf-wizard-layout" inert={!ready || submitting}>
          <aside className="qvm-vf-wizard-aside">
            <Steps type="basic" direction="vertical" current={step} onChange={(i) => setStep(i)}>
              {steps.map((s) => (
                <Steps.Step key={s.name} title={s.title} icon={s.icon} />
              ))}
            </Steps>
          </aside>
          <main className="qvm-vf-wizard-main">
            <div className="qvm-vf-wizard-main-inner">
              <div className="qvm-vf-step-header">
                <div className="qvm-vf-step-title">{stepHeader.title}</div>
                <div className="qvm-vf-step-desc">{stepHeader.desc}</div>
              </div>
              {submitDisabledReason && currentStepName === 'confirm' && (
                <div className="qvm-vf-tip warn" style={{ marginBottom: 12 }}>
                  {submitDisabledReason}
                </div>
              )}
              {ready ? renderStepContent() : <div role="status">{initializationError || <><Spin size="small" /> 正在读取创建配置…</>}</div>}
            </div>
          </main>
        </div>
      </VmFormProvider>
    </Modal>
  )
}
