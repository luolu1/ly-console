/**
 * 配置模板创建对话框
 * 复用完整的VM创建向导，保存表单状态作为模板
 */
import { useState, useEffect } from 'react'
import { Modal, Input, Button, Toast, Steps } from '@douyinfe/semi-ui'
import { VmFormProvider } from '@/features/vm-form/scope'
import { useVmFormOptions } from '@/features/vm-form/useVmFormOptions'
import { useVmForm } from '@/features/vm-form/useVmForm'
import CreateModeSection from '@/features/vm-form/sections/CreateModeSection'
import BasicInfoSection from '@/features/vm-form/sections/BasicInfoSection'
import TemplateSection from '@/features/vm-form/sections/TemplateSection'
import CpuMemorySection from '@/features/vm-form/sections/CpuMemorySection'
import VirtEngineSection from '@/features/vm-form/sections/VirtEngineSection'
import StoragePoolSection from '@/features/vm-form/sections/StoragePoolSection'
import NicSection from '@/features/vm-form/sections/NicSection'
import SystemBehaviorSection from '@/features/vm-form/sections/SystemBehaviorSection'
import AdvancedSection from '@/features/vm-form/sections/AdvancedSection'
import PassthroughSection from '@/features/vm-form/sections/PassthroughSection'
import { createQuotaTemplate, type ApiResponse } from '@/api/quota-template'
import type { VmCreateMode } from '@/features/vm-form/types'

interface CreateVmConfigDialogProps {
  onClose: () => void
  onSuccess: () => void
}

