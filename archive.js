import * as fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const MAX_BYTES = 12 * 1024 * 1024
const MAX_ENTRIES = 3000
const MAX_ENVELOPE = MAX_BYTES * 2
const invalid = message => new Error(`资料归档：${message}`)

function checkSegment(name) {
  if (!name || name.length > 220 || /[<>:"/\\|?*\x00-\x1f]/u.test(name) || /[ .]$/.test(name) || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)) {
    throw invalid(`名称不适合跨设备恢复：${name}`)
  }
}

async function checkPath(input, allowMissing) {
  if (!path.isAbsolute(input)) throw invalid('请选择绝对路径')
  const target = path.resolve(input)
  const root = path.parse(target).root
  if (target === root) throw invalid('请选择具体文件或目录')
  let cursor = root
  for (const name of target.slice(root.length).split(path.sep)) {
    checkSegment(name)
    cursor = path.join(cursor, name)
    const stat = await fs.lstat(cursor).catch(error => {
      if (allowMissing && error.code === 'ENOENT') return null
      throw error
    })
    if (stat?.isSymbolicLink()) throw invalid('路径包含符号链接或目录联接')
  }
  return target
}

function validate(archive) {
  if (archive?.version !== 1 || !['directory', 'file'].includes(archive.type) || !Array.isArray(archive.entries) || archive.entries.length > MAX_ENTRIES) throw invalid('格式或条目数量异常')
  const directories = new Set([''])
  const used = new Set()
  let bytes = 0
  for (const entry of archive.entries) {
    if (typeof entry?.name !== 'string' || entry.name.length > 1000) throw invalid('条目路径异常')
    if (archive.type === 'file') {
      if (archive.entries.length !== 1 || entry.name !== '' || entry.type !== 'file') throw invalid('单文件归档损坏')
    } else {
      const parts = entry.name.split('/')
      parts.forEach(checkSegment)
      if (!directories.has(parts.slice(0, -1).join('/'))) throw invalid('归档缺少父目录')
    }
    const key = entry.name.normalize('NFC').toLowerCase()
    if (used.has(key)) throw invalid('文件名冲突')
    used.add(key)
    if (entry.type === 'directory') directories.add(entry.name)
    else if (entry.type === 'file' && typeof entry.data === 'string') {
      const decoded = Buffer.from(entry.data, 'base64')
      bytes += decoded.length
      if (bytes > MAX_BYTES || decoded.toString('base64') !== entry.data) throw invalid('文件过大或内容损坏')
    } else throw invalid('未知条目类型')
  }
  if (archive.type === 'file' && !archive.entries.length) throw invalid('单文件内容缺失')
}

const excludedPackageDirs = new Set(['.git', '.svn', '.hg', 'node_modules'])

export async function packPath(input, { packageFiles = false } = {}) {
  const target = await checkPath(input, false)
  const entries = []
  let bytes = 0
  async function visit(file, name) {
    const stat = await fs.lstat(file)
    if (stat.isDirectory()) {
      if (name) entries.push({ name, type: 'directory' })
      const names = (await fs.readdir(file)).sort()
      for (const child of names) {
        if (packageFiles && excludedPackageDirs.has(child.toLowerCase())) continue
        checkSegment(child)
        if (entries.length >= MAX_ENTRIES) throw invalid('每项最多 3000 个条目')
        await visit(path.join(file, child), name ? `${name}/${child}` : child)
      }
      return 'directory'
    }
    if (!stat.isFile()) throw invalid('只支持普通文件和目录')
    bytes += stat.size
    if (bytes > MAX_BYTES) throw invalid('每项最大 12 MiB，请选择更小的目录')
    const content = await fs.readFile(file)
    if (content.length !== stat.size) throw invalid('读取期间文件已改变，请重试')
    entries.push({ name, type: 'file', data: content.toString('base64') })
    return 'file'
  }
  const archive = { version: 1, type: await visit(target, ''), entries }
  validate(archive)
  const data = Buffer.from(JSON.stringify(archive))
  if (data.length > MAX_ENVELOPE) throw invalid('归档过大')
  return data
}

export async function restorePath(input, data, { expected, packageFiles = false } = {}) {
  if (!Buffer.isBuffer(data) || data.length > MAX_ENVELOPE) throw invalid('归档过大或格式无效')
  const archive = JSON.parse(data.toString('utf8'))
  validate(archive)
  const target = await checkPath(input, true)
  const parent = path.dirname(target)
  await fs.mkdir(parent, { recursive: true })
  const stage = await fs.mkdtemp(path.join(parent, '.dsh-sync-'))
  const next = path.join(stage, 'incoming')
  let backup = null
  try {
    if (archive.type === 'directory') await fs.mkdir(next, { mode: 0o700 })
    for (const entry of archive.entries) {
      const file = path.join(next, entry.name)
      if (entry.type === 'directory') await fs.mkdir(file, { mode: 0o700 })
      else await fs.writeFile(file, Buffer.from(entry.data, 'base64'), { flag: 'wx', mode: 0o600 })
    }
    const previous = await fs.lstat(target).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (expected !== undefined) {
      const current = previous ? await packPath(target, { packageFiles }) : null
      if (current ? !expected || !current.equals(expected) : expected !== null) {
        throw invalid('本机内容已改变，请重新预览')
      }
    }
    if (previous) {
      if (previous.isSymbolicLink() || !(previous.isDirectory() || previous.isFile())) throw invalid('目标类型异常')
      const saved = `${target}.dsh-backup-${randomUUID()}`
      await fs.rename(target, saved)
      backup = saved
    }
    try {
      await fs.rename(next, target)
    } catch (error) {
      if (backup) {
        try { await fs.rename(backup, target) }
        catch { throw invalid(`写入失败，原内容已保存在 ${backup}`) }
      }
      throw error
    }
    return { backup }
  } finally {
    await fs.rm(stage, { recursive: true, force: true })
  }
}
