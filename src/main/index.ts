import { app, BrowserWindow, ipcMain, Menu, session, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'

const SITE = 'https://fdx.flyingfry.cn'
const COOKIE_NAME = 'kimi_sid'

interface AppState {
  cookie?: string
}

let mainWindow: BrowserWindow | null = null
let cookie = ''

function stateFile(): string {
  return path.join(app.getPath('userData'), 'state.json')
}

function loadCookie(): void {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as AppState
    cookie = typeof raw.cookie === 'string' ? raw.cookie : ''
  } catch {
    cookie = ''
  }
}

function persist(): void {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify({ cookie } satisfies AppState))
  } catch {
    // 忽略持久化失败
  }
}

async function restoreSessionCookie(): Promise<void> {
  if (!cookie) return
  const match = /^kimi_sid=(.+)$/.exec(cookie)
  if (!match) return
  try {
    await session.defaultSession.cookies.set({
      url: `${SITE}/`,
      name: COOKIE_NAME,
      value: match[1],
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'no_restriction'
    })
  } catch {
    // 忽略
  }
}

interface WindowState {
  width?: number
  height?: number
  x?: number
  y?: number
  maximized?: boolean
}

function windowStateFile(): string {
  return path.join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState(): WindowState {
  try {
    return JSON.parse(fs.readFileSync(windowStateFile(), 'utf8')) as WindowState
  } catch {
    return {}
  }
}

function saveWindowState(): void {
  if (!mainWindow) return
  try {
    const bounds = mainWindow.isMaximized() ? mainWindow.getNormalBounds() : mainWindow.getBounds()
    fs.mkdirSync(path.dirname(windowStateFile()), { recursive: true })
    fs.writeFileSync(windowStateFile(), JSON.stringify({ ...bounds, maximized: mainWindow.isMaximized() }))
  } catch {
    // 忽略
  }
}

/** 用 Chromium 网络栈请求线上接口：自动走系统代理、系统证书库，避免 Node fetch 的 TLS/代理差异 */
async function chromiumFetch(url: string, init: RequestInit): Promise<Response> {
  const ses = session.defaultSession
  return ses.fetch(url, { ...init, credentials: 'include' })
}

async function siteRequest(
  apiPath: string,
  options: { method?: string; input?: unknown } = {},
): Promise<unknown> {
  const { method = 'GET', input } = options
  let url = `${SITE}${apiPath}`
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (cookie) headers.Cookie = cookie

  let body: string | undefined
  if (method === 'GET') {
    if (input !== undefined) {
      url += `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`
    }
  } else {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({ json: input ?? null })
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 90_000)
  let response: Response
  try {
    response = await chromiumFetch(url, { method, headers, body, signal: controller.signal })
  } catch (error) {
    const cause = (error as { cause?: { code?: string; message?: string } })?.cause
    const detail = cause?.code || cause?.message || (error instanceof Error ? error.message : String(error))
    throw new Error(`网络请求失败：${detail}（代理/证书或网络不可达）`)
  } finally {
    clearTimeout(timer)
  }

  const text = await response.text()
  let json: unknown
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    throw new Error(`接口返回非 JSON（HTTP ${response.status}）`)
  }

  if (!response.ok) {
    const message =
      (json as { error?: { json?: { message?: string } } })?.error?.json?.message ??
      `请求失败（HTTP ${response.status}）`
    throw new Error(message)
  }

  const payload = (json as { result?: { data?: { json?: unknown } } })?.result?.data?.json
  return payload
}

function createWindow(): void {
  const saved = loadWindowState()

  mainWindow = new BrowserWindow({
    width: saved.width || 1320,
    height: saved.height || 860,
    x: saved.x,
    y: saved.y,
    minWidth: 1000,
    minHeight: 660,
    frame: false,
    backgroundColor: '#0b0d13',
    title: '多资产定投监控台',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  if (saved.maximized) mainWindow.maximize()

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('resize', saveWindowState)
  mainWindow.on('move', saveWindowState)
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized', true)
    saveWindowState()
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized', false)
    saveWindowState()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (input.key === 'F11') {
      mainWindow?.setFullScreen(!mainWindow.isFullScreen())
      event.preventDefault()
    } else if (input.key === 'F12') {
      mainWindow?.webContents.toggleDevTools()
      event.preventDefault()
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize()
    return true
  })
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return mainWindow.isMaximized()
  })
  ipcMain.handle('window:close', () => {
    mainWindow?.close()
    return true
  })
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false)
  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('app:openExternal', (_event, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) void shell.openExternal(url)
    return true
  })

  ipcMain.handle('backend:login', async (_event, password: string) => {
    let response: Response
    try {
      response = await chromiumFetch(`${SITE}/api/local/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ password })
      })
    } catch (error) {
      const cause = (error as { cause?: { code?: string; message?: string } })?.cause
      const detail = cause?.code || cause?.message || (error instanceof Error ? error.message : String(error))
      throw new Error(`网络请求失败：${detail}（代理/证书或网络不可达）`)
    }
    const text = await response.text()
    let json: { ok?: boolean; error?: string } = {}
    try {
      json = JSON.parse(text) as { ok?: boolean; error?: string }
    } catch {
      // ignore
    }
    if (!response.ok || !json.ok) {
      throw new Error(json.error || `登录失败（HTTP ${response.status}）`)
    }
    const headersWithCookies = response.headers as Headers & { getSetCookie?: () => string[] }
    const setCookies = headersWithCookies.getSetCookie
      ? headersWithCookies.getSetCookie()
      : [response.headers.get('set-cookie') ?? '']
    const raw = setCookies.find((value) => value.startsWith(`${COOKIE_NAME}=`)) ?? ''
    const match = /kimi_sid=([^;]+)/.exec(raw)
    if (!match) throw new Error('登录响应未返回会话 cookie')
    cookie = `${COOKIE_NAME}=${match[1]}`
    persist()
    try {
      await session.defaultSession.cookies.set({
        url: `${SITE}/`,
        name: COOKIE_NAME,
        value: match[1],
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'no_restriction'
      })
    } catch {
      // 忽略
    }
    return true
  })

  ipcMain.handle('backend:logout', async () => {
    try {
      await siteRequest('/api/trpc/auth.logout', { method: 'POST', input: null })
    } catch {
      // 即使服务端登出失败也清掉本地会话
    }
    cookie = ''
    persist()
    try {
      await session.defaultSession.cookies.remove(`${SITE}/`, COOKIE_NAME)
    } catch {
      // 忽略
    }
    return true
  })

  ipcMain.handle('backend:session', async () => {
    if (!cookie) return { authenticated: false, user: null }
    try {
      const user = await siteRequest('/api/trpc/auth.me')
      return { authenticated: true, user }
    } catch {
      return { authenticated: false, user: null }
    }
  })

  ipcMain.handle('backend:query', async (_event, apiPath: string, input?: unknown) => {
    return siteRequest(apiPath, { method: 'GET', input })
  })

  ipcMain.handle('backend:mutate', async (_event, apiPath: string, input?: unknown) => {
    return siteRequest(apiPath, { method: 'POST', input })
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)
    loadCookie()
    await restoreSessionCookie()
    registerIpc()
    createWindow()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
