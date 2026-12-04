import { useCallback, useRef, useState } from 'react'
import { getQuotaTemplateList } from '@/api/quota-template'
import { parseConfigurationTemplates } from './configurationTemplate'
import type { ConfigurationTemplateOption } from './configurationTemplate'

export function useConfigurationTemplates() {
  const [configurationTemplates, setConfigurationTemplates] = useState<ConfigurationTemplateOption[]>([])
  const [configurationTemplatesLoading, setLoading] = useState(false)
  const [configurationTemplatesError, setError] = useState('')
  const request = useRef<Promise<void> | null>(null)

  const loadConfigurationTemplates = useCallback(() => {
    if (request.current) return request.current
    setLoading(true)
    const nextRequest = (async () => {
      try {
        const response: unknown = await getQuotaTemplateList(true)
        const catalog = parseConfigurationTemplates(response)
        setConfigurationTemplates(catalog.templates)
        setError(catalog.issues.length > 0 ? `部分配置模板不可用：${catalog.issues.join('；')}` : '')
      } catch (error) {
        if (!(error instanceof Error)) throw error
        setConfigurationTemplates([])
        setError(`配置模板读取失败：${error.message}`)
      } finally {
        setLoading(false)
        request.current = null
      }
    })()
    request.current = nextRequest
    return nextRequest
  }, [])

  return { configurationTemplates, configurationTemplatesLoading, configurationTemplatesError, loadConfigurationTemplates }
}
