import { useEffect, useRef, useState, type JSX } from "react";
import { checkDesktopUpdate, installDesktopUpdate, type DesktopUpdateInfo } from "../lib/desktop-update";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function DesktopUpdateBanner(): JSX.Element | null {
  const [info, setInfo] = useState<DesktopUpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const check = async (): Promise<void> => {
      try {
        const next = await checkDesktopUpdate();
        if (mounted.current) {
          setInfo(next);
          if (next) setDismissed(false);
        }
      } catch {
        // 启动时的自动检查失败不打扰用户；设置页里的手动检查会显示错误。
      }
    };
    const timer = window.setTimeout(() => { void check(); }, 5000);
    const interval = window.setInterval(() => { void check(); }, CHECK_INTERVAL_MS);
    return () => {
      mounted.current = false;
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  if (!info || dismissed) return null;

  const install = async (): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      await installDesktopUpdate(info);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <div className="desktop-update-banner" role="status">
      <div>
        <strong>发现新版本 {info.version}</strong>
        <span>下载完成后会自动关闭当前客户端并安装。</span>
      </div>
      {error && <div className="error-note">{error}</div>}
      <div className="desktop-update-banner-actions">
        <button type="button" className="btn small" disabled={busy} onClick={() => setDismissed(true)}>稍后</button>
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void install()}>
          {busy ? "正在更新…" : "立即更新"}
        </button>
      </div>
    </div>
  );
}
