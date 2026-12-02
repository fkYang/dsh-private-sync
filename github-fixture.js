import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runSync } from './sync.js'

export function fixture() {
  const db = new Map()
  const writes = []
  const store = obj => {
    const sha = createHash('sha1').update(JSON.stringify(obj)).digest('hex')
    db.set(sha, obj)
    return sha
  }
  const initialTree = store({ tree: [], truncated: false })
  let head = store({ tree: { sha: initialTree }, parents: [] })
  let race = false
  function insert(treeSha, parts, entry) {
    const [part, ...rest] = parts
    const tree = db.get(treeSha).tree.filter(e => e.path !== part)
    const old = db.get(treeSha).tree.find(e => e.path === part)
    tree.push(rest.length ? { path: part, mode: '040000', type: 'tree', sha: insert(old?.sha || initialTree, rest, entry) } : { ...entry, path: part })
    return store({ tree, truncated: false })
  }
  async function fetchImpl(url, opts) {
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.headers.Authorization, 'Bearer fake')
    assert.ok(url.startsWith('https://api.github.com/repos/sandbox/demo'))
    const path = url.slice('https://api.github.com/repos/sandbox/demo'.length)
    const body = opts.body && JSON.parse(opts.body)
    const ok = value => ({ ok: true, json: async () => value })
    if (opts.method === 'GET') {
      if (!path) return ok({ default_branch: 'main' })
      if (path === '/git/ref/heads/main') return ok({ ref: 'refs/heads/main', object: { sha: head } })
      const item = db.get(path.split('/').pop())
      assert.ok(item, path)
      if (opts.headers.Accept === 'application/vnd.github.raw+json') {
        assert.equal(item.encoding, 'base64')
        return new Response(Buffer.from(item.content, 'base64'))
      }
      return ok(item)
    }
    writes.push(path)
    if (path === '/git/blobs') return ok({ sha: store({ ...body, size: Buffer.from(body.content, 'base64').length }) })
    if (path === '/git/trees') {
      let tree = body.base_tree
      for (const entry of body.tree) tree = insert(tree, entry.path.split('/'), entry)
      return ok({ sha: tree })
    }
    if (path === '/git/commits') return ok({ sha: store({ ...body, tree: { sha: body.tree } }) })
    assert.equal(path, '/git/refs/heads/main')
    assert.equal(body.force, false)
    if (race || db.get(body.sha).parents[0] !== head) return { ok: false, status: 422 }
    head = body.sha
    return ok({ object: { sha: head } })
  }
  const options = { mode: 'sync', repo: 'sandbox/demo', folder: 'backups/private', token: 'fake', passphrase: 'test-only secret', fetchImpl }
  return { run: (items, overrides) => runSync({ ...options, items, ...overrides }), db, writes, options, getHead: () => head, rejectRef: () => { race = true } }
}
