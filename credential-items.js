// Only portable API-key records owned by a model adapter participate.
// Grant records may represent a browser session, device login or refresh token.
const prefix = 'credential:'
const adapterKey = /^llm-[a-z0-9][a-z0-9.-]*\/[A-Za-z0-9][A-Za-z0-9._/-]{0,190}$/

function portableRecord(record) {
  if (record?.kind !== 'api-key' || (record.key !== undefined && typeof record.key !== 'string')) throw new Error('仅支持模型供应商的 API Key 记录')
  const result = { kind: 'api-key' }
  if (record.key !== undefined) result.key = record.key
  if (record.env !== undefined) {
    if (!record.env || typeof record.env !== 'object' || Array.isArray(record.env)) throw new Error('供应商环境配置格式有误')
    const pairs = Object.entries(record.env).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    for (const [name, value] of pairs) {
      if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(name) || typeof value !== 'string') throw new Error('供应商环境变量格式有误')
    }
    result.env = Object.fromEntries(pairs)
  }
  return result
}

export function remoteCredentialItem(ctx, id) {
  if (typeof id !== 'string' || !id.startsWith(prefix)) return undefined
  const key = id.slice(prefix.length)
  if (!adapterKey.test(key) || key.split('/').some(part => !part || part === '.' || part === '..')) return undefined
  const store = ctx.get('credentials')
  if (!store) return undefined
  return {
    id, kind: 'credential', label: `API Key · ${key}`, description: '勾选后将此模型供应商的密钥及关联环境配置加入加密备份。',
    async read() {
      const record = await store.readRecord(key)
      return record ? Buffer.from(JSON.stringify(portableRecord(record))) : null
    },
    async write(buffer, expected) {
      const next = portableRecord(JSON.parse(buffer.toString('utf8')))
      await store.modifyRecord(key, async current => {
        if (current && current.kind !== 'api-key') throw new Error('本机该位置已保存设备授权，请先核对')
        if (expected !== undefined) {
          const previous = current ? Buffer.from(JSON.stringify(portableRecord(current))) : null
          if (previous ? !expected || !previous.equals(expected) : expected !== null) throw new Error('本机凭据已改变，请重新预览')
        }
        return next
      })
    },
  }
}

export async function listCredentialItems(ctx) {
  const store = ctx.get('credentials')
  if (!store) return []
  const rows = await store.listRecords()
  return rows.filter(row => row.kind === 'api-key').map(row => remoteCredentialItem(ctx, prefix + row.key)).filter(Boolean)
}
