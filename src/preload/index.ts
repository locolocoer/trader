import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

const api = {
  window: {
    minimize: (): Promise<boolean> => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: (): Promise<boolean> => ipcRenderer.invoke('window:toggleMaximize'),
    close: (): Promise<boolean> => ipcRenderer.invoke('window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:isMaximized'),
    onMaximizedChange: (callback: (maximized: boolean) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, maximized: boolean): void => callback(maximized)
      ipcRenderer.on('window:maximized', handler)
      return () => ipcRenderer.removeListener('window:maximized', handler)
    }
  },
  app: {
    getVersion: (): Promise<string> => ipcRenderer.invoke('app:getVersion'),
    openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('app:openExternal', url)
  },
  updater: {
    check: (): Promise<unknown> => ipcRenderer.invoke('update:check'),
    install: (): Promise<boolean> => ipcRenderer.invoke('update:install'),
    status: (): Promise<unknown> => ipcRenderer.invoke('update:status'),
    onStatus: (callback: (status: unknown) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, status: unknown): void => callback(status)
      ipcRenderer.on('update:status', handler)
      return () => ipcRenderer.removeListener('update:status', handler)
    }
  },
  backend: {
    login: (password: string): Promise<boolean> => ipcRenderer.invoke('backend:login', password),
    logout: (): Promise<boolean> => ipcRenderer.invoke('backend:logout'),
    session: (): Promise<{ authenticated: boolean; user: unknown }> => ipcRenderer.invoke('backend:session'),
    query: (path: string, input?: unknown): Promise<unknown> => ipcRenderer.invoke('backend:query', path, input),
    mutate: (path: string, input?: unknown): Promise<unknown> => ipcRenderer.invoke('backend:mutate', path, input)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type DesktopApi = typeof api
