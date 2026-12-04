/**
 * 系统磁盘配置分区（配置模板 · 存储介质）
 * 磁盘大小 / 磁盘格式 / 驱动类型 / 系统盘 IOPS 统一在此配置，
 * VM 新建虚拟机经配置模板预设带入，克隆磁盘镜像时大小自动按镜像最小值兜底。
 */
import { InputNumber, Select } from '@douyinfe/semi-ui'
import { DiskIcon } from '../icons'
import SectionCard from './SectionCard'
import FormField from './FormField'
import { useVmFormScope } from '../scopeContext'
import { DISK_BUS_OPTIONS, DISK_FORMAT_OPTIONS } from '../constants'

export default function SystemDiskSection() {
  const { form, ctx } = useVmFormScope()
  const { form: f, setField } = form

  return (
    <SectionCard icon={<DiskIcon />} title="系统磁盘">
      <div className="qvm-vf-grid-2">
        <FormField label="磁盘大小（GB）" required tip="VM 创建时的默认系统盘大小；克隆磁盘镜像时不会小于镜像原始大小">
          <InputNumber
            style={{ width: '100%' }}
            value={f.disk_size}
            min={1}
            max={2000}
            step={10}
            onChange={(v) => setField('disk_size', Number(v || 0))}
          />
        </FormField>
        <FormField label="磁盘格式">
          <Select
            style={{ width: '100%' }}
            value={f.disk_format}
            onChange={(v) => setField('disk_format', v as string)}
            optionList={DISK_FORMAT_OPTIONS.map((item) => ({ value: item.value, label: item.label }))}
          />
        </FormField>
        <FormField label="驱动类型">
          <Select
            style={{ width: '100%' }}
            value={f.disk_bus}
            onChange={(v) => setField('disk_bus', v as string)}
            optionList={DISK_BUS_OPTIONS.map((item) => ({ value: item.value, label: item.label }))}
          />
        </FormField>
      </div>

      {ctx.isAdmin && (
        <FormField label="系统盘 IOPS">
          <div className="qvm-vf-iops-row">
            <span className="qvm-vf-iops-label">总</span>
            <InputNumber
              size="small"
              style={{ width: 100 }}
              value={f.system_disk_iops_total}
              min={0}
              step={100}
              placeholder="总IOPS"
              onChange={(v) => setField('system_disk_iops_total', Number(v || 0))}
            />
            <span className="qvm-vf-iops-label">读</span>
            <InputNumber
              size="small"
              style={{ width: 100 }}
              value={f.system_disk_iops_read}
              min={0}
              step={100}
              placeholder="读IOPS"
              disabled={f.system_disk_iops_total > 0}
              onChange={(v) => setField('system_disk_iops_read', Number(v || 0))}
            />
            <span className="qvm-vf-iops-label">写</span>
            <InputNumber
              size="small"
              style={{ width: 100 }}
              value={f.system_disk_iops_write}
              min={0}
              step={100}
              placeholder="写IOPS"
              disabled={f.system_disk_iops_total > 0}
              onChange={(v) => setField('system_disk_iops_write', Number(v || 0))}
            />
            <span className="qvm-vf-iops-mutex">互斥</span>
          </div>
        </FormField>
      )}
    </SectionCard>
  )
}
