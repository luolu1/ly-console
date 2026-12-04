import { Banner, Button, Tabs } from '@douyinfe/semi-ui'
import { useNavigate } from 'react-router'
import { ROLES } from '@/config/constants'
import { useUserStore } from '@/stores/user'
import BridgeCreationForm from './components/BridgeCreationForm'
import PublicIpAllocationForm from './components/PublicIpAllocationForm'
import './create.css'

export default function NetworkCreatePage() {
  const isAdmin = useUserStore((state) => state.role === ROLES.admin)
  const navigate = useNavigate()

  return (
    <main className="network-create">
      <header className="network-create-header">
        <h2>创建网络</h2>
        <Button onClick={() => navigate('/network')}>返回网络列表</Button>
      </header>
      {!isAdmin ? (
        <Banner type="warning" closeIcon={null} description="仅管理员可创建宿主机网桥或分配公网 IP。" />
      ) : (
        <>
          <p>网桥创建与公网 IP 分配是独立操作，不会作为同一个事务提交。</p>
          <Tabs type="button" defaultActiveKey="bridge" keepDOM>
            <Tabs.TabPane itemKey="bridge" tab="创建桥接网桥">
              <BridgeCreationForm />
            </Tabs.TabPane>
            <Tabs.TabPane itemKey="public-ip" tab="分配公网 IP">
              <PublicIpAllocationForm />
            </Tabs.TabPane>
          </Tabs>
        </>
      )}
    </main>
  )
}
