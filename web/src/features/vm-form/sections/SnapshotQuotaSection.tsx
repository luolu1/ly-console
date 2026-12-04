/**
 * 快照配额分区（配置模板 · 系统配置）
 * VM 可创建的快照数量，0 表示不限制。
 */
import { InputNumber } from '@douyinfe/semi-ui'
import { IconCamera } from '@douyinfe/semi-icons'
import SectionCard from './SectionCard'
import FormField from './FormField'
import { useVmFormScope } from '../scopeContext'

export default function SnapshotQuotaSection() {
  const { form } = useVmFormScope()
  const { form: f, setField } = form

  return (
    <SectionCard icon={<IconCamera />} title="快照配额">
      <FormField label="快照数量" tip="VM 可保留的快照数量上限，0 表示不限制">
        <InputNumber
          style={{ width: '100%' }}
          value={f.max_snapshots}
          min={0}
          onChange={(v) => setField('max_snapshots', Number(v) || 0)}
        />
      </FormField>
    </SectionCard>
  )
}
