import type { JSX } from 'react'
import type { PortfolioSnapshot, SessionUser } from '../lib/types'
import { api } from '../lib/api'

export default function MethodPage({ user, version, snapshot, updateStatus, onCheckUpdate, onInstallUpdate, onLogout }: {
  user: SessionUser | null
  version: string
  snapshot: PortfolioSnapshot | null
  updateStatus: UpdateStatus
  onCheckUpdate: () => void
  onInstallUpdate: () => void
  onLogout: () => void
}): JSX.Element {
  const updateText: Record<UpdateStatus['state'], string> = {
    idle: '尚未检查',
    checking: '正在检查更新…',
    available: `发现新版本 ${updateStatus.version ?? ''}，正在自动下载…`,
    'not-available': '已是最新版本',
    downloading: `正在下载更新 ${updateStatus.percent ?? 0}% ${updateStatus.message ?? ''}`,
    downloaded: `新版本 ${updateStatus.version ?? ''} 已下载，重启安装后生效`,
    error: `检查更新失败：${updateStatus.message ?? '未知错误'}`,
    dev: '开发模式不检查更新'
  }
  const exportJson = (): void => {
    if (!snapshot) return
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), revision: snapshot.revision, payload: snapshot.payload }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `portfolio-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="page">
      <section className="panel">
        <div className="panel-head"><h3>账户与同步</h3></div>
        <div className="kv-list">
          <div><span>登录用户</span><strong>{user?.name ?? '—'}</strong></div>
          <div><span>账户 ID</span><strong>{user?.unionId ?? '—'}</strong></div>
          <div><span>云端修订号</span><strong>{snapshot ? snapshot.revision : '—'}</strong></div>
          <div><span>最近同步</span><strong>{snapshot ? snapshot.updatedAt : '—'}</strong></div>
          <div><span>客户端版本</span><strong>{version || '1.0.0'}</strong></div>
        </div>
        <p className="note">
          本客户端与网页版（https://fdx.flyingfry.cn）共用同一个账户与同一份云端数据：
          在桌面端修改持仓/可投资金后保存，会通过 `portfolio.save` 按修订号写入，网页端刷新即可看到；
          网页端的修改也会在本客户端刷新时同步过来。如果两个版本同时修改，会提示冲突并避免静默覆盖。
        </p>
        <div className="button-row">
          <button className="btn" onClick={exportJson} disabled={!snapshot}>导出 JSON 备份</button>
          <button className="btn" onClick={() => void api.openExternal('https://fdx.flyingfry.cn/')}>在浏览器打开网站</button>
          <button className="btn danger" onClick={onLogout}>退出登录</button>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><h3>说明</h3></div>
        <ul className="tips">
          <li>行情、走势、模拟盘数据均实时调用线上接口，不另存历史。</li>
          <li>会话 cookie 保存在本机用户目录，登出会清除；密码只用于换取会话，不落盘。</li>
          <li>“今日执行”沿用网站的低配优先分配规则；“资产配置”保存后会按修订号同步到云端。</li>
          <li>模拟盘为虚拟账户，不连接券商、不产生真实交易。</li>
        </ul>
      </section>
      <section className="panel">
        <div className="panel-head"><h3>自动更新</h3></div>
        <div className="kv-list">
          <div><span>当前版本</span><strong>{version || '1.0.0'}</strong></div>
          <div><span>更新状态</span><strong>{updateText[updateStatus.state] ?? updateStatus.state}</strong></div>
        </div>
        <p className="note">启动后会自动检查 GitHub Release 的新版本并后台下载；下载完成后会提示重启安装，也可以在退出时自动安装。</p>
        <div className="button-row">
          <button className="btn" onClick={onCheckUpdate} disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}>检查更新</button>
          {updateStatus.state === 'downloaded' && <button className="btn primary" onClick={onInstallUpdate}>立即重启安装</button>}
        </div>
      </section>
    </div>
  )
}
