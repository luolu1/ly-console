import { useState, useEffect } from 'react'
import { Modal, Form, Select, Toast, Collapse, Button, Radio } from '@douyinfe/semi-ui'
import { createQuotaTemplate, type ApiResponse } from '@/api/quota-template'

interface CreateConfigDialogProps {
  onClose: () => void
  onSuccess: () => void
}

export default function CreateConfigDialog({ onClose, onSuccess }: CreateConfigDialogProps) {
  const [submitting, setSubmitting] = useState(false)
  const [templates, setTemplates] = useState<any[]>([])

  useEffect(() => {
    void loadTemplates()
  }, [])

  const loadTemplates = async () => {
    try {
      const res = await fetch('/api/template/list')
      const data = await res.json()
      if (data.code === 200) {
        setTemplates(data.data || [])
      }
    } catch (error) {
      console.error('加载模板列表失败:', error)
    }
  }

  const handleSubmit = async (values: Record<string, unknown>) => {
    setSubmitting(true)
    try {
      const payload: any = {
        name: values.name as string,
        display_name: values.display_name as string,
        description: (values.description as string) || '',
        vcpu: values.vcpu as number,
        ram_mb: values.ram_mb as number,
        disk_gb: values.disk_gb as number,
        
        traffic_mode: 'bidirectional_total',
        traffic_down_gb: 0,
        traffic_up_gb: 0,
        traffic_total_gb: (values.traffic_total_gb as number) || 0,
        bandwidth_down_mbps: (values.bandwidth_down_mbps as number) || 0,
        bandwidth_up_mbps: (values.bandwidth_up_mbps as number) || 0,
        max_port_forwards: (values.max_port_forwards as number) || 10,
        max_snapshots: (values.max_snapshots as number) || 3,
        max_runtime_hours: 0,
        
        template_name: (values.template_name as string) || '',
        network_mode: (values.network_mode as string) || 'bridge',
        bridge_name: (values.bridge_name as string) || '',
        static_ip: (values.static_ip as string) || '',
        storage_pool_name: (values.storage_pool_name as string) || 'default',
        disk_bus: (values.disk_bus as string) || 'virtio',
        root_password: (values.root_password as string) || '',
        ssh_key: (values.ssh_key as string) || '',
        hostname_pattern: (values.hostname_pattern as string) || 'vm-{id}',
        video_model: (values.video_model as string) || 'virtio',
        nic_model: (values.nic_model as string) || 'virtio',
        cpu_mode: (values.cpu_mode as string) || 'host-model',
        
        virt_type: (values.virt_type as string) || 'kvm',
        arch: (values.arch as string) || 'x86_64',
        machine_type: (values.machine_type as string) || 'q35',
        boot_type: (values.boot_type as string) || 'uefi',
        watchdog: (values.watchdog as string) || 'none',
        disk_cache: (values.disk_cache as string) || 'none',
        disk_io: (values.disk_io as string) || 'native',
        cpu_topology_mode: (values.cpu_topology_mode as string) || 'auto',
        cpu_sockets: (values.cpu_sockets as number) || 0,
        cpu_cores: (values.cpu_cores as number) || 0,
        cpu_threads: (values.cpu_threads as number) || 0,
        cpu_hotplug_enabled: (values.cpu_hotplug_enabled as boolean) || false,
        memory_hotplug_enabled: (values.memory_hotplug_enabled as boolean) || false,
        memory_max_mb: (values.memory_max_mb as number) || 0,
        
        autostart: (values.autostart as boolean) || false,
        cpu_limit_percent: (values.cpu_limit_percent as number) || 0,
        
        is_default: (values.is_default as boolean) || false,
        enabled: true,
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

  return (
    <Modal
      title="创建配置模板"
      visible
      onCancel={onClose}
      width={900}
      footer={null}
      bodyStyle={{ maxHeight: '75vh', overflow: 'auto' }}
    >
      <Form
        onSubmit={(values) => void handleSubmit(values)}
        initValues={{
          vcpu: 2,
          ram_mb: 2048,
          disk_gb: 40,
          traffic_total_gb: 500,
          bandwidth_down_mbps: 100,
          bandwidth_up_mbps: 50,
          max_port_forwards: 10,
          max_snapshots: 3,
          network_mode: 'bridge',
          storage_pool_name: 'default',
          disk_bus: 'virtio',
          hostname_pattern: 'vm-{id}',
          video_model: 'virtio',
          nic_model: 'virtio',
          cpu_mode: 'host-model',
          virt_type: 'kvm',
          arch: 'x86_64',
          machine_type: 'q35',
          boot_type: 'uefi',
          watchdog: 'none',
          disk_cache: 'none',
          disk_io: 'native',
          cpu_topology_mode: 'auto',
          cpu_sockets: 0,
          cpu_cores: 0,
          cpu_threads: 0,
          cpu_hotplug_enabled: false,
          memory_hotplug_enabled: false,
          memory_max_mb: 0,
          autostart: false,
          cpu_limit_percent: 0,
          is_default: false,
        }}
      >
        <Collapse defaultActiveKey={['basic']}>
          <Collapse.Panel header="基础信息" itemKey="basic">
            <Form.Input
              field="name"
              label="标识名称"
              placeholder="例如: standard-2c2g"
              rules={[{ required: true, message: '请输入标识名称' }]}
              style={{ width: '100%', marginBottom: 16 }}
            />
            
            <Form.Input
              field="display_name"
              label="显示名称"
              placeholder="例如: 标准配置-2C2G"
              rules={[{ required: true, message: '请输入显示名称' }]}
              style={{ width: '100%', marginBottom: 16 }}
            />
            
            <Form.TextArea
              field="description"
              label="描述"
              placeholder="配置模板描述"
              style={{ width: '100%' }}
            />
          </Collapse.Panel>

          <Collapse.Panel header="虚拟化引擎" itemKey="virt_engine">
            <div style={{ marginBottom: 16 }}>
              <Form.RadioGroup field="virt_type" label="虚拟化类型">
                <Radio value="kvm">KVM</Radio>
                <Radio value="qemu">QEMU</Radio>
              </Form.RadioGroup>
            </div>

            <Form.Select field="arch" label="架构" style={{ width: '100%', marginBottom: 16 }}>
              <Select.Option value="x86_64">x86_64</Select.Option>
              <Select.Option value="aarch64">AArch64</Select.Option>
            </Form.Select>

            <div style={{ marginBottom: 16 }}>
              <Form.RadioGroup field="machine_type" label="机器类型">
                <Radio value="q35">Q35</Radio>
                <Radio value="i440fx">i440FX</Radio>
                <Radio value="virt">virt (ARM)</Radio>
              </Form.RadioGroup>
            </div>

            <div style={{ marginBottom: 16 }}>
              <Form.RadioGroup field="boot_type" label="引导类型">
                <Radio value="uefi">UEFI</Radio>
                <Radio value="bios">BIOS</Radio>
              </Form.RadioGroup>
            </div>
          </Collapse.Panel>

          <Collapse.Panel header="硬件资源" itemKey="hardware">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 16 }}>
              <Form.InputNumber
                field="vcpu"
                label="CPU 核心"
                min={1}
                max={128}
                rules={[{ required: true }]}
                style={{ width: '100%' }}
              />
              <Form.InputNumber
                field="ram_mb"
                label="内存 (MB)"
                min={512}
                step={512}
                rules={[{ required: true }]}
                style={{ width: '100%' }}
              />
              <Form.InputNumber
                field="disk_gb"
                label="系统盘 (GB)"
                min={10}
                rules={[{ required: true }]}
                style={{ width: '100%' }}
              />
            </div>

            <Form.Select field="cpu_mode" label="CPU模式" style={{ width: '100%', marginBottom: 16 }}>
              <Select.Option value="host-model">Host Model (推荐)</Select.Option>
              <Select.Option value="host-passthrough">Host Passthrough</Select.Option>
            </Form.Select>

            <div style={{ marginBottom: 16 }}>
              <Form.RadioGroup field="cpu_topology_mode" label="CPU拓扑">
                <Radio value="auto">自动</Radio>
                <Radio value="manual">手动</Radio>
              </Form.RadioGroup>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 16 }}>
              <Form.InputNumber field="cpu_sockets" label="Sockets" min={0} style={{ width: '100%' }} />
              <Form.InputNumber field="cpu_cores" label="Cores" min={0} style={{ width: '100%' }} />
              <Form.InputNumber field="cpu_threads" label="Threads" min={0} style={{ width: '100%' }} />
            </div>

            <div style={{ marginBottom: 16 }}>
              <Form.Switch field="cpu_hotplug_enabled" label="CPU热添加" />
            </div>

            <div style={{ marginBottom: 16 }}>
              <Form.Switch field="memory_hotplug_enabled" label="内存热添加" />
            </div>

            <Form.InputNumber
              field="memory_max_mb"
              label="最大内存 (MB)"
              min={0}
              placeholder="0表示不限"
              style={{ width: '100%' }}
            />
          </Collapse.Panel>

          <Collapse.Panel header="系统镜像" itemKey="template">
            <Form.Select
              field="template_name"
              label="系统模板"
              placeholder="选择系统模板"
              style={{ width: '100%' }}
              filter
              rules={[{ required: true, message: '请选择系统模板' }]}
            >
              {templates.map((tpl: any) => (
                <Select.Option key={tpl.name} value={tpl.name}>
                  {tpl.display_name || tpl.name}
                </Select.Option>
              ))}
            </Form.Select>
          </Collapse.Panel>

          <Collapse.Panel header="网络设置" itemKey="network">
            <Form.Select
              field="network_mode"
              label="网络模式"
              style={{ width: '100%', marginBottom: 16 }}
            >
              <Select.Option value="bridge">桥接</Select.Option>
              <Select.Option value="nat">NAT</Select.Option>
              <Select.Option value="passthrough">直通</Select.Option>
            </Form.Select>

            <Form.Input
              field="bridge_name"
              label="网桥名称"
              placeholder="留空使用默认网桥"
              style={{ width: '100%', marginBottom: 16 }}
            />

            <Form.Input
              field="static_ip"
              label="静态IP (可选)"
              placeholder="例如: 192.168.1.100"
              style={{ width: '100%', marginBottom: 16 }}
            />

            <Form.Select field="nic_model" label="网卡模型" style={{ width: '100%' }}>
              <Select.Option value="virtio">VirtIO (推荐)</Select.Option>
              <Select.Option value="e1000">E1000</Select.Option>
              <Select.Option value="rtl8139">RTL8139</Select.Option>
            </Form.Select>
          </Collapse.Panel>

          <Collapse.Panel header="存储设置" itemKey="storage">
            <Form.Input
              field="storage_pool_name"
              label="存储池"
              placeholder="default"
              style={{ width: '100%', marginBottom: 16 }}
            />

            <Form.Select
              field="disk_bus"
              label="磁盘总线"
              style={{ width: '100%', marginBottom: 16 }}
            >
              <Select.Option value="virtio">VirtIO (推荐)</Select.Option>
              <Select.Option value="sata">SATA</Select.Option>
              <Select.Option value="scsi">SCSI</Select.Option>
            </Form.Select>

            <Form.Select field="disk_cache" label="磁盘缓存" style={{ width: '100%', marginBottom: 16 }}>
              <Select.Option value="none">None (推荐)</Select.Option>
              <Select.Option value="writeback">Writeback</Select.Option>
              <Select.Option value="writethrough">Writethrough</Select.Option>
            </Form.Select>

            <Form.Select field="disk_io" label="磁盘IO" style={{ width: '100%' }}>
              <Select.Option value="native">Native (推荐)</Select.Option>
              <Select.Option value="threads">Threads</Select.Option>
            </Form.Select>
          </Collapse.Panel>

          <Collapse.Panel header="系统配置" itemKey="system">
            <Form.Input
              field="root_password"
              label="Root密码 (可选)"
              type="password"
              placeholder="留空使用模板默认密码"
              style={{ width: '100%', marginBottom: 16 }}
            />

            <Form.TextArea
              field="ssh_key"
              label="SSH公钥 (可选)"
              placeholder="粘贴SSH公钥"
              rows={3}
              style={{ width: '100%', marginBottom: 16 }}
            />

            <Form.Input
              field="hostname_pattern"
              label="主机名模式"
              placeholder="vm-{id}"
              style={{ width: '100%' }}
            />
          </Collapse.Panel>

          <Collapse.Panel header="硬件配置" itemKey="hardware_detail">
            <Form.Select field="video_model" label="显卡模型" style={{ width: '100%', marginBottom: 16 }}>
              <Select.Option value="virtio">VirtIO (推荐)</Select.Option>
              <Select.Option value="qxl">QXL</Select.Option>
              <Select.Option value="vga">VGA</Select.Option>
            </Form.Select>

            <Form.Select field="watchdog" label="Watchdog监督者" style={{ width: '100%' }}>
              <Select.Option value="none">None</Select.Option>
              <Select.Option value="i6300esb">i6300esb</Select.Option>
              <Select.Option value="ib700">ib700</Select.Option>
            </Form.Select>
          </Collapse.Panel>

          <Collapse.Panel header="流量带宽" itemKey="traffic">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
              <Form.InputNumber
                field="traffic_total_gb"
                label="月流量 (GB)"
                min={0}
                placeholder="0表示不限"
                style={{ width: '100%' }}
              />
              <Form.InputNumber
                field="bandwidth_down_mbps"
                label="下行带宽 (Mbps)"
                min={0}
                placeholder="0表示不限"
                style={{ width: '100%' }}
              />
            </div>
            <Form.InputNumber
              field="bandwidth_up_mbps"
              label="上行带宽 (Mbps)"
              min={0}
              placeholder="0表示不限"
              style={{ width: '100%' }}
            />
          </Collapse.Panel>

          <Collapse.Panel header="高级选项" itemKey="advanced">
            <div style={{ marginBottom: 16 }}>
              <Form.Switch field="autostart" label="开机自启" />
            </div>

            <Form.InputNumber
              field="cpu_limit_percent"
              label="CPU限制 (%)"
              min={0}
              max={100}
              placeholder="0表示不限"
              style={{ width: '100%', marginBottom: 16 }}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <Form.InputNumber
                field="max_port_forwards"
                label="最大端口转发数"
                min={0}
                style={{ width: '100%' }}
              />
              <Form.InputNumber
                field="max_snapshots"
                label="最大快照数"
                min={0}
                style={{ width: '100%' }}
              />
            </div>

            <div style={{ marginTop: 16 }}>
              <Form.Switch field="is_default" label="设为默认模板" />
            </div>
          </Collapse.Panel>
        </Collapse>

        <div style={{ marginTop: 24, textAlign: 'right' }}>
          <Button type="tertiary" onClick={onClose} style={{ marginRight: 8 }}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            创建
          </Button>
        </div>
      </Form>
    </Modal>
  )
}
