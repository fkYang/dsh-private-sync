import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath, mkdir, writeFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { packPath, restorePath } from './archive.js'
import { listCredentialItems, remoteCredentialItem } from './credential-items.js'
import { runSync } from './sync.js'

export const name = 'dsh-private-sync'
export const inject = ['connection', 'credentials', 'configEditor', 'profileContext', 'pluginManager']
const secretKey = `${name}/github-backup`
const defaults = { repo: '', branch: '', folder: 'backups/dsh', selected: [], paths: [], intervalMinutes: 0 }
const pathCategories = new Set(['file', 'skill', 'prompt', 'preset', 'workflow', 'mcp'])
const hash = value => createHash('sha256').update(value).digest('hex')
const bytes = value => Buffer.from(JSON.stringify(value))
const kindOf = id => id.split(':', 1)[0]
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
const busyProfiles = new Set()

function strings(values) {
  if (!Array.isArray(values) || values.length > 2000 || values.some(id => typeof id !== 'string' || !id.length || id.length > 2048)) throw new Error('项目选择无效')
  return [...new Set(values)]
}
function settingsOf(input = {}, profileDir) {
  const { repo, folder, branch, selected, paths, intervalMinutes } = { ...defaults, ...input }
  if (!Number.isInteger(intervalMinutes) || intervalMinutes < 0 || intervalMinutes > 1440) throw new Error('自动同步间隔应为 0 到 1440 的整数分钟，0 表示关闭')
  if (![repo, folder, branch].every(v => typeof v === 'string' && v.length < 1024)) throw new Error('仓库设置无效')
  if (!Array.isArray(paths) || paths.length > 256) throw new Error('最多可绑定 256 项资料')
  const labels = new Set()
  const bindings = paths.map(binding => {
    const label = binding?.label?.trim()
    if (!label || label.length > 200 || labels.has(label) || typeof binding.path !== 'string' || !path.isAbsolute(binding.path)) throw new Error('资料需使用唯一名称和本机绝对路径')
    labels.add(label)
    const target = path.resolve(binding.path)
    const contains = (outer, inner) => { const rel = path.relative(outer, inner); return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) }
    const home = process.env.DSH_HOME || path.dirname(path.dirname(profileDir))
    const blocked = [profileDir, path.join(home, '.credentials.yaml'), path.join(profileDir, name)]
    if (blocked.some(location => contains(target, location)) || contains(path.join(profileDir, name), target) || /(?:^|[\\/])\.credentials\.ya?ml(?:$|[\\/])/i.test(target)) throw new Error('请选择具体资料，凭据请在凭据列表中选择')
    const category = binding.category === undefined ? 'file' : binding.category
    if (!pathCategories.has(category)) throw new Error('资料类型无效')
    return { label, path: target, category }
  })
  return { repo: repo.trim(), folder: folder.trim(), branch: branch.trim(), selected: strings(selected), paths: bindings, intervalMinutes }
}
async function ifPresent(read) {
  try { return await read() } catch (error) { if (error.code === 'ENOENT') return null; throw error }
}
async function saveJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${randomUUID()}.tmp`
  await writeFile(temp, bytes(value), { flag: 'wx', mode: 0o600 })
  await rename(temp, file)
}
function validateExpressions(next, old) {
  if (next === null || typeof next !== 'object') return
  for (const [key, value] of Object.entries(next)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('配置键无效')
    if (key === '__jsExpr' && !isDeepStrictEqual(next, old)) throw new Error('配置含有与本机不同的可执行表达式，请手工核对')
    validateExpressions(value, old && Object.hasOwn(old, key) ? old[key] : undefined)
  }
}
function packageItem(storage, pkg, directory, meta) {
  if (!packageName.test(pkg) || pkg === name) return undefined
  const id = `plugin:${pkg}`
  const staging = path.join(storage, 'restored', hash(id).slice(0, 24))
  const title = displayText(meta?.title) || pkg
  const description = displayText(meta?.description)
  return { id, kind: 'plugin', ownerPackage: pkg, label: title, description: [description, `插件包 ${pkg}，恢复后通过「添加插件」安装。`].filter(Boolean).join(' '),
    read: () => ifPresent(() => packPath(directory || staging, { packageFiles: true })),
    async write(data, expected) {
      const archive = JSON.parse(data.toString('utf8'))
      const manifest = archive.entries?.find(entry => entry.name === 'package.json' && entry.type === 'file')
      if (archive.type !== 'directory' || !manifest || JSON.parse(Buffer.from(manifest.data, 'base64')).name !== pkg) throw new Error('插件包名称与清单不一致')
      await restorePath(staging, data, { expected: directory ? undefined : expected, packageFiles: true })
      return `插件 ${pkg} 已解包至 ${staging}，可通过 DSH 添加插件安装`
    },
    staged: Boolean(directory && path.resolve(directory) !== path.resolve(staging)),
  }
}
function displayText(value) {
  return typeof value === 'string' ? value : value?.zh ?? value?.['zh-cn'] ?? value?.en
}

function modulePackage(moduleName) {
  const root = moduleName.split('/').slice(0, moduleName.startsWith('@') ? 2 : 1).join('/')
  return packageName.test(root) ? root : undefined
}

function configItem(ctx, entry, storage, { meta, system, repeated, ownerPackage }) {
  const { name: moduleName, id: row } = entry.options
  const id = `config:${encodeURIComponent(moduleName)}/${encodeURIComponent(row)}`
  const encode = config => bytes({ version: 1, moduleName, row, config })
  const manager = moduleName === '@deepseek-ai/dsh-plugin-manager'
  const title = manager ? '插件管理器' : displayText(meta?.title) || moduleName.replace(/^@deepseek-ai\/(?:dsh-|cordis-plugin-)?/, '')
  const purpose = manager ? '管理插件安装时使用的软件源、连接超时和包管理器等设置。' : displayText(meta?.description) || (system ? 'DSH 内置模块的运行设置。' : '此插件实例保存的设置。')
  return { id, kind: system ? 'systemConfig' : 'config', ownerPackage: system ? undefined : ownerPackage, instanceId: system ? undefined : row, label: repeated ? `${title}（${row}）` : title,
    description: `${purpose} 模块 ${moduleName}，实例 ${row}。`,
    read: async () => encode(entry.options.config ?? {}),
    async write(data, expected) {
      const saved = JSON.parse(data.toString('utf8'))
      if (saved.version !== 1 || saved.moduleName !== moduleName || saved.row !== row || !saved.config || typeof saved.config !== 'object' || Array.isArray(saved.config)) throw new Error('配置实例与备份不匹配')
      const before = structuredClone(entry.options.config ?? {})
      if (expected !== undefined && !isDeepStrictEqual(expected, encode(before))) throw new Error('本机配置已改变，请重新预览')
      validateExpressions(saved.config, before)
      const backup = path.join(storage, 'config-backups', `${hash(id).slice(0, 16)}-${randomUUID()}.json`)
      await saveJson(backup, before)
      await ctx.configEditor.edit(entry, current => {
        if (!isDeepStrictEqual(before, current)) throw new Error('本地配置已改变，请重新预览')
        return saved.config
      })
      return `配置原件保存在 ${backup}`
    },
  }
}
async function catalog(ctx, settings, storage) {
  const items = new Map()
  const add = item => { if (item) items.set(item.id, item) }
  for (const binding of settings.paths) add({
    id: `file:${binding.label}`, label: binding.label, kind: binding.category, description: binding.path,
    read: () => ifPresent(() => packPath(binding.path)),
    async write(data, expected) {
      const { backup } = await restorePath(binding.path, data, { expected })
      return backup ? `原件保存在 ${backup}` : undefined
    },
  })
  const [bundles, plugins] = await Promise.all([ctx.pluginManager.listBundles(), ctx.pluginManager.listPlugins()])
  const metadata = new Map(plugins.map(plugin => [plugin.entryId, plugin.meta]))
  const origins = new Map()
  for (const bundle of bundles) {
    for (const row of bundle.rows ?? []) {
      if (row.entryId) origins.set(row.entryId, bundle)
    }
  }
  const entries = ctx.configEditor.entries().filter(entry => !entry.options.group && entry.options.name !== name && entry.fiber?.state === 2 && !entry.disabled)
  const counts = new Map()
  for (const { options } of entries) counts.set(options.name, (counts.get(options.name) ?? 0) + 1)
  for (const entry of entries) {
    const moduleName = entry.options.name
    const bundle = origins.get(entry.id)
    const system = bundle ? bundle.availability === 'installation' : /^(?:@deepseek-ai\/|cordis:)/.test(moduleName)
    const ownerPackage = bundle?.name ?? modulePackage(moduleName)
    add(configItem(ctx, entry, storage, { meta: metadata.get(entry.id), system, ownerPackage, repeated: counts.get(moduleName) > 1 }))
  }
  for (const bundle of bundles) {
    if (!bundle.installed || bundle.availability !== 'profile' || !packageName.test(bundle.name) || bundle.name === name) continue
    const dir = await ifPresent(() => realpath(path.join(ctx.profileContext.dir, 'node_modules', ...bundle.name.split('/'))))
    if (dir) add(packageItem(storage, bundle.name, dir, bundle.meta))
  }
  for (const item of await listCredentialItems(ctx)) add(item)
  return items
}
function publicItem({ id, kind, label, description, ownerPackage, instanceId }) {
  return { id, kind, label, description, ownerPackage, instanceId }
}

export function apply(ctx, config = {}) {
  const profile = ctx.profileContext.dir
  const storage = path.join(profile, name)
  const plans = new Map()
  const secrets = async () => (await ctx.credentials.readRecord(secretKey))?.payload || {}
  const settings = () => settingsOf(ctx.fiber.entry?.options.config?.settings ?? config.settings, profile)
  const statusFile = path.join(storage, 'auto-sync-status.json')
  let latestStatus
  let timer
  let stopped = false
  const lifetime = new AbortController()
  async function lastAutoSync() {
    return latestStatus ?? JSON.parse((await ifPresent(() => readFile(statusFile, 'utf8'))) ?? '{"lastAt":null,"lastMessage":""}')
  }
  function schedule() {
    clearTimeout(timer)
    const minutes = settings().intervalMinutes
    if (stopped || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return
    timer = setTimeout(tick, minutes * 60_000)
    timer.unref?.()
  }
  async function tick() {
    try {
      if (stopped || busyProfiles.has(profile)) return
      let message
      try {
        const result = await dispatch({}, true)
        message = result.message
      } catch (error) { message = error.message || '自动同步失败' }
      if (stopped) return
      latestStatus = { lastAt: new Date().toISOString(), lastMessage: message }
      try { await saveJson(statusFile, latestStatus) }
      catch { latestStatus.lastMessage += '（本机状态保存失败）' }
    } finally { if (!stopped) schedule() }
  }
  async function dispatch(request, automatic = false) {
    const action = automatic ? 'auto' : request.action
    if (action === 'autoStatus') return { autoSync: await lastAutoSync() }
    const current = settings()
    if (action === 'state') {
      const local = await catalog(ctx, current, storage)
      const stored = await secrets()
      return { settings: current, items: [...local.values()].map(publicItem), hasToken: Boolean(stored.token), hasPassphrase: Boolean(stored.passphrase), autoSync: await lastAutoSync() }
    }
    if (busyProfiles.has(profile)) throw new Error('当前配置正在同步或保存，请稍后再试')
    busyProfiles.add(profile)
    try {
      if (action === 'save') {
        const next = settingsOf(request.settings, profile)
        const patch = {}
        for (const field of ['token','passphrase']) if (request[field] !== undefined && request[field] !== '') {
          if (typeof request[field] !== 'string' || request[field].length > 8192) throw new Error('凭据格式无效')
          patch[field] = request[field]
        }
        if (Object.keys(patch).length) await ctx.credentials.modifyRecord(secretKey, async old => ({kind: 'grant', payload: {...old?.payload, ...patch}}))
        if (!isDeepStrictEqual(current, next)) await ctx.configEditor.edit(ctx.fiber.entry, prev => ({ ...prev, settings: next }))
        if (!stopped && next.intervalMinutes !== current.intervalMinutes) schedule()
        return { message: '设置已保存' }
      }
      if (automatic && !current.selected.length) return { message: '未选择项目，已跳过自动同步' }
      if (!automatic && !['test','preview','push','pullPreview','pull'].includes(action)) throw new Error('未知同步操作')
      const stored = await secrets()
      const options = {repo: current.repo, branch: current.branch, folder: current.folder, token: stored.token, passphrase: stored.passphrase}
      if (automatic) options.fetchImpl = (url, init) => globalThis.fetch(url, {
        ...init, signal: AbortSignal.any([lifetime.signal, init.signal]),
      })
      const head = await runSync({...options, mode: 'test'})
      if (action === 'test') return {message: `已连接 ${current.repo} · ${head.branch}（读取成功）`}
      options.branch = head.branch
      const target = hash(JSON.stringify([current.repo.toLowerCase(), head.branch, current.folder]))
      const stateFile = path.join(storage, 'baselines', target + '.json')
      options.baseline = JSON.parse((await ifPresent(() => readFile(stateFile, 'utf8'))) ?? '{}')
      const local = await catalog(ctx, current, storage)
      const restoring = action === 'pullPreview' || action === 'pull'
      const remote = new Map()
      if (restoring) {
        const listed = await runSync({...options, mode:'list', expectedHead:head.head})
        for (const item of listed.remoteItems) remote.set(item.id, item)
      }
      const ids = strings(request.selected ?? (restoring ? [...remote.keys()] : current.selected))
      const listing = action === 'pullPreview' && request.selected === undefined
      if (listing) {
        return { items: [...remote.values()].map(saved => {
          const kind = kindOf(saved.id)
          const item = local.get(saved.id)
            ?? (kind === 'plugin' ? packageItem(storage, saved.id.slice(7)) : undefined)
            ?? (kind === 'credential' ? remoteCredentialItem(ctx, saved.id) : undefined)
          const description = item?.description ?? (kind === 'config'
            ? '请先在本机安装并启用对应插件实例'
            : kind === 'file' ? '请在「内容设置」中用相同名称绑定本机路径' : '本机没有可恢复此项目的位置')
          return { ...saved, ...(item && publicItem(item)), label: local.get(saved.id)?.label ?? saved.label,
            kind: item?.kind ?? saved.kind ?? kind,
            status: 'available', action: item ? 'download' : 'unavailable', description }
        }) }
      }
      if (!ids.length) throw new Error('请至少选择一个项目')
      const applying = action === 'push' || action === 'pull'
      const plan = applying ? plans.get(request.revision) : undefined
      if (applying && (!plan || plan.expires < Date.now() || plan.head !== head.head || plan.target !== target || plan.restoring !== restoring || !isDeepStrictEqual([...ids].sort(), plan.ids))) throw new Error('预览已失效，请重新预览所选项目')
      const adapters = new Map()
      const items = []
      const unavailable = []
      let inputBytes = 0
      for (const id of ids) {
        let item = local.get(id)
        const saved = remote.get(id)
        if (restoring && !saved) throw new Error('所选远端项目已不存在，请重新预览')
        if (!item && saved && kindOf(id) === 'plugin') item = packageItem(storage, id.slice(7))
        if (!item && saved && kindOf(id) === 'credential') item = remoteCredentialItem(ctx, id, saved.label)
        if (!item) {
          if (action === 'pullPreview') { unavailable.push({id, label:saved?.label || id, kind:kindOf(id), status:'remote-only', action:'unavailable', description:'请先安装对应插件，或用同一资料名称绑定本机路径'}); continue }
          throw new Error(`项目尚未绑定或不可用：${saved?.label || id}`)
        }
        const data = await item.read()
        inputBytes += data?.length || 0
        if (inputBytes > 128 * 1024 * 1024) throw new Error('此次选择超过 128 MiB，请分批同步')
        items.push({ ...publicItem(item), data })
        adapters.set(id, item)
      }
      const fingerprint = hash(bytes(items.map(({id,data}) => [id, local.get(id)?.description ?? '', data === null ? null : hash(data)]).sort(([a],[b]) => a < b ? -1 : 1)))
      if (applying && plan.fingerprint !== fingerprint) throw new Error('本机内容自预览后已改变，请重新预览')
      const resolutions = request.resolutions ?? {}
      for (const [id, resolution] of Object.entries(resolutions)) if (!adapters.has(id) || !['local','remote'].includes(resolution)) throw new Error('冲突处理选项无效')
      const mode = automatic || action === 'push' ? 'sync' : action === 'pull' ? 'restore' : 'preview'
      const result = await runSync({...options, mode, items, resolutions, expectedHead:head.head, previewMode: restoring ? 'restore' : undefined})
      const changes = result.changes.map(row => {
        const item = adapters.get(row.id)
        return { ...(restoring && item ? publicItem(item) : {}), ...row, kind: item?.kind ?? kindOf(row.id) }
      }).concat(unavailable)
      if (mode === 'preview') {
        for (const [key, value] of plans) if (value.expires < Date.now()) plans.delete(key)
        if (plans.size >= 32) plans.delete(plans.keys().next().value)
        const revision = randomUUID()
        plans.set(revision, {head:result.head, target, restoring, ids:[...ids].sort(), fingerprint, expires:Date.now() + 10 * 60_000})
        return {items:changes, revision}
      }
      if (applying) plans.delete(request.revision)
      const conflicts = changes.filter(row => row.action === 'conflict')
      if (conflicts.length) throw new Error(`存在 ${conflicts.length} 项冲突，请手动预览并选择保留版本：${conflicts.map(row => row.label).slice(0, 5).join('、')}`)
      const messages = []
      const applied = []
      try {
        for (const download of result.downloads) {
          const adapter = adapters.get(download.id)
          const old = items.find(item => item.id === download.id).data
          const now = await adapter.read()
          if (!isDeepStrictEqual(old, now)) throw new Error(`本地项目已改变：${adapter.label}`)
          if (automatic) lifetime.signal.throwIfAborted()
          const note = await adapter.write(download.data, old)
          if (note) messages.push(note)
          applied.push(adapter.label)
          if (adapter.staged) delete result.baseline[download.id]
        }
        await saveJson(stateFile, result.baseline)
      } catch (error) {
        const effects = [result.committed ? 'GitHub 提交已完成' : '', applied.length ? `本机已恢复 ${applied.join('、')}` : '', ...messages].filter(Boolean)
        throw new Error([...effects, error.message, '请重新预览后继续'].join('。'))
      }
      return {message:[`已完成，上传 ${changes.filter(c=>c.action==='upload').length} 项，恢复 ${applied.length} 项`, ...messages].join('。'), revision:result.head, items:changes}
    } finally { busyProfiles.delete(profile) }
  }
  ctx.effect(() => {
    schedule()
    return () => {
      stopped = true
      clearTimeout(timer)
      lifetime.abort()
      plans.clear()
    }
  })
  ctx.effect(() => ctx.connection.fetch.register({
    path:'/api/dsh-private-sync', methods:['POST'], requestBody:'buffered',
    async fetch(request) {
      const headers = {'Cache-Control':'no-store'}
      try {
        if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new Error('请求需使用 application/json')
        const raw = await request.text()
        if (raw.length > 1024 * 1024) throw new Error('请求过大')
        return Response.json(await dispatch(JSON.parse(raw)), {headers})
      } catch (error) { return Response.json({error:error.message || '操作失败'}, {status:400, headers}) }
    },
  }))
}
