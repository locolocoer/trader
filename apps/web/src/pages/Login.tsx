import { Activity, ArrowLeft, ArrowUpRight, Cloud, Database, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

// 本地/自建部署（LOCAL_AUTH=1）时启用：没有 Kimi OAuth 凭据，改用固定账户 + 口令登录。
const LOCAL_AUTH = import.meta.env.VITE_LOCAL_AUTH === "1";
// Kimi OAuth 需要真实的平台凭据，占位凭据下这个按钮只会跳到报错页，因此默认隐藏。
const KIMI_LOGIN = import.meta.env.VITE_KIMI_LOGIN === "1";

function getOAuthUrl() {
  const kimiAuthUrl = import.meta.env.VITE_KIMI_AUTH_URL;
  const appID = import.meta.env.VITE_APP_ID;
  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const state = btoa(redirectUri);

  const url = new URL(`${kimiAuthUrl}/api/oauth/authorize`);
  url.searchParams.set("client_id", appID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "profile");
  url.searchParams.set("state", state);

  return url.toString();
}

export default function Login() {
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [password, setPassword] = useState("");

  async function handleLocalLogin() {
    setLocalBusy(true);
    setLocalError(null);
    try {
      const res = await fetch("/api/local/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        throw new Error(body.error || `登录接口返回 HTTP ${res.status}`);
      }
      window.location.href = "/";
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
      setLocalBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <main className="auth-frame">
        <section className="auth-intro">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true"><Activity size={18} /></span>
            <div><strong>多资产定投监控台</strong><span>ALLOCATION · REBALANCE · EXECUTION</span></div>
          </div>
          <div className="auth-copy">
            <span className="section-label">PORTFOLIO LINK / 01</span>
            <h1>连接你的<br /><em>投资控制台</em></h1>
            <p>登录后，在同一份账户数据上继续你的长期计划。桌面端与手机端共享持仓、收益和逐次登记记录。</p>
          </div>
          <div className="auth-visual" aria-hidden="true">
            <div className="auth-radar"><span /><span /><Activity size={30} /></div>
            <div><strong>PORTFOLIO OS</strong><small>LOCAL CACHE + CLOUD SYNC</small></div>
          </div>
        </section>
        <section className="auth-action">
          <div className="auth-access-label"><span className="status-dot" />PRIVATE ACCESS</div>
          <h2>{KIMI_LOGIN ? "使用 Kimi 账户登录" : "输入访问口令"}</h2>
          <p>当前未登录数据仍保留在此浏览器。登录后可上传并跨设备同步。</p>
          {KIMI_LOGIN && (
            <button className="auth-login" onClick={() => { window.location.href = getOAuthUrl(); }}>
              <span>使用 Kimi 登录</span><ArrowUpRight size={18} />
            </button>
          )}
          {LOCAL_AUTH && (
            <div style={{ marginTop: KIMI_LOGIN ? 12 : 0 }}>
              <input
                className="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !localBusy) handleLocalLogin(); }}
                placeholder="访问口令"
                autoComplete="current-password"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  marginBottom: 10,
                  padding: "12px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(94,234,212,0.28)",
                  background: "rgba(8,17,31,0.8)",
                  color: "inherit",
                  fontSize: 15,
                  outline: "none",
                }}
              />
              <button
                className="auth-login"
                onClick={handleLocalLogin}
                disabled={localBusy}
                title="固定账户，数据存服务器数据库"
              >
                <span>{localBusy ? "正在登录…" : "登录控制台"}</span>
                <ArrowUpRight size={18} />
              </button>
              {localError && (
                <p style={{ marginTop: 8, fontSize: 13, color: "#ff7b7b" }}>{localError}</p>
              )}
            </div>
          )}
          <div className="auth-feature-list">
            <div><Cloud size={17} /><span>桌面与手机同步</span></div>
            <div><Database size={17} /><span>持仓与收益按账户保存</span></div>
            <div><ShieldCheck size={17} /><span>不接入银行或支付账户</span></div>
          </div>
          <Link className="auth-back" to="/"><ArrowLeft size={15} />返回本机看板</Link>
        </section>
      </main>
    </div>
  );
}
