/**
 * 编辑配置模板对话框
 * 复用VM创建向导进行编辑
 */
import { useState, useMemo } from 'react'
import { Toast } from '@douyinfe/semi-ui'
import CreateVmWizard from '@/features/vm-form/CreateVmWizard'
import { updateQuotaTemplate, type QuotaTemplate, type ApiResponse } from '@/api/quota-template'
import { buildQuotaTemplateFormState, serializeHostDevices } from '../quotaTemplateFormState'

interface EditConfigDialogProps {
  template: QuotaTemplate
  onClose: () => void
  onSuccess: () => void
}

export default function EditConfigDialog({ template, onClose, onSuccess }: EditConfigDialogProps) {
  const [templateName] = useState(template.name)
  const [templateDisplayName, setTemplateDisplayName] = useState(template.display_name)
  const [templateDescription, setTemplateDescription] = useState(template.description || '')

  const initialFormState = useMemo(() => buildQuotaTemplateFormState(template), [template])

  const handleVmCreated = async (_payload: any, formState: any) => {
    try {
      const configPayload: any = {
        name: templateName,
        display_name: templateDisplayName,
        description: templateDescription || '',
        vcpu: formState.vcpu ?? template.vcpu,
        ram_mb: (formState.ram ?? template.ram_mb / 1024) * 1024,
        disk_gb: formState.disk_size ?? template.disk_gb,
        template_name: formState.template ?? template.template_name,
        pci_devices: serializeHostDevices(formState.host_devices),
        virt_type: formState.virt_type ?? template.virt_type,
        arch: formState.arch ?? template.arch,
        machine_type: formState.machine_type ?? template.machine_type,
        boot_type: formState.boot_type ?? template.boot_type,
        video_model: formState.video_model ?? template.video_model,
        nic_model: formState.nic_model ?? template.nic_model,
        disk_bus: formState.disk_bus ?? template.disk_bus,
        watchdog: formState.watchdog ?? template.watchdog,
        autostart: formState.autostart ?? template.autostart,
        form_state: JSON.stringify(formState),
        traffic_mode: (() => {
          const mode = formState.traffic_mode ?? template.traffic_mode
          // 兼容旧写法 bidirectional_total，语义等同双向总量
          return mode === 'bidirectional_total' ? 'total' : mode || 'total'
        })(),
        traffic_down_gb: formState.traffic_down_gb ?? template.traffic_down_gb,
        traffic_up_gb: formState.traffic_up_gb ?? template.traffic_up_gb,
        traffic_total_gb: formState.traffic_total_gb ?? template.traffic_total_gb,
        bandwidth_down_mbps: formState.bandwidth_down_mbps ?? template.bandwidth_down_mbps,
        bandwidth_up_mbps: formState.bandwidth_up_mbps ?? template.bandwidth_up_mbps,
        max_port_forwards: formState.max_port_forwards ?? template.max_port_forwards,
        max_snapshots: formState.max_snapshots ?? template.max_snapshots,
        max_runtime_hours: formState.max_runtime_hours ?? template.max_runtime_hours,
        network_mode: template.network_mode,
        bridge_name: template.bridge_name,
        static_ip: formState.static_ip ?? template.static_ip,
        storage_pool_name: template.storage_pool_name,
        root_password: template.root_password,
        ssh_key: template.ssh_key,
        hostname_pattern: template.hostname_pattern,
        cpu_mode: template.cpu_mode,
        disk_cache: template.disk_cache,
        disk_io: template.disk_io,
        cpu_topology_mode: formState.cpu_topology_mode ?? template.cpu_topology_mode,
        cpu_sockets: template.cpu_sockets,
        cpu_cores: template.cpu_cores,
        cpu_threads: template.cpu_threads,
        cpu_hotplug_enabled: formState.cpu_hotplug_enabled ?? template.cpu_hotplug_enabled,
        memory_hotplug_enabled: template.memory_hotplug_enabled,
        memory_max_mb: template.memory_max_mb,
        cpu_limit_percent: formState.cpu_limit_percent ?? template.cpu_limit_percent,
        enabled: template.enabled,
        is_default: template.is_default,
      }
      
      const res = await updateQuotaTemplate(template.id, configPayload)
      const apiRes = res as unknown as ApiResponse<any>
      if (apiRes.code === 200) {
        Toast.success('配置模板已更新')
        onSuccess()
        return
      }
      throw new Error(apiRes.message || '更新配置模板失败')
    } catch (error) {
      console.error('更新模板失败:', error)
      throw error
    }
  }


  return (
    <CreateVmWizard
      visible={true}
      initialMode="template"
      onClose={onClose}
      onSuccess={onSuccess}
      onCreated={handleVmCreated}
      registration={{ enabled: false, dedicated_vpc_switch_id: 0, dedicated_vpc_label: '' }}
      interceptSubmit={true}
      isTemplateMode={true}
      isEditMode={true}
      initialFormState={initialFormState}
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
