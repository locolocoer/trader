export {}

declare global {
  interface DesktopApi {
    window: {
      minimize: () => Promise<boolean>
      toggleMaximize: () => Promise<boolean>
      close: () => Promise<boolean>
      isMaximized: () => Promise<boolean>
      onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
    }
    app: {
      getVersion: () => Promise<string>
      openExternal: (url: string) => Promise<boolean>
    }
    updater: {
      check: () => Promise<UpdateStatus>
      install: () => Promise<boolean>
      status: () => Promise<UpdateStatus>
      onStatus: (callback: (status: UpdateStatus) => void) => () => void
    }
    backend: {
      login: (password: string) => Promise<boolean>
      logout: () => Promise<boolean>
      session: () => Promise<{ authenticated: boolean; user: unknown }>
      query: (path: string, input?: unknown) => Promise<unknown>
      mutate: (path: string, input?: unknown) => Promise<unknown>
    }
  }

  interface Window {
    api: DesktopApi
  }

  interface UpdateStatus {
    state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'dev'
    version?: string
    percent?: number
    message?: string
  }
}
