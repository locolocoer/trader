import { app, BrowserWindow, ipcMain, Menu, net, session, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import path from 'node:path'
import fs from 'node:fs'

// 默认连接线上统一后端；本地联调可通过 TRADER_API_BASE=http://127.0.0.1:3000 覆盖。
const SITE = (process.env.TRADER_API_BASE || 'https://fdx.flyingfry.cn').replace(/\/+$/, '')
// 国内优先走阿里云 OSS 更新源；目录需与 .github/workflows/main.yml 的上传路径一致。
const OSS_UPDATE_URL = 'https://fryappstore.oss-cn-beijing.aliyuncs.com/nasdaq100/'
const SECURE_COOKIE = SITE.startsWith('https://')
const COOKIE_NAME = 'kimi_sid'

interface AppState {
  cookie?: string
}

interface SimpleResponse {
  status: number
  headers: Record<string, string | string[]>
  text: string
  setCookies: string[]
}

let mainWindow: BrowserWindow | null = null
let cookie = ''

function debugLog(message: string): void {
  const file = process.env.ND_DEBUG_LOG
  if (!file) return
  try { fs.appendFileSync(file, `${new Date().toISOString()} ${message}\n`) } catch { /* 忽略 */ }
}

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
      secure: SECURE_COOKIE,
      httpOnly: true,
      sameSite: SECURE_COOKIE ? 'no_restriction' : 'lax'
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

/**
 * 直接走 Chromium 的 net.request：使用系统代理与系统证书，且不受 fetch/CORS 限制。
 */
function chromiumRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<SimpleResponse> {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error: Error): void => {
      if (!settled) {
        settled = true
        reject(error)
      }
    }
    let request: Electron.ClientRequest
    try {
      request = net.request({
        method: init.method ?? 'GET',
        url,
        session: session.defaultSession,
        credentials: 'include',
        headers: init.headers ?? {}
      })
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)))
      return
    }
    let timer: NodeJS.Timeout | null = null
    const clearTimer = (): void => { if (timer) { clearTimeout(timer); timer = null } }
    timer = setTimeout(() => {
      try { request.abort() } catch { /* 忽略 */ }
      fail(new Error('请求超时（90 秒）'))
    }, 90_000)
    request.on('error', (error) => { clearTimer(); fail(new Error(error.message || String(error))) })
    request.on('abort', () => { clearTimer(); fail(new Error('请求被中止')) })
    request.on('response', (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })
      response.on('end', () => {
        clearTimer()
        if (settled) return
        settled = true
        const headers = response.headers as Record<string, string | string[]>
        const setCookies = Object.entries(headers)
          .filter(([key]) => key.toLowerCase() === 'set-cookie')
          .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
        resolve({
          status: response.statusCode,
          headers,
          text: Buffer.concat(chunks).toString('utf8'),
          setCookies
        })
      })
      response.on('error', (error) => { clearTimer(); fail(error instanceof Error ? error : new Error(String(error))) })
    })
    if (init.body !== undefined) request.write(init.body)
    request.end()
  })
}

async function siteRequest(
  apiPath: string,
  options: { method?: string; input?: unknown } = {},
): Promise<unknown> {
  const { method = 'GET', input } = options
  // 允许调用方传 'portfolio.get' 这样的 tRPC 方法名，也允许传完整 '/api/trpc/portfolio.get'
  const normalizedPath = apiPath.startsWith('/')
    ? apiPath
    : `/api/trpc/${apiPath}`
  let url = `${SITE}${normalizedPath}`
  const headers: Record<string, string> = { Accept: 'application/json' }

  let body: string | undefined
  if (method === 'GET') {
    if (input !== undefined) {
      url += `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`
    }
  } else {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({ json: input ?? null })
  }

  let response: SimpleResponse
  try {
    response = await chromiumRequest(url, { method, headers, body })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`网络请求失败：${detail}`)
  }

  let json: unknown
  try {
    json = response.text ? JSON.parse(response.text) : null
  } catch {
    throw new Error(`接口返回非 JSON（HTTP ${response.status}）`)
  }

  if (response.status < 200 || response.status >= 300) {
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
    backgroundColor: '#f5f5f7',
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

interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'dev'
  version?: string
  percent?: number
  message?: string
}

let updateStatus: UpdateStatus = { state: 'idle' }
let currentFeed: 'oss' | 'github' = 'oss'

function sendUpdateStatus(status: UpdateStatus): void {
  updateStatus = status
  mainWindow?.webContents.send('update:status', status)
}

