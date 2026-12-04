/**
 * 快速创建虚拟机（向导式）
 * 复用 VM 栏「新建虚拟机」五步流程：创建方式 → 基础信息 → 配置模板 → 高级选项 → 确认信息
 * 拦截提交后把向导载荷作为 spec/create_spec 交给用户管理的一键开通接口，
 * 配额模板只提供流量/带宽/到期等配额项，规格以表单为准。
 */
import { useCallback, useMemo, useState } from 'react'
import { Modal, Toast } from '@douyinfe/semi-ui'
import CreateVmWizard from '@/features/vm-form/CreateVmWizard'
import { quickCreateLightweightVm, type QuickCreateVmResult } from '@/api/user'
import type { RegistrationContext } from '@/features/vm-form/types'

interface QuickCreateWizardDialogProps {
  /** 目标用户（虚拟机归属） */
  username: string
  /** 目标用户的轻量云登记上下文；轻量云用户由此进入登记流程 */
  registration?: RegistrationContext
  onClose: () => void
  onSaved: () => void
}

const DEFAULT_REGISTRATION: RegistrationContext = {
  enabled: false,
  dedicated_vpc_switch_id: 0,
  dedicated_vpc_label: '',
}

export default function QuickCreateWizardDialog({
  username,
  registration,
  onClose,
  onSaved,
}: QuickCreateWizardDialogProps) {
  const [visible, setVisible] = useState(true)

  const reg = useMemo(() => registration ?? DEFAULT_REGISTRATION, [registration])

  const handleClose = useCallback(() => {
    setVisible(false)
  }, [])

  const handleCreated = useCallback(
    async (payload: any, formState: any) => {
      const quotaTemplateId = Number(formState?.quota_template_id) || 0
      if (!quotaTemplateId) {
        Toast.warning('请先在「配置模板」步骤选择配额模板')
        throw new Error('缺少配额模板')
      }
      const isClone = formState?.create_mode === 'template'
      const result = await quickCreateLightweightVm(username, {
        quota_template_id: quotaTemplateId,
        vm_name: formState?.name || undefined,
        activation_months: Number(formState?.activation_months) || 0,
        ...(isClone ? { spec: payload } : { create_spec: payload }),
      })
      showCredentialOnce(result.data)
      onSaved()
    },
    [username, onSaved],
  )

  return (
    <Modal
      visible={visible}
      onCancel={handleClose}
      afterClose={onClose}
      footer={null}
      width={1080}
      closeOnEsc={false}
      title={`快速创建虚拟机 · ${username}`}
      style={{ top: 24 }}
    >
      <CreateVmWizard
        visible={visible}
        onClose={handleClose}
        onSuccess={() => undefined}
        onCreated={handleCreated}
        interceptSubmit
        registration={reg}
      />
    </Modal>
  )
}

function showCredentialOnce(result: QuickCreateVmResult | undefined) {
  if (!result) return
  if (!result.password_generated || !result.credential_password) return
  Modal.info({
    title: '请立即保存登录密码',
    width: 480,
    content: (
      <div>
        <p>密码仅显示这一次，关闭后无法再次查看。</p>
        <p>
          服务器：<strong>{result.vm_name}</strong>
        </p>
        <p>
          用户名：<strong>{result.credential_username}</strong>
        </p>
        <p>
          密码：<strong>{result.credential_password}</strong>
        </p>
      </div>
    ),
    okText: '我已保存',
  })
}
