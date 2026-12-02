import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { packPath, restorePath } from './archive.js'

test('跨设备目录备份、空目录与覆盖前副本', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'private-sync-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const first = path.join(root, '电脑A')
  const second = path.join(root, '电脑B')
  await fs.mkdir(path.join(first, '空目录'), { recursive: true })
  await fs.writeFile(path.join(first, '模板.txt'), '远端模板')
  await fs.mkdir(second)
  await fs.writeFile(path.join(second, '原模板.txt'), '本地版本')
  const archive = await packPath(first)
  const { backup } = await restorePath(second, archive)
  assert.deepEqual(await packPath(second), archive)
  assert.equal(await fs.readFile(path.join(backup, '原模板.txt'), 'utf8'), '本地版本')
  const single = path.join(root, 'single')
  await restorePath(single, await packPath(path.join(first, '模板.txt')))
  assert.equal(await fs.readFile(single, 'utf8'), '远端模板')
  const before = await packPath(single)
  await fs.writeFile(single, '用户刚编辑的模板')
  await assert.rejects(restorePath(single, before, { expected: before }), /本机内容已改变/)
  assert.equal(await fs.readFile(single, 'utf8'), '用户刚编辑的模板')
})

test('拒绝路径穿越、设备名和大小写冲突', async () => {
  for (const names of [['../outside'], ['C:escape'], ['COM1.txt'], ['A', 'a'], ['missing/child']]) {
    const archive = Buffer.from(JSON.stringify({ version: 1, type: 'directory', entries: names.map(name => ({ name, type: 'file', data: '' })) }))
    await assert.rejects(restorePath(path.resolve('invalid-test-target'), archive), /资料归档/)
  }
})
