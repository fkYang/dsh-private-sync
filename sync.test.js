import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './github-fixture.js'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { packPath, restorePath } from './archive.js'
import { runSync } from './sync.js'

const a = data => ({ id: 'private-plugin', label: 'My private title', data })
const b = data => ({ id: 'private-config', label: 'My config', data })

test('加密二进制快照：预览无写入，按项还原，取消勾选保留其余项目', async () => {
  const f = fixture()
  const binary = Buffer.from([0, 255, 1, 9])
  const items = [a('very-secret-payload'), { ...b(binary), kind: 'config', ownerPackage: '@local/private-bundle', instanceId: 'private-instance' }]
  const preview = await f.run(items, { mode: 'preview' })
  assert.deepEqual(preview.changes.map(row => row.action), ['upload', 'upload'])
  assert.equal(f.writes.length, 0)
  const saved = await f.run(items, { expectedHead: preview.head })
  assert.equal(saved.committed, true)
  for (const obj of f.db.values()) {
    const bytes = obj.content ? Buffer.from(obj.content, 'base64').toString('latin1') : JSON.stringify(obj)
    for (const secret of ['My private title', 'private-plugin', 'very-secret-payload', 'test-only secret', '@local/private-bundle', 'private-instance']) assert.ok(!bytes.includes(secret))
  }
  await assert.rejects(f.run([], { mode: 'list', passphrase: 'wrong' }), /解密失败/)
  const updated = await f.run([a('modified')], { baseline: saved.baseline })
  assert.deepEqual(updated.remoteItems.map(row => row.id), ['private-plugin', 'private-config'])
  const listed = await f.run([], { mode: 'list' })
  assert.deepEqual(listed.remoteItems, [
    { id: 'private-plugin', label: 'My private title' },
    { id: 'private-config', label: 'My config', kind: 'config', ownerPackage: '@local/private-bundle', instanceId: 'private-instance' },
  ])
  const count = f.writes.length
  const restored = await f.run([b(null)], { mode: 'restore' })
  assert.deepEqual(restored.downloads.map(row => row.data), [binary])
  assert.equal(f.writes.length, count)
  const repeat = await f.run([a('modified')], { baseline: updated.baseline })
  assert.equal(repeat.committed, false)
  assert.equal(repeat.changes[0].status, 'same')
})

test('三方比较、整批冲突阻止写入、保留副本、远端单向变化', async () => {
  const f = fixture()
  const initial = await f.run([a('original')])
  await f.run([a('remote')], { baseline: initial.baseline })
  const count = f.writes.length
  const changes = await f.run([a('local'), b('pending')], { baseline: initial.baseline })
  assert.equal(changes.changes[0].action, 'conflict')
  assert.equal(changes.downloads.length, 0)
  assert.equal(f.writes.length, count)
  const pull = await f.run([a('original')], { baseline: initial.baseline })
  assert.equal(pull.changes[0].status, 'remote-changed')
  assert.equal(pull.downloads[0].data.toString(), 'remote')
  const copied = await f.run([a('local')], { baseline: initial.baseline, resolutions: { 'private-plugin': 'copy' } })
  assert.equal(copied.committed, true)
  assert.equal(copied.downloads[0].copy, true)
  assert.equal(copied.downloads[0].data.toString(), 'remote')
  const result = await f.run([a('stale')], { mode: 'restore' })
  assert.equal(result.downloads[0].data.toString(), 'local')
})

test('分支并发：拒绝过期预览及非快进更新，保留原快照', async () => {
  const f = fixture()
  const initial = f.getHead()
  const uploaded = await f.run([a('original')])
  await assert.rejects(f.run([a('local')], { expectedHead: initial }), /重新预览/)
  f.rejectRef()
  await assert.rejects(f.run([a('local')], { baseline: uploaded.baseline }), /422/)
  assert.equal(f.getHead(), uploaded.head)
  const restored = await f.run([a(null)], { mode: 'restore' })
  assert.equal(restored.downloads[0].data.toString(), 'original')
})

test('同进程互斥，失败后释放锁；预检不依赖口令', async () => {
  const f = fixture()
  let entered, release
  const started = new Promise(resolve => { entered = resolve })
  const barrier = new Promise(resolve => { release = resolve })
  const slow = f.run([], { mode: 'test', passphrase: '', fetchImpl: async (url, opts) => {
    if (url.includes('/git/ref/')) { entered(); await barrier }
    return f.options.fetchImpl(url, opts)
  } })
  await started
  try { await assert.rejects(f.run([], { mode: 'test' }), /正在同步/) } finally { release() }
  assert.equal((await slow).branch, 'main')
  await assert.rejects(f.run([], { folder: '../oops' }), /相对路径/)
  await assert.rejects(f.run([a('one'), a('two')]), /重复/)
  assert.equal((await f.run([], { mode: 'test' })).head, f.getHead())
})

