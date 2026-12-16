import { Activity, ArrowLeft } from "lucide-react";
import { Link } from "react-router";

export default function NotFound() {
  return (
    <div className="auth-shell">
      <main className="error-frame">
        <div className="brand-mark" aria-hidden="true"><Activity size={18} /></div>
        <span className="section-label">SIGNAL LOST / 404</span>
        <h1>404</h1>
        <h2>未找到这个页面</h2>
        <p>当前地址没有对应的控制台视图，请返回主看板继续操作。</p>
        <Link className="auth-login" to="/"><ArrowLeft size={17} /><span>返回投资控制台</span></Link>
      </main>
    </div>
  );
}
