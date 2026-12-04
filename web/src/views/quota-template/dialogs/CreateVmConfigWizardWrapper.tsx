/**
 * 配置模板创建包装器
 */
import { useState, useCallback } from 'react'
import { Toast } from '@douyinfe/semi-ui'
import CreateVmWizard from '@/features/vm-form/CreateVmWizard'
import { createQuotaTemplate, type ApiResponse } from '@/api/quota-template'
import { serializeHostDevices } from '../quotaTemplateFormState'

interface CreateVmConfigWizardWrapperProps {
  visible: boolean
  onClose: () => void
  onSuccess: () => void
}

export default function CreateVmConfigWizardWrapper({ 
  visible, 
  onClose, 
  onSuccess 
}: CreateVmConfigWizardWrapperProps) {
  const [templateName] = useState(() => `tpl-${Math.random().toString(36).slice(2, 10)}`)
  const [templateDisplayName, setTemplateDisplayName] = useState('')
  const [templateDescription, setTemplateDescription] = useState('')

  const handleVmCreated = useCallback(async (_payload: any, formState: any) => {
    try {
      const configPayload: any = {
        name: templateName,
        display_name: templateDisplayName,
        description: templateDescription || '',
        vcpu: formState.vcpu || 2,
        ram_mb: (formState.ram || 2) * 1024,
        disk_gb: formState.disk_size || 40,
        template_name: formState.template || '',
        pci_devices: serializeHostDevices(formState.host_devices),
        virt_type: formState.virt_type || 'kvm',
        arch: formState.arch || 'x86_64',
        machine_type: formState.machine_type || 'q35',
        boot_type: formState.boot_type || 'uefi',
        video_model: formState.video_model || 'virtio',
        nic_model: formState.nic_model || 'virtio',
        disk_bus: formState.disk_bus || 'virtio',
        watchdog: formState.watchdog || 'none',
        autostart: formState.autostart || false,
        form_state: JSON.stringify(formState),
        traffic_mode: 'total',
        traffic_down_gb: 0,
        traffic_up_gb: 0,
        traffic_total_gb: formState.traffic_total_gb || 0,
        bandwidth_down_mbps: formState.bandwidth_down_mbps || 0,
        bandwidth_up_mbps: formState.bandwidth_up_mbps || 0,
        max_port_forwards: formState.max_port_forwards ?? 10,
        max_snapshots: formState.max_snapshots ?? 2,
        max_runtime_hours: 0,
        network_mode: 'bridge',
        bridge_name: '',
        static_ip: '',
        storage_pool_name: 'default',
        root_password: '',
        ssh_key: '',
        hostname_pattern: 'vm-{id}',
        cpu_mode: 'host-model',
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
      
      const res = await createQuotaTemplate(configPayload)
      const apiRes = res as unknown as ApiResponse<any>
      if (apiRes.code === 200) {
        Toast.success('配置模板已创建')
        onSuccess()
        return
      }
      throw new Error(apiRes.message || '创建配置模板失败')
    } catch (error) {
      console.error('创建模板失败:', error)
      throw error
    }
  }, [templateName, templateDisplayName, templateDescription, onSuccess])

  return (
    <CreateVmWizard
      visible={visible}
      initialMode="template"
      onClose={onClose}
      onSuccess={onSuccess}
      onCreated={handleVmCreated}
      registration={{ enabled: false, dedicated_vpc_switch_id: 0, dedicated_vpc_label: '' }}
      interceptSubmit={true}
      isTemplateMode={true}
      templateInfo={{
        name: templateName,
        displayName: templateDisplayName,
        description: templateDescription,
        setDisplayName: setTemplateDisplayName,
        setDescription: setTemplateDescription,
      }}
    />
  )
}
