import test from 'node:test'
import assert from 'node:assert/strict'
import { listCredentialItems, remoteCredentialItem } from './credential-items.js'

test('只列模型 API Key，浏览条目时不读取密钥，显式选择后往返恢复', async () => {
  const records = new Map([['llm-example/personal', { kind: 'api-key', key: 'fixture' }], ['llm-example/login', { kind: 'grant' }], ['dsh-private-sync/github', { kind: 'api-key' }]])
  let reads = 0
  const ctx = { get: () => ({ listRecords: async () => [...records].map(([key, { kind }]) => ({ key, kind })), readRecord: async key => { reads++; return records.get(key) }, modifyRecord: async (key, fn) => records.set(key, await fn(records.get(key))) }) }
  const items = await listCredentialItems(ctx)
  assert.deepEqual(items.map(i => i.id), ['credential:llm-example/personal'])
  assert.equal(reads, 0)
  assert.equal(remoteCredentialItem(ctx, 'credential:host/session'), undefined)
  const buffer = await items[0].read()
  const dest = remoteCredentialItem(ctx, 'credential:llm-example/new')
  await dest.write(buffer)
  assert.deepEqual(records.get('llm-example/new'), records.get('llm-example/personal'))
  records.set('llm-example/new', { kind: 'api-key', key: 'rotated' })
  await assert.rejects(dest.write(buffer, buffer), /本机凭据已改变/)
  assert.equal(records.get('llm-example/new').key, 'rotated')
  await assert.rejects(remoteCredentialItem(ctx, 'credential:llm-example/login').write(buffer), /设备授权/)
})
