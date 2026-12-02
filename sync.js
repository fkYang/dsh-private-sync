import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const version = 'dsh-private-sync/1'
const indexName = 'manifest.enc'
const maxBytes = 48 * 1024 * 1024
const locks = new Set()
const hex = (value, size) => typeof value === 'string' && value.length === size && /^[a-f0-9]+$/.test(value)
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 2048
const cleanLabel = item => typeof item.label === 'string' ? item.label.slice(0, 2048) : item.id
const contentKinds = new Set(['plugin', 'config', 'systemConfig', 'skill', 'prompt', 'preset', 'workflow', 'mcp', 'file', 'credential'])
function directoryMetadata(item) {
  const metadata = {}
  if (contentKinds.has(item.kind)) metadata.kind = item.kind
  if (validId(item.ownerPackage)) metadata.ownerPackage = item.ownerPackage
  if (validId(item.instanceId)) metadata.instanceId = item.instanceId
  return metadata
}

function checkTarget({ repo, folder = '', branch = '', token }) {
  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some(x => x === '.' || x === '..')) throw new Error('仓库格式应为 owner/repo')
  if (typeof token !== 'string' || !token.trim()) throw new Error('请填写 GitHub Token')
  if (typeof folder !== 'string' || (folder && folder.split('/').some(p => !p || /^\.{1,2}$/.test(p) || /[\\\x00-\x1f]/.test(p)))) throw new Error('仓库目录应为相对路径')
  if (typeof branch !== 'string' || (branch && branch.split('/').some(p => !p || /^\.{1,2}$/.test(p)))) throw new Error('分支名无效')
}

function seal(key, bytes, name) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(`${version}:${name}`))
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted])
}
function open(key, bytes, name) {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    decipher.setAAD(Buffer.from(`${version}:${name}`))
    decipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()])
  } catch { throw new Error('解密失败，请核对备份口令和快照完整性') }
}

