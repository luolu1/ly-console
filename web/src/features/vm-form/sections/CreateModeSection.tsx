/**
 * 创建方式选择分区（向导第 1 步）
 * ISO 镜像安装 / 磁盘镜像克隆两卡片选择。
 */
import { IconCopy, IconDisc } from '@douyinfe/semi-icons'
import { useVmFormScope } from '../scopeContext'
import type { VmCreateMode } from '../types'

const MODE_CARDS: { mode: VmCreateMode; icon: React.ReactNode; title: string; desc: string }[] = [
  {
    mode: 'iso',
    icon: <IconDisc size="extra-large" />,
    title: 'ISO 镜像安装',
    desc: '使用安装 ISO 全新安装操作系统，适合全新部署',
  },
  {
    mode: 'template',
    icon: <IconCopy size="extra-large" />,
    title: '磁盘镜像克隆',
    desc: '基于磁盘镜像快速克隆，适合批量部署',
  },
]

interface CreateModeSectionProps {
  /** 选择方式后的回调（向导进入下一步） */
  onSelect: (mode: VmCreateMode) => void
}

export default function CreateModeSection({ onSelect }: CreateModeSectionProps) {
  const { form } = useVmFormScope()

  return (
    <div className="qvm-vf-mode-cards">
      {MODE_CARDS.map((card) => (
        <div
          key={card.mode}
          className={`qvm-vf-mode-card${form.form.create_mode === card.mode ? ' selected' : ''}`}
          onClick={() => onSelect(card.mode)}
        >
          <div className="qvm-vf-mode-card-icon">{card.icon}</div>
          <div className="qvm-vf-mode-card-title">{card.title}</div>
          <div className="qvm-vf-mode-card-desc">{card.desc}</div>
        </div>
      ))}
    </div>
  )
}
