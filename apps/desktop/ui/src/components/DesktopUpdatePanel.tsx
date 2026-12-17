import { useEffect, useState, type JSX } from "react";
import { checkDesktopUpdate, installDesktopUpdate, type DesktopUpdateInfo } from "../lib/desktop-update";

const APP_VERSION = __APP_VERSION__;

type Status = "idle" | "checking" | "current" | "available" | "downloading" | "error";

export function DesktopUpdatePanel(): JSX.Element {
  const [status, setStatus] = useState<Status>("idle");
  const [info, setInfo] = useState<DesktopUpdateInfo | null>(null);
  const [error, setError] = useState("");

  const check = async (): Promise<void> => {
    setStatus("checking");
    setError("");
    try {
      const next = await checkDesktopUpdate();
      setInfo(next);
      setStatus(next ? "available" : "current");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setStatus("error");
    }
  };

  useEffect(() => {
    void check();
  }, []);

  const install = async (): Promise<void> => {
    if (!info) return;
    setStatus("downloading");
    setError("");
    try {
      await installDesktopUpdate(info);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setStatus("error");
    }
  };

  const statusText = {
    idle: "等待检查",
    checking: "正在检查更新…",
    current: "已是最新版本",
    available: info ? `发现新版本 ${info.version}` : "发现新版本",
    downloading: "正在下载并准备安装…",
    error: "检查更新失败",
  }[status];

  return (
    <section className="panel desktop-update-panel">
      <div className="panel-head">
        <div>
          <h3>桌面端更新</h3>
          <span className="muted">从阿里云 OSS 检查 Rust 桌面端更新。</span>
        </div>
      </div>
      <div className="setting-list">
        <div><span>当前版本</span><strong>{APP_VERSION}</strong></div>
        <div><span>更新状态</span><strong>{statusText}</strong></div>
      </div>
      {error && <div className="error-note">{error}</div>}
      <div className="settings-actions">
        <button type="button" className="btn" disabled={status === "checking" || status === "downloading"} onClick={() => void check()}>
          {status === "checking" ? "检查中…" : "检查更新"}
        </button>
        {info && status === "available" && (
          <button type="button" className="btn primary" onClick={() => void install()}>
            下载并安装
          </button>
        )}
      </div>
    </section>
  );
}