function useOssFeed(): void {
  currentFeed = 'oss'
  autoUpdater.setFeedURL({ provider: 'generic', url: OSS_UPDATE_URL })
}

function useGitHubFeed(): void {
  currentFeed = 'github'
  autoUpdater.setFeedURL({ provider: 'github', owner: 'locolocoer', repo: 'trader' })
}

function setupAutoUpdater(): void {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  useOssFeed()
  autoUpdater.on('checking-for-update', () => sendUpdateStatus({ state: 'checking' }))
  autoUpdater.on('update-available', (info) => sendUpdateStatus({ state: 'available', version: info.version }))
  autoUpdater.on('update-not-available', (info) => sendUpdateStatus({ state: 'not-available', version: info.version }))
  autoUpdater.on('download-progress', (progress) => sendUpdateStatus({
    state: 'downloading',
    percent: Math.round(progress.percent),
    message: `${(progress.transferred / 1048576).toFixed(1)}/${(progress.total / 1048576).toFixed(1)} MB`
  }))
  autoUpdater.on('update-downloaded', (info) => sendUpdateStatus({ state: 'downloaded', version: info.version }))
  autoUpdater.on('error', (error) => {
    const message = error instanceof Error ? error.message : String(error)
    if (currentFeed === 'oss') {
      debugLog(`[Updater] OSS 更新源失败，回退到 GitHub：${message}`)
      useGitHubFeed()
      void autoUpdater.checkForUpdates().catch(() => {
        // GitHub 的错误由下一次 error 事件上报，避免覆盖回退检查的状态。
      })
      return
    }
    sendUpdateStatus({ state: 'error', message })
  })
}

async function checkForUpdatesNow(): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    const status: UpdateStatus = { state: 'dev', message: '开发模式不检查更新' }
    sendUpdateStatus(status)
    return status
  }
  const feedAtStart = currentFeed
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    if (feedAtStart === 'oss' && currentFeed === 'github') {
      // error 事件已开始回退 GitHub，别用 OSS 的旧错误覆盖回退状态。
      return updateStatus
    }
    sendUpdateStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) })
  }
  return updateStatus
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

  ipcMain.handle('update:check', async () => checkForUpdatesNow())
  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return false
    setImmediate(() => autoUpdater.quitAndInstall())
    return true
  })
  ipcMain.handle('update:status', () => updateStatus)

  ipcMain.handle('backend:login', async (_event, password: string) => {
    let response: SimpleResponse
    try {
      response = await chromiumRequest(`${SITE}/api/local/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ password })
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`网络请求失败：${detail}`)
    }
    let json: { ok?: boolean; error?: string } = {}
    try {
      json = JSON.parse(response.text) as { ok?: boolean; error?: string }
    } catch {
      // ignore
    }
    if (response.status < 200 || response.status >= 300 || !json.ok) {
      throw new Error(json.error || `登录失败（HTTP ${response.status}）`)
    }
    const raw = response.setCookies.find((value) => value.startsWith(`${COOKIE_NAME}=`)) ?? ''
    let token = /kimi_sid=([^;]+)/.exec(raw)?.[1] ?? ''
    if (!token) {
      try {
        const stored = await session.defaultSession.cookies.get({ url: `${SITE}/`, name: COOKIE_NAME })
        token = stored[0]?.value ?? ''
      } catch {
        // 忽略
      }
    }
    if (!token) throw new Error('登录响应未返回会话 cookie')
    cookie = `${COOKIE_NAME}=${token}`
    persist()
    try {
      await session.defaultSession.cookies.set({
        url: `${SITE}/`,
        name: COOKIE_NAME,
        value: token,
        path: '/',
        secure: SECURE_COOKIE,
        httpOnly: true,
        sameSite: SECURE_COOKIE ? 'no_restriction' : 'lax'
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

debugLog('main loaded; packaged=' + app.isPackaged)
const gotLock = app.requestSingleInstanceLock()
debugLog('gotLock=' + gotLock)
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
    debugLog('whenReady')
    Menu.setApplicationMenu(null)
    loadCookie()
    await restoreSessionCookie()
    setupAutoUpdater()
    registerIpc()
    createWindow()
    debugLog('window created')
    if (app.isPackaged) {
      setTimeout(() => { void checkForUpdatesNow() }, 5000)
      setInterval(() => { void checkForUpdatesNow() }, 6 * 60 * 60 * 1000)
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
