/**
 * 流量带宽配置section（用于配置模板创建）
 */
import { InputNumber } from '@douyinfe/semi-ui'
import { IconGlobe } from '@douyinfe/semi-icons'
import SectionCard from './SectionCard'
import FormField from './FormField'
import { useVmFormScope } from '../scopeContext'

export default function TrafficBandwidthSection() {
  const { form } = useVmFormScope()
  const { form: f, setField } = form

  return (
    <SectionCard icon={<IconGlobe />} title="流量带宽配置">
      <FormField label="月流量总量 (GB)" tip="0表示不限制">
        <InputNumber
          style={{ width: '100%' }}
          value={f.traffic_total_gb || 0}
          onChange={(v) => setField('traffic_total_gb', v as number)}
          min={0}
        />
      </FormField>

      <FormField label="下行带宽 (Mbps)" tip="0表示不限制">
        <InputNumber
          style={{ width: '100%' }}
          value={f.bandwidth_down_mbps || 0}
          onChange={(v) => setField('bandwidth_down_mbps', v as number)}
          min={0}
        />
      </FormField>

      <FormField label="上行带宽 (Mbps)" tip="0表示不限制">
        <InputNumber
          style={{ width: '100%' }}
          value={f.bandwidth_up_mbps || 0}
          onChange={(v) => setField('bandwidth_up_mbps', v as number)}
          min={0}
        />
      </FormField>

      <FormField label="NAT 端口数量" tip="VM 可创建的 NAT 端口转发规则数，0 表示不限制">
        <InputNumber
          style={{ width: '100%' }}
          value={f.max_port_forwards}
          min={0}
          onChange={(v) => setField('max_port_forwards', Number(v) || 0)}
        />
      </FormField>
    </SectionCard>
  )
}
