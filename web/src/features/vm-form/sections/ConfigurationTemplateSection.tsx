import { useEffect, useId } from 'react'
import { Link } from 'react-router'
import { Banner, Button, Select } from '@douyinfe/semi-ui'
import { IconRefresh, IconServer } from '@douyinfe/semi-icons'
import { useVmFormScope } from '../scopeContext'
import SectionCard from './SectionCard'
import FormField from './FormField'
import './configuration-template.css'

export default function ConfigurationTemplateSection() {
  const { form, options, ctx } = useVmFormScope()
  const { loadConfigurationTemplates } = options
  const labelId = useId()
  const required = ctx.isAdmin && !ctx.registration.enabled && (form.form.create_mode === 'iso' || form.form.create_mode === 'import')

  useEffect(() => { void loadConfigurationTemplates() }, [loadConfigurationTemplates])

  return (
    <div className="qvm-vf-configuration-template"><SectionCard title="配置 / 资源模板" icon={<IconServer />} extra={<Button icon={<IconRefresh />} aria-label="刷新配置模板" size="small" loading={options.configurationTemplatesLoading} onClick={() => void loadConfigurationTemplates()} />}>
      <FormField label={<span id={labelId}>配置模板</span>} required={required} tip="应用 CPU、内存、磁盘和网络预设，不会选择或替换安装 ISO、导入磁盘或克隆源。应用后可调整配置。">
        <Select<number>
          style={{ width: '100%' }}
          aria-labelledby={labelId}
          value={form.configurationTemplate?.id}
          placeholder={required ? '请选择配置模板（必选）' : '可选：应用配置模板'}
          filter
          showClear
          loading={options.configurationTemplatesLoading}
          disabled={options.configurationTemplatesLoading}
          optionList={options.configurationTemplates.map((template) => ({ value: template.id, label: `${template.displayName} (${template.preset.vcpu} 核 / ${template.preset.ram} GB / ${template.preset.disk_size} GB)` }))}
          onChange={(value) => form.applyConfigurationTemplate(typeof value === 'number' ? options.configurationTemplates.find((template) => template.id === value) || null : null)}
          emptyContent="暂无可用配置模板"
        />
      </FormField>
      {options.configurationTemplatesError && <Banner type="warning" closeIcon={null} description={options.configurationTemplatesError} />}
      {!options.configurationTemplatesLoading && options.configurationTemplates.length === 0 && <p className="qvm-vf-tip">暂无可用配置模板。<Link to="/quota-template" target="_blank" rel="noopener noreferrer">管理 / 创建配置模板</Link>，完成后刷新。</p>}
      {form.configurationTemplate && <p className="qvm-vf-tip">已应用：{form.configurationTemplate.displayName}{form.configurationTemplate.description ? `。${form.configurationTemplate.description}` : ''}</p>}
      {form.configurationTemplate && <p className="qvm-vf-tip">模板中的磁盘挂载路径和 IP 白名单会一并应用，创建前请核对每台虚拟机的网络与挂载设置。</p>}
      {form.form.create_mode === 'import' && <Banner type="info" closeIcon={null} description="磁盘导入使用源镜像的实际容量；当前导入接口不支持按配置模板调整容量或创建额外空白磁盘。CPU、内存和网络预设仍会应用。" />}
    </SectionCard></div>
  )
}