class Repository {
  constructor({ repo, token, fetchImpl = globalThis.fetch }) {
    this.base = `https://api.github.com/repos/${repo}`
    this.fetch = fetchImpl
    this.token = token
  }
  async request(path, method = 'GET', body, { raw = false, signal = AbortSignal.timeout(60_000) } = {}) {
    const res = await this.fetch(this.base + path, {
      method, redirect: 'error', signal,
      headers: { Authorization: `Bearer ${this.token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      const message = ({ 401: 'Token 无效', 403: '权限不足或触发 GitHub 限流', 404: '仓库、分支或对象不存在，或 Token 无权访问', 409: '仓库为空或远端有并发更新', 422: '远端分支已有更新，或分支保护阻止了提交' })[res.status] || '请求失败'
      throw new Error(`GitHub ${res.status}：${message}`)
    }
    return raw ? res : res.json()
  }
  async head(branch) {
    const ref = await this.request('/git/ref/heads/' + branch.split('/').map(encodeURIComponent).join('/'))
    if (!hex(ref.object?.sha, 40) || ref.ref !== `refs/heads/${branch}`) throw new Error('GitHub 分支引用无效')
    return ref.object.sha
  }
  async findIndex(root, folder) {
    const parts = folder ? [...folder.split('/'), indexName] : [indexName]
    let sha = root
    for (const [i, name] of parts.entries()) {
      const tree = await this.request(`/git/trees/${sha}`)
      const entry = tree.tree.find(row => row.path === name)
      if (!entry && tree.truncated) throw new Error('远端目录过大，无法完整读取')
      if (!entry) return null
      const last = i === parts.length - 1
      if (last ? entry.mode !== '100644' : entry.type !== 'tree') throw new Error('仓库路径与已有文件冲突')
      sha = entry.sha
    }
    return this.blob(sha)
  }
  async blob(sha) {
    if (!hex(sha, 40)) throw new Error('Git 对象标识无效')
    const blob = await this.request(`/git/blobs/${sha}`)
    if (blob.encoding !== 'base64' || typeof blob.content !== 'string' || blob.size > maxBytes + 1024) throw new Error('远端对象过大或格式无效')
    const bytes = Buffer.from(blob.content, 'base64')
    if (bytes.length !== blob.size || bytes.length > maxBytes + 1024) throw new Error('远端对象不完整')
    return bytes
  }
  async download(sha) {
    if (!hex(sha, 40)) throw new Error('Git 对象标识无效')
    const limit = maxBytes + 1024
    for (let attempt = 1; ; attempt++) {
      const signal = AbortSignal.timeout(120_000)
      try {
        const response = await this.request(`/git/blobs/${sha}`, 'GET', undefined, { raw: true, signal })
        const chunks = []
        let size = 0
        for await (const chunk of response.body) {
          size += chunk.byteLength
          if (size > limit) throw new Error('远端对象过大')
          chunks.push(chunk)
        }
        return Buffer.concat(chunks, size)
      } catch (error) {
        const timeout = signal.aborted || error.name === 'TimeoutError' || /TIMEOUT$/.test(error.cause?.code ?? '')
        const interrupted = ['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)
        if (attempt === 1 && (timeout || interrupted)) continue
        if (timeout) throw new Error('从 GitHub 下载备份内容超时（已重试一次），请检查网络后重新预览恢复', { cause: error })
        if (interrupted) throw new Error('从 GitHub 下载备份时连接中断（已重试一次），请检查网络后重新预览恢复', { cause: error })
        throw error
      }
    }
  }
  async put(bytes) {
    const { sha } = await this.request('/git/blobs', 'POST', { encoding: 'base64', content: bytes.toString('base64') })
    if (!hex(sha, 40)) throw new Error('GitHub 返回无效的对象标识')
    return sha
  }
  async commit(head, tree, branch, entries) {
    const nextTree = await this.request('/git/trees', 'POST', { base_tree: tree, tree: entries })
    const commit = await this.request('/git/commits', 'POST', { message: 'Update encrypted DSH snapshot', tree: nextTree.sha, parents: [head] })
    await this.request('/git/refs/heads/' + branch.split('/').map(encodeURIComponent).join('/'), 'PATCH', { sha: commit.sha, force: false })
    return commit.sha
  }
}

async function unlock(index, passphrase) {
  if (typeof passphrase !== 'string' || !passphrase.length) throw new Error('请填写备份口令')
  const magic = Buffer.from(version + '\n')
  if (index && (!index.subarray(0, magic.length).equals(magic) || index.length < magic.length + 44)) throw new Error('快照版本或格式无效')
  const salt = index ? index.subarray(magic.length, magic.length + 16) : randomBytes(16)
  const key = await derive(passphrase, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 })
  const records = new Map()
  if (index) {
    const rows = JSON.parse(open(key, index.subarray(magic.length + 16), 'index').toString('utf8'))
    if (!Array.isArray(rows)) throw new Error('快照清单无效')
    for (const row of rows) {
      if (!row || !validId(row.id) || records.has(row.id) || !hex(row.hash, 64) || !hex(row.oid, 32) || !hex(row.sha, 40)) throw new Error('快照条目无效')
      records.set(row.id, row)
    }
  }
  return { key, records, encode: () => Buffer.concat([magic, salt, seal(key, Buffer.from(JSON.stringify([...records.values()])), 'index')]) }
}

function classify(local, remote, base) {
  if (!local) return remote ? 'remote-only' : 'missing'
  if (!remote) return 'local-only'
  if (local === remote) return 'same'
  if (base === remote) return 'local-changed'
  if (base === local) return 'remote-changed'
  return 'conflict'
}
function decide(status, restore, resolution) {
  if (status === 'same' || status === 'missing') return 'skip'
  if (restore) return status === 'local-only' ? 'skip' : 'download'
  if (status === 'conflict') {
    if (resolution === 'local') return 'upload'
    if (resolution === 'remote') return 'download'
    return resolution === 'copy' ? 'copy' : 'conflict'
  }
  return status.startsWith('local') ? 'upload' : 'download'
}
function tasks(options, records) {
  const seen = new Set()
  return (options.items || []).map(item => {
    if (!validId(item.id) || seen.has(item.id)) throw new Error('同步项目标识无效或重复')
    seen.add(item.id)
    if (item.data !== null && typeof item.data !== 'string' && !(item.data instanceof Uint8Array)) throw new Error('同步项目缺少数据')
    const bytes = item.data === null ? null : Buffer.from(item.data)
    if (bytes && bytes.length > maxBytes) throw new Error('单个同步项目上限为 48 MiB')
    const hash = bytes && sha256(bytes)
    const remote = records.get(item.id)
    const status = classify(hash, remote?.hash, options.baseline?.[item.id])
    const restore = options.mode === 'restore' || (options.mode === 'preview' && options.previewMode === 'restore')
    return { id: item.id, label: cleanLabel(item), status, action: decide(status, restore, options.resolutions?.[item.id]), bytes, hash, remote, metadata: directoryMetadata(item) }
  })
}

/** The host persists baseline only after all downloads have been applied. */
export async function runSync(options) {
  checkTarget(options)
  if (!['preview', 'sync', 'restore', 'list', 'test'].includes(options.mode)) throw new Error('同步操作无效')
  const repo = new Repository(options)
  const branch = options.branch || (await repo.request('')).default_branch
  const folder = options.folder || ''
  const lock = JSON.stringify([options.repo.toLowerCase(), branch, folder])
  if (locks.has(lock)) throw new Error('此目标正在同步，请稍后重试')
  locks.add(lock)
  try {
    const head = await repo.head(branch)
    if (options.expectedHead !== undefined && options.expectedHead !== head) throw new Error('远端已更新，请重新预览')
    const result = { head, branch, committed: false, baseline: Object.assign(Object.create(null), options.baseline), changes: [], downloads: [], remoteItems: [] }
    if (options.mode === 'test') return result
    const commit = await repo.request(`/git/commits/${head}`)
    const index = await repo.findIndex(commit.tree.sha, folder)
    const vault = await unlock(index, options.passphrase)
    try {
      const list = () => [...vault.records.values()].map(row => ({ id: row.id, label: cleanLabel(row), ...directoryMetadata(row) }))
      result.remoteItems = list()
      if (options.mode === 'list') return result
      const plan = tasks(options, vault.records)
      result.changes = plan.map(({ id, label, status, action }) => ({ id, label, status, action }))
      if (options.mode === 'preview' || plan.some(p => p.action === 'conflict')) return result
      const entries = []
      const entry = (path, sha) => entries.push({ path: folder ? `${folder}/${path}` : path, mode: '100644', type: 'blob', sha })
      for (const p of plan) {
        if (p.action === 'download' || p.action === 'copy') {
          let encrypted
          try { encrypted = await repo.download(p.remote.sha) }
          catch (error) { throw new Error(`「${cleanLabel(p.remote)}」：${error.message}`, { cause: error }) }
          const data = open(vault.key, encrypted, `object:${p.remote.oid}`)
          if (sha256(data) !== p.remote.hash) throw new Error('项目校验失败')
          result.downloads.push({ id: p.id, label: cleanLabel(p.remote), data, copy: p.action === 'copy' })
          result.baseline[p.id] = p.remote.hash
        }
        if (p.action === 'upload' || p.action === 'copy') {
          const oid = p.remote?.oid || randomBytes(16).toString('hex')
          const sha = await repo.put(seal(vault.key, p.bytes, `object:${oid}`))
          vault.records.set(p.id, { id: p.id, label: p.label, hash: p.hash, oid, sha, ...p.metadata })
          entry(`objects/${oid}`, sha)
          result.baseline[p.id] = p.hash
        }
        if (p.status === 'same') result.baseline[p.id] = p.hash
      }
      if (entries.length) {
        const encoded = vault.encode()
        if (encoded.length > maxBytes) throw new Error('快照清单过大')
        entry(indexName, await repo.put(encoded))
        result.head = await repo.commit(head, commit.tree.sha, branch, entries)
        result.committed = true
        result.remoteItems = list()
      }
      return result
    } finally { vault.key.fill(0) }
  } finally { locks.delete(lock) }
}
