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

function mount(profile, settings, pluginManager = {}, entries = () => []) {
  let route
  const cleanup = []
  const credentials = { readRecord: async () => ({ payload: { token: 'fake', passphrase: 'test-only secret' } }), listRecords: async () => [] }
  const entry = { options: { name: 'dsh-private-sync', config: { settings } } }
  apply({ profileContext: { dir: profile }, effect(fn) { cleanup.push(fn()) }, fiber: { entry }, credentials,
    get(key) { return this[key] }, pluginManager: { listBundles: async () => [], listPlugins: async () => [], ...pluginManager }, connection: { fetch: { register(handler) { route = handler } } },
    configEditor: { entries, edit: async (entry, change) => { entry.options.config = change(entry.options.config) } },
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

test('手动恢复可安装已暂存的插件，并保留正在使用的插件文件', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-restore-plugin-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const profile = path.join(root, 'profile')
  const source = path.join(root, 'source')
  await fs.mkdir(source)
  const name = 'test-plugin'
  const id = `plugin:${name}`
  await fs.writeFile(path.join(source, 'package.json'), JSON.stringify({ name, version: '1.0.0' }))
  const repo = fixture()
  await repo.run([{ id, data: await packPath(source, { packageFiles: true }) }])
  t.mock.method(globalThis, 'fetch', repo.options.fetchImpl)
  const settings = { repo: 'sandbox/demo', folder: 'backups/private', branch: 'main' }
  const selected = [id]
  let installedSource
  let attempts = 0
  const app = mount(profile, settings, {
    listBundles: async () => installedSource ? [{ name, installed: true, availability: 'profile' }] : [],
    async installBundle(directory, { expected }) {
      attempts++
      assert.deepEqual(expected, { name, version: '1.0.0' })
      assert.equal(JSON.parse(await fs.readFile(path.join(directory, 'package.json'))).version, '1.0.0')
      if (attempts === 1) return { application: 'failed', pendingBuilds: ['example-dependency'] }
      const link = path.join(profile, 'node_modules', name)
      await fs.mkdir(path.dirname(link), { recursive: true })
      await fs.symlink(directory, link, 'junction')
      installedSource = directory
      return { application: 'applied' }
    },
  })
  t.after(() => app.close())
  const preview = async () => {
    const response = await app.request('pullPreview', { selected })
    assert.equal(response.status, 200)
    return response.body
  }
  let plan = await preview()
  assert.equal(plan.items[0].installable, true)
  assert.equal((await app.request('pull', { selected, revision: plan.revision })).status, 200)
  assert.equal(attempts, 0)

  plan = await preview()
  assert.equal(plan.items[0].status, 'same')
  assert.equal(plan.items[0].installable, true)
  const failed = await app.request('pull', { selected, revision: plan.revision, installPlugins: true })
  assert.equal(failed.status, 200)
  assert.match(failed.body.message, /依赖脚本需要在 DSH 中单独批准/)
  plan = await preview()
  const installed = await app.request('pull', { selected, revision: plan.revision, installPlugins: true })
  assert.equal(installed.status, 200)
  assert.match(installed.body.message, /已安装并启用/)

  await fs.writeFile(path.join(source, 'package.json'), JSON.stringify({ name, version: '2.0.0' }))
  await repo.run([{ id, data: await packPath(source, { packageFiles: true }) }], { resolutions: { [id]: 'local' } })
  plan = await preview()
  assert.equal(plan.items[0].installable, undefined)
  assert.equal((await app.request('pull', { selected, revision: plan.revision, installPlugins: true })).status, 200)
  assert.equal(attempts, 2)
  assert.equal(JSON.parse(await fs.readFile(path.join(installedSource, 'package.json'))).version, '1.0.0')
})

test('一次确认安装缺失插件，并仅恢复已启用插件的所选配置', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-restore-bundle-config-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const profile = path.join(root, 'profile')
  const repo = fixture()
  const bundles = []
  const entries = []
  const installed = []
  const backup = []
  for (const ownerPackage of ['theme-bundle', 'restart-bundle']) {
    const source = path.join(root, ownerPackage)
    await fs.mkdir(source)
    await fs.writeFile(path.join(source, 'package.json'), JSON.stringify({ name: ownerPackage, version: '1.0.0' }))
    const moduleName = `${ownerPackage}/settings`
    backup.push({ id: `config:${encodeURIComponent(moduleName)}/settings`, kind: 'config', label: ownerPackage, ownerPackage,
      data: Buffer.from(JSON.stringify({ version: 1, moduleName, row: 'settings', config: { theme: 'restored' } })) })
    backup.push({ id: `plugin:${ownerPackage}`, data: await packPath(source, { packageFiles: true }) })
  }
  await repo.run(backup)
  t.mock.method(globalThis, 'fetch', repo.options.fetchImpl)
  const app = mount(profile, { repo: 'sandbox/demo', folder: 'backups/private', branch: 'main' }, {
    listBundles: async () => bundles,
    async installBundle(_directory, { expected: { name } }) {
      installed.push(name)
      if (name === 'restart-bundle') return { application: 'restart-required' }
      entries.push({ id: 'include:settings', options: { id: 'settings', name: `${name}/settings`, config: { theme: 'default' } }, fiber: { state: 2 } })
      bundles.push({ name, installed: true, availability: 'profile', rows: [{ entryId: 'include:settings' }] })
      return { application: 'applied' }
    },
  }, () => entries)
  t.after(() => app.close())
  const listing = await app.request('pullPreview')
  assert.equal(listing.status, 200)
  const config = listing.body.items.find(item => item.kind === 'config' && item.ownerPackage === 'theme-bundle')
  assert.equal(config.requiresPlugin, 'plugin:theme-bundle')
  assert.equal(config.action, 'download')
  assert.equal((await app.request('pullPreview', { selected: [config.id] })).status, 400)
  const selected = backup.map(item => item.id)
  const plan = await app.request('pullPreview', { selected })
  assert.equal(plan.status, 200)
  assert.equal(plan.body.items.filter(item => item.requiresPlugin).length, 2)
  const params = { selected, revision: plan.body.revision }
  assert.equal((await app.request('pull', params)).status, 400)
  assert.deepEqual(installed, [])
  const result = await app.request('pull', { ...params, installPlugins: true })
  assert.equal(result.status, 200)
  assert.equal(result.body.incomplete, true)
  assert.match(result.body.message, /配置「theme-bundle」已恢复/)
  assert.match(result.body.message, /配置「restart-bundle」未恢复/)
  assert.deepEqual(installed, ['theme-bundle', 'restart-bundle'])
  assert.deepEqual(entries[0].options.config, { theme: 'restored' })
  const storage = path.join(profile, 'dsh-private-sync')
  const [previous] = await fs.readdir(path.join(storage, 'config-backups'))
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(storage, 'config-backups', previous))), { theme: 'default' })
  const [baselineFile] = await fs.readdir(path.join(storage, 'baselines'))
  const baseline = JSON.parse(await fs.readFile(path.join(storage, 'baselines', baselineFile)))
  assert.ok(baseline[config.id])
  assert.equal(baseline[backup[2].id], undefined)
})
