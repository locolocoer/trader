import { invoke } from "@tauri-apps/api/core";

export type DesktopUpdateInfo = {
  version: string;
  url: string;
  sha512?: string | null;
  size?: number | null;
};

export async function checkDesktopUpdate(): Promise<DesktopUpdateInfo | null> {
  return invoke<DesktopUpdateInfo | null>("update_check");
}

export async function installDesktopUpdate(info: DesktopUpdateInfo): Promise<void> {
  const path = await invoke<string>("update_download", {
    version: info.version,
    url: info.url,
    sha512: info.sha512 ?? null,
    size: info.size ?? null,
  });
  await invoke("update_install", { path });
}