export default function CreateVmConfigDialog({ onClose, onSuccess }: CreateVmConfigDialogProps) {
  const [step, setStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateDisplayName, setTemplateDisplayName] = useState('')
  
  const options = useVmFormOptions({ isAdmin: true })
  const form = useVmForm({ 
    isEdit: false, 
    isAdmin: true, 
    registration: { enabled: false, dedicated_vpc_switch_id: 0, dedicated_vpc_label: '' }, 
    hostArch: options.hostArch 
  })

  useEffect(() => {
    void (async () => {
      const base = await options.ensureBaseLoaded()
      form.resetForCreate({
        createMode: 'template',
        hostArch: base.hostArch,
        spiceDefault: base.spiceDefault,
        registration: false,
      })
      const targets = await options.loadStorageTargets()
      const defaultTarget = targets.find((t) => t.is_default)
      if (defaultTarget) form.setField('storage_pool_id', defaultTarget.id)
      await options.loadTemplates(true)
    })()
  }, [])

  const steps = [
    { title: '模板信息', key: 'meta' },
    { title: '创建方式', key: 'mode' },
    { title: '硬件配置', key: 'hardware' },
    { title: '网络存储', key: 'network' },
    { title: '系统行为', key: 'system' },
    { title: '高级选项', key: 'advanced' },
  ]

  const handleModeSelect = (mode: VmCreateMode) => {
    form.setField('create_mode', mode)
  }

  const handleSubmit = async () => {
    if (!templateName || !templateDisplayName) {
      Toast.warning('请填写模板名称')
      return
    }

    setSubmitting(true)
    try {
      const formState = JSON.stringify(form.form)
      
      const payload: any = {
        name: templateName,
        display_name: templateDisplayName,
        description: `创建方式: ${form.form.create_mode}`,
        vcpu: form.form.vcpu || 2,
        ram_mb: (form.form.ram || 2) * 1024,
        disk_gb: form.form.disk_size || 40,
        template_name: form.form.template || '',
        virt_type: form.form.virt_type || 'kvm',
        arch: form.form.arch || 'x86_64',
        machine_type: form.form.machine_type || 'q35',
        boot_type: form.form.boot_type || 'uefi',
        video_model: form.form.video_model || 'virtio',
        nic_model: form.form.nic_model || 'virtio',
        cpu_mode: 'host-model',
        disk_bus: form.form.disk_bus || 'virtio',
        watchdog: form.form.watchdog || 'none',
        autostart: form.form.autostart || false,
        form_state: formState,
        traffic_mode: 'bidirectional_total',
        traffic_down_gb: 0,
        traffic_up_gb: 0,
        traffic_total_gb: 0,
        bandwidth_down_mbps: 0,
        bandwidth_up_mbps: 0,
        max_port_forwards: 10,
        max_snapshots: 3,
        max_runtime_hours: 0,
        network_mode: 'bridge',
        bridge_name: '',
        static_ip: '',
        storage_pool_name: 'default',
        root_password: '',
        ssh_key: '',
        hostname_pattern: 'vm-{id}',
        disk_cache: 'none',
        disk_io: 'native',
        cpu_topology_mode: 'auto',
        cpu_sockets: 0,
        cpu_cores: 0,
        cpu_threads: 0,
        cpu_hotplug_enabled: false,
        memory_hotplug_enabled: false,
        memory_max_mb: 0,
        cpu_limit_percent: 0,
        enabled: true,
        is_default: false,
      }
      
      const res = await createQuotaTemplate(payload)
      const apiRes = res as unknown as ApiResponse<any>
      if (apiRes.code === 200) {
        Toast.success('配置模板已创建')
        onSuccess()
      }
    } catch (error) {
      console.error('创建失败:', error)
    } finally {
      setSubmitting(false)
    }
  }

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return (
          <div style={{ padding: 24 }}>
            <div style={{ marginBottom: 16 }}>
              <label>模板标识</label>
              <Input
                placeholder="例如: standard-2c2g"
                value={templateName}
                onChange={(v) => setTemplateName(v)}
                style={{ width: '100%', marginTop: 8 }}
              />
            </div>
            <div style={{ marginBottom: 16 }}>
              <label>模板名称</label>
              <Input
                placeholder="例如: 标准配置 2C2G"
                value={templateDisplayName}
                onChange={(v) => setTemplateDisplayName(v)}
                style={{ width: '100%', marginTop: 8 }}
              />
            </div>
          </div>
        )
      
      case 1:
        return (
          <div style={{ padding: 24 }}>
            <CreateModeSection onSelect={handleModeSelect} />
            {form.form.create_mode === 'template' && <TemplateSection />}
            <BasicInfoSection />
          </div>
        )
      
      case 2:
        return (
          <div style={{ padding: 24 }}>
            <CpuMemorySection />
            <div style={{ marginTop: 24 }}>
              <VirtEngineSection />
            </div>
          </div>
        )
      
      case 3:
        return (
          <div style={{ padding: 24 }}>
            <StoragePoolSection />
            <div style={{ marginTop: 24 }}>
              <NicSection />
            </div>
          </div>
        )
      
      case 4:
        return (
          <div style={{ padding: 24 }}>
            <SystemBehaviorSection />
          </div>
        )
      
      case 5:
        return (
          <div style={{ padding: 24 }}>
            <AdvancedSection />
            <div style={{ marginTop: 24 }}>
              <PassthroughSection />
            </div>
          </div>
        )
      
      default:
        return null
    }
  }

  const ctx = {
    mode: 'create' as const,
    isAdmin: true,
    purpose: undefined,
    vmStatus: 'shut off',
    guestType: 'hvm',
    hostCores: options.hostCores || 64,
    hostArch: options.hostArch || 'x86_64',
    spiceSupported: true,
    registration: { enabled: false, dedicated_vpc_switch_id: 0, dedicated_vpc_label: '' },
  }

  return (
    <Modal
      title="创建配置模板"
      visible
      onCancel={onClose}
      width={1100}
      footer={null}
      bodyStyle={{ maxHeight: '80vh', overflow: 'auto' }}
    >
      <VmFormProvider value={{ form, options, ctx }}>
        <Steps current={step} type="basic" style={{ padding: '24px 24px 0' }}>
          {steps.map((s) => (
            <Steps.Step key={s.key} title={s.title} />
          ))}
        </Steps>

        <div style={{ minHeight: 450 }}>
          {renderStepContent()}
        </div>

        <div style={{ padding: 24, textAlign: 'right', borderTop: '1px solid #e8e8e8' }}>
          {step > 0 && (
            <Button onClick={() => setStep(step - 1)} style={{ marginRight: 8 }}>
              上一步
            </Button>
          )}
          {step < steps.length - 1 && (
            <Button type="primary" onClick={() => setStep(step + 1)}>
              下一步
            </Button>
          )}
          {step === steps.length - 1 && (
            <Button type="primary" loading={submitting} onClick={handleSubmit}>
              创建模板
            </Button>
          )}
        </div>
      </VmFormProvider>
    </Modal>
  )
}