test('两台设备迁移插件和模板，恢复时保留原目录，单项修改回传', async t => {
  const f = fixture()
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-sync-migration-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const pluginA = path.join(root, 'A', 'plugin')
  const pluginB = path.join(root, 'B', 'plugin')
  const templatesA = path.join(root, 'A', 'templates')
  const templatesB = path.join(root, 'B', 'templates')
  const templates = data => ({ id: 'templates', data })
  const config = b('{"theme":"dark"}')
  for (const dir of [path.join(pluginA, 'node_modules'), templatesA, pluginB, templatesB]) await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(pluginA, 'node_modules', 'local-only'), 'dependency')
  await fs.writeFile(path.join(pluginA, 'package.json'), JSON.stringify({ name: 'migration-demo', type: 'module', version: '1.0.0' }))
  await fs.writeFile(path.join(pluginA, 'index.js'), 'export const label = "migration-demo"')
  await fs.writeFile(path.join(templatesA, 'prompt.txt'), 'version A')
  await fs.writeFile(path.join(templatesA, 'notes.txt'), 'unchanged')
  for (const dir of [pluginB, templatesB]) await fs.writeFile(path.join(dir, 'old.txt'), 'before restore')

  const pluginData = await packPath(pluginA, { packageFiles: true })
  const selectedA = [a(pluginData), templates(await packPath(templatesA)), config]
  const initial = await f.run(selectedA)
  const restore = await f.run([a(await packPath(pluginB)), templates(await packPath(templatesB))], { mode: 'restore' })
  assert.deepEqual(restore.downloads.map(row => row.id), ['private-plugin', 'templates'])
  for (const row of restore.downloads) {
    const dest = row.id === 'templates' ? templatesB : pluginB
    const { backup } = await restorePath(dest, row.data)
    assert.equal(await fs.readFile(path.join(backup, 'old.txt'), 'utf8'), 'before restore')
    await assert.rejects(fs.stat(path.join(dest, 'old.txt')), { code: 'ENOENT' })
  }
  assert.deepEqual((await fs.readdir(pluginB)).sort(), ['index.js', 'package.json'])
  assert.equal((await import(pathToFileURL(path.join(pluginB, 'index.js')).href)).label, 'migration-demo')
  assert.equal(await fs.readFile(path.join(templatesB, 'prompt.txt'), 'utf8'), 'version A')

  await fs.writeFile(path.join(templatesB, 'prompt.txt'), 'version B')
  const updated = await f.run([templates(await packPath(templatesB))], { baseline: restore.baseline })
  assert.deepEqual(updated.changes.map(row => row.action), ['upload'])
  const pulled = await f.run(selectedA, { baseline: initial.baseline })
  assert.deepEqual(pulled.changes.map(row => row.action), ['skip', 'download', 'skip'])
  assert.equal(pulled.downloads.length, 1)
  await restorePath(templatesA, pulled.downloads[0].data)
  assert.equal(await fs.readFile(path.join(templatesA, 'prompt.txt'), 'utf8'), 'version B')
  assert.equal(await fs.readFile(path.join(templatesA, 'notes.txt'), 'utf8'), 'unchanged')
  const verify = await f.run([a(null), b(null)], { mode: 'restore' })
  assert.deepEqual(verify.downloads.map(row => row.data), [pluginData, Buffer.from(config.data)])
})

test('下载备份正文超时后重试，最终失败时指出具体项目', async () => {
  const f = fixture()
  await f.run([a('plugin bytes')])
  let attempts = 0
  const fetchImpl = (url, init) => {
    if (init.headers.Accept === 'application/vnd.github.raw+json' && ++attempts !== 2) {
      return new Response(new ReadableStream({ start(stream) {
        stream.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      } }))
    }
    return f.options.fetchImpl(url, init)
  }
  const restored = await f.run([a(null)], { mode: 'restore', fetchImpl })
  assert.equal(restored.downloads[0].data.toString(), 'plugin bytes')
  assert.equal(attempts, 2)
  await assert.rejects(f.run([a(null)], { mode: 'restore', fetchImpl }), /My private title.*下载备份内容超时.*已重试一次/)
  assert.equal(attempts, 4)
})

test('认证标签拦截篡改的数据', async () => {
  const f = fixture()
  await f.run([a('private bytes')])
  const data = [...f.db.values()].find(row => row.encoding === 'base64' && !Buffer.from(row.content, 'base64').subarray(0, 16).toString().startsWith('dsh-private-sync'))
  const changed = Buffer.from(data.content, 'base64')
  changed[changed.length - 1] ^= 1
  data.content = changed.toString('base64')
  await assert.rejects(f.run([a(null)], { mode: 'restore' }), /解密失败/)
})
