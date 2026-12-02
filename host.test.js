import assert from 'node:assert/strict'
import test from 'node:test'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply } from './index.js'

test('设置页到宿主：保存位置、绑定资料、凭据分离及实例枚举', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'private-sync-host-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const secrets = new Map()
  const credentials = {
    readRecord: async key => secrets.get(key),
    listRecords: async () => [...secrets].map(([key, value]) => ({ key, kind: value.kind })),
    modifyRecord: async (key, fn) => secrets.set(key, await fn(secrets.get(key))),
  }
  let endpoint
  const entry = { options: { id: 'fixture-sync', name: 'dsh-private-sync', config: {} } }
  const fixtureRow = (id, name) => ({ id: `include:${id}`, options: { id, name }, fiber: { state: 2 } })
  const owner = '@local/theme-bundle'
  await fs.mkdir(path.join(root, 'profile', 'node_modules', owner), { recursive: true })
  const ctx = {
    profileContext: { dir: path.join(root, 'profile') }, credentials,
    get: key => ctx[key], fiber: { entry }, effect: fn => fn(),
    configEditor: {
      entries: () => [entry, fixtureRow('local-theme', 'fixture-theme'), fixtureRow('plugin-manager', '@deepseek-ai/dsh-plugin-manager'),
        fixtureRow('scoped', '@example/editor/tools'), fixtureRow('unscoped', 'editor/tools'), fixtureRow('root', '@example/editor')],
      edit: async (row, fn) => { row.options.config = await fn(row.options.config) },
    },
    pluginManager: {
      listBundles: async () => [{ name: owner, availability: 'profile', installed: true, rows: [
        { entryId: 'include:local-theme', rowId: 'local-theme', moduleName: 'fixture-theme' },
        { rowId: 'scoped', moduleName: '@example/editor/tools' },
      ] }],
      listPlugins: async () => [{ entryId: 'include:local-theme', meta: { title: { zh: '本地主题', en: 'Local theme' }, description: { zh: '管理界面配色' } } }],
    },
    connection: { fetch: { register: route => { endpoint = route } } },
  }
  apply(ctx)
  const rpc = async (action, params = {}) => {
    const response = await endpoint.fetch(new Request('http://localhost' + endpoint.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...params }) }))
    return { status: response.status, data: await response.json() }
  }
  const initial = await rpc('state')
  assert.equal(initial.status, 200)
  assert.deepEqual(initial.data.settings.selected, [])
  assert.equal(initial.data.settings.intervalMinutes, 0)
  assert.ok(initial.data.items.some(row => row.kind === 'config' && row.label === '本地主题' && row.description.includes('管理界面配色')))
  assert.ok(initial.data.items.some(row => row.kind === 'systemConfig' && row.label === '插件管理器' && row.description.includes('软件源')))
  assert.ok(initial.data.items.every(row => !row.id.startsWith('file:')))
  const byId = new Map(initial.data.items.map(item => [item.id, item]))
  assert.equal(byId.get(`plugin:${owner}`).ownerPackage, owner)
  assert.ok(!Object.hasOwn(byId.get(`plugin:${owner}`), 'instanceId'))
  for (const [moduleName, instanceId, expectedOwner] of [
    ['fixture-theme', 'local-theme', owner], ['@example/editor/tools', 'scoped', '@example/editor'],
    ['editor/tools', 'unscoped', 'editor'], ['@example/editor', 'root', '@example/editor'],
  ]) {
    const item = byId.get(`config:${encodeURIComponent(moduleName)}/${encodeURIComponent(instanceId)}`)
    assert.equal(item.ownerPackage, expectedOwner)
    assert.equal(item.instanceId, instanceId)
  }
  assert.ok(!Object.hasOwn(initial.data.items.find(row => row.kind === 'systemConfig'), 'ownerPackage'))
  const target = path.join(root, 'templates')
  const settings = { repo: 'fixture/demo', folder: 'my/dsh', branch: '', paths: [{ label: '模板', path: target }], selected: ['file:模板'] }
  assert.equal((await rpc('save', { settings, token: 'github-placeholder', passphrase: 'backup-placeholder' })).status, 200)
  const saved = await rpc('state')
  assert.equal(saved.data.hasToken, true)
  assert.equal(saved.data.hasPassphrase, true)
  assert.deepEqual(saved.data.settings, { ...settings, intervalMinutes: 0, paths: [{ label: '模板', path: target, category: 'file' }] })
  assert.ok(saved.data.items.some(row => row.id === 'file:模板'))
  for (const secret of ['github-placeholder', 'backup-placeholder']) {
    assert.ok(!JSON.stringify(saved.data).includes(secret))
    assert.ok(!JSON.stringify(entry.options.config).includes(secret))
  }
  assert.equal((await rpc('save', { settings: { ...settings, paths: [{ label: '全部', path: root }] } })).status, 400)
  for (const category of ['skill', 'prompt', 'preset', 'workflow', 'mcp']) {
    const next = { ...settings, intervalMinutes: 1440, paths: [{ label: '模板', path: target, category }] }
    assert.equal((await rpc('save', { settings: next })).status, 200)
    const state = (await rpc('state')).data
    assert.deepEqual(state.settings, next)
    assert.equal(state.items.find(row => row.id === 'file:模板').kind, category)
  }
  for (const intervalMinutes of [-1, 1441, 0.5, '5', null]) {
    assert.equal((await rpc('save', { settings: { ...settings, intervalMinutes } })).status, 400)
  }
  assert.equal((await rpc('save', { settings: { ...settings, paths: [{ label: '模板', path: target, category: 'other' }] } })).status, 400)
})
