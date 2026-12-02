import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply } from './index.js'
import { packPath } from './archive.js'
import { fixture } from './github-fixture.js'

function controlledClock(t) {
  const slots = new Map()
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
    const handle = { unref() {} }
    slots.set(handle, { callback, ms })
    return handle
  })
  t.mock.method(globalThis, 'clearTimeout', handle => slots.delete(handle))
  return { slots, async tick() {
    assert.equal(slots.size, 1)
    const [handle, task] = slots.entries().next().value
    slots.delete(handle)
    await task.callback()
  } }
}

function mount(profile, settings) {
  let route
  const cleanup = []
  const credentials = { readRecord: async () => ({ payload: { token: 'fake', passphrase: 'test-only secret' } }), listRecords: async () => [] }
  const entry = { options: { name: 'dsh-private-sync', config: { settings } } }
  apply({ profileContext: { dir: profile }, effect(fn) { cleanup.push(fn()) }, fiber: { entry }, credentials,
    get(key) { return this[key] }, pluginManager: { listBundles: async () => [], listPlugins: async () => [] }, connection: { fetch: { register(handler) { route = handler } } },
    configEditor: { entries: () => [], edit: async (entry, change) => { entry.options.config = change(entry.options.config) } },
  })
  return { close() { for (const fn of cleanup.splice(0)) fn?.() }, async request(action, params) {
    const response = await route.fetch(new Request('http://localhost/api/dsh-private-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...params }) }))
    return { status: response.status, body: await response.json() }
  } }
}

test('自动同步使用已选项，遇冲突整批跳过，下载保留新编辑，销毁与重启保留状态', async t => {
  const clock = controlledClock(t)
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-autosync-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const profile = path.join(root, 'profile')
  const target = path.join(root, 'a.txt')
  const second = path.join(root, 'b.txt')
  await fs.writeFile(target, 'base')
  await fs.writeFile(second, 'not selected')
  const repo = fixture()
  const settings = { intervalMinutes: 1, repo: 'sandbox/demo', folder: 'backups/private', branch: 'main', paths: [{ label: 'a', path: target }, { label: 'b', path: second }], selected: ['file:a'] }
  let intercept
  t.mock.method(globalThis, 'fetch', async (url, opts) => { await intercept?.(url, opts); return repo.options.fetchImpl(url, opts) })
  const app = mount(profile, settings)
  t.after(() => app.close())
  assert.deepEqual((await app.request('state')).body.autoSync, { lastAt: null, lastMessage: '' })
  assert.equal(clock.slots.values().next().value.ms, 60000)
  await clock.tick()
  assert.match((await app.request('state')).body.autoSync.lastMessage, /上传 1 项/)
  assert.deepEqual((await repo.run([], { mode: 'list' })).remoteItems.map(i => i.id), ['file:a'])

  await fs.writeFile(second, 'remote')
  const incoming = await packPath(second)
  await repo.run([{ id: 'file:a', data: incoming }], { resolutions: { 'file:a': 'local' } })
  await fs.writeFile(target, 'different')
  const writesBefore = repo.writes.length
  await clock.tick()
  assert.match((await app.request('state')).body.autoSync.lastMessage, /冲突/)
  assert.equal(repo.writes.length, writesBefore)
  assert.equal(await fs.readFile(target, 'utf8'), 'different')

  await fs.writeFile(target, 'base')
  let reads = 0
  intercept = async (url, opts) => {
    if (opts.method === 'GET' && url.includes('/git/blobs/') && ++reads === 2) {
      assert.equal((await app.request('preview')).status, 400)
      await fs.writeFile(target, 'edited during download')
    }
  }
  await clock.tick()
  const failure = (await app.request('state')).body.autoSync
  assert.match(failure.lastMessage, /本地项目已改变/)
  assert.equal(await fs.readFile(target, 'utf8'), 'edited during download')
  assert.ok(Number.isFinite(Date.parse(failure.lastAt)))
  app.close()
  assert.equal(clock.slots.size, 0)
  const restarted = mount(profile, { ...settings, intervalMinutes: 0 })
  t.after(() => restarted.close())
  assert.deepEqual((await restarted.request('state')).body.autoSync, failure)
  assert.equal(clock.slots.size, 0)
  const saved = await restarted.request('save', { settings: { ...settings, intervalMinutes: 1440 } })
  assert.equal(saved.status, 200)
  assert.equal(clock.slots.size, 1)
  assert.equal(clock.slots.values().next().value.ms, 1440 * 60000)
  const entered = Promise.withResolvers()
  intercept = async (_url, opts) => {
    entered.resolve()
    await new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason), { once: true }))
  }
  const inFlight = clock.tick()
  await entered.promise
  restarted.close()
  await inFlight
  assert.equal(clock.slots.size, 0)
  assert.deepEqual((await restarted.request('autoStatus')).body.autoSync, failure)
})

test('远程目录保留分类，选择性恢复独立于日常同步选择', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-restore-directory-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const repo = fixture()
  const profile = path.join(root, 'profile')
  const target = path.join(root, 'workflow.json')
  await fs.writeFile(target, 'remote version')
  const data = await packPath(target)
  await repo.run([
    { id: 'file:模板', label: '模板', kind: 'workflow', data },
    { id: 'file:预设', label: '预设', kind: 'preset', data },
  ])
  await fs.writeFile(target, 'local version')
  t.mock.method(globalThis, 'fetch', repo.options.fetchImpl)
  const settings = { intervalMinutes: 0, repo: 'sandbox/demo', folder: 'backups/private', branch: 'main',
    paths: [{ label: '模板', path: target, category: 'workflow' }], selected: [] }
  const app = mount(profile, settings)
  t.after(() => app.close())
  const list = await app.request('pullPreview')
  assert.equal(list.status, 200)
  assert.deepEqual(list.body.items.map(({ id, kind, action }) => [id, kind, action]), [
    ['file:模板', 'workflow', 'download'], ['file:预设', 'preset', 'unavailable'],
  ])
  assert.equal(await fs.readFile(target, 'utf8'), 'local version')
  const selected = ['file:模板']
  const plan = await app.request('pullPreview', { selected })
  assert.equal(plan.status, 200)
  assert.equal(plan.body.items[0].action, 'download')
  const restored = await app.request('pull', { selected, revision: plan.body.revision })
  assert.equal(restored.status, 200)
  assert.equal(await fs.readFile(target, 'utf8'), 'remote version')
  assert.deepEqual((await app.request('state')).body.settings.selected, [])
})
