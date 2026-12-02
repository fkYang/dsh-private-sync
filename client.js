window.__ModuleLoader__.load({
  id: 'dsh-private-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React
    const ns = 'dsh-private-sync'
    const sectionSlot = 'settings.section'
    const pathCategories = ['skill', 'prompt', 'preset', 'workflow', 'mcp', 'file']
    const groupNames = ['plugin', 'systemConfig', ...pathCategories, 'credential']
    const css = `
      .dps {
        --dps-ink:var(--dsw-alias-label-primary);
        --dps-muted:var(--dsw-alias-label-tertiary);
        --dps-line:var(--dsw-alias-settings-card-stroke);
        --dps-fill:var(--dsw-alias-settings-card-fill);
        --dps-hover:color-mix(in srgb,var(--dps-ink) 6%,transparent);
        container-type:inline-size;display:grid;gap:14px;max-width:840px;
        color:var(--dps-ink);font-size:13px;line-height:1.45;
      }
      .dps * {box-sizing:border-box}
      .dps h2,.dps h3,.dps h4,.dps p {margin:0}
      .dps h2 {font-size:16px;font-weight:650}.dps h3 {font-size:14px;font-weight:650}.dps h4 {font-size:13px;font-weight:600}
      .dps small,.dps .hint {font-size:12px;line-height:1.5;color:var(--dps-muted);overflow-wrap:anywhere}
      .dps .head,.dps .toolbar,.dps .bar,.dps .meta,.dps .section-title {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .dps .head,.dps .section-title {justify-content:space-between}
      .dps .head {padding-bottom:10px;border-bottom:1px solid var(--dps-line)}
      .dps .layout {display:grid;grid-template-columns:clamp(88px,16%,124px) minmax(0,1fr);align-items:start;gap:14px}
      .dps .side {display:grid;gap:4px}
      .dps .side button {font-size:12px;text-align:start;border-color:transparent;background:transparent}
      .dps .side button[aria-current=page] {background:var(--dps-hover);font-weight:650}
      .dps .pane {margin:0;min-width:0;padding:0;border:0;display:grid;gap:12px}
      .dps .card {min-width:0;display:grid;gap:12px;padding:14px 16px;background:var(--dps-fill);border:1px solid var(--dps-line);border-radius:10px}
      .dps .preview {min-width:0;display:grid;gap:8px;padding-top:12px;border-top:1px solid var(--dps-line)}
      .dps .preview ul {margin:4px 0;padding-inline-start:18px}
      .dps .field {display:grid;grid-template-columns:92px minmax(0,1fr);gap:4px 12px;align-items:center}
      .dps .field small {grid-column:2}
      .dps input:not([type=checkbox]),.dps select,.dps button {font:inherit;color:inherit;background:var(--dps-fill);border:1px solid var(--dps-line);border-radius:6px;padding:5px 9px;min-height:30px}
      .dps input:not([type=checkbox]),.dps select {width:100%;min-width:0}
      .dps input::placeholder {color:var(--dps-muted)}
      .dps button,.dps select,.dps input[type=checkbox] {cursor:pointer}
      .dps button:not(:disabled):not(.primary):hover {background:var(--dps-hover)}
      .dps button.primary {color:var(--dps-fill);background:var(--dps-ink);font-weight:600}
      .dps :disabled {cursor:default;opacity:.55}
      .dps :focus-visible {outline:2px solid var(--dps-ink);outline-offset:2px}
      .dps .meta {padding-top:9px;border-top:1px solid var(--dps-line);font-size:12px}
      .dps .meta button {margin-inline-start:auto}
      .dps .section-title small {font-variant-numeric:tabular-nums}
      .dps .entries {display:grid;min-width:0;overflow-wrap:anywhere}
      .dps .entries:empty,.dps [role=status]:empty {display:none}
      .dps [role=status]:not(:empty),.dps [role=alert] {padding:7px 10px;border-radius:6px;background:var(--dps-hover);overflow-wrap:anywhere}
      .dps .item {display:flex;align-items:flex-start;gap:8px;padding:8px 0;overflow-wrap:anywhere}
      .dps .item input,.dps .plugin-parts input {flex:none;margin:3px 0 0}
      .dps .item-title {font-weight:550}.dps .stack {display:grid;gap:2px;min-width:0}
      .dps .entries > * + *,.dps .planrow + .planrow {border-top:1px solid var(--dps-line)}
      .dps .plugin-row {display:grid;gap:5px;padding:9px 0}
      .dps .plugin-row > .item {padding:0}
      .dps .plugin-parts {display:flex;flex-wrap:wrap;gap:5px 8px;padding-inline-start:21px;font-size:12px}
      .dps .plugin-parts label {display:inline-flex;align-items:flex-start;gap:5px;max-width:100%;padding:3px 7px;border-radius:5px;background:var(--dps-hover)}
      .dps .plugin-parts label:has(input:checked) {box-shadow:inset 0 0 0 1px var(--dps-line)}
      .dps .path-editor,.dps .manual-actions {display:grid;gap:8px}
      .dps .path-editor {padding-top:12px;border-top:1px solid var(--dps-line)}
      .dps .path {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,2fr) auto;gap:6px;align-items:center}
      .dps .number {max-width:8em}.dps .inline {display:flex;align-items:center;gap:8px}
      .dps .planrow {min-width:0;padding:6px 0;overflow-wrap:anywhere}
      .dps .restore-target {overflow-wrap:anywhere}
      .dps .restore-actions {padding-top:10px;border-top:1px solid var(--dps-line)}
      .dps [role=alert] {color:var(--dsw-alias-state-warn-label);overflow-wrap:anywhere}
      @container (max-width:640px) {
        .dps .path {grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto}
        .dps .path-location {grid-column:1/-1;grid-row:2}
      }
      @container (max-width:470px) {
        .dps .layout {gap:8px}.dps .card {padding:11px}
        .dps .field {grid-template-columns:minmax(0,1fr)}.dps .field small {grid-column:1}
      }
      @container (max-width:340px) {
        .dps .layout {grid-template-columns:minmax(0,1fr)}.dps .side {display:flex;flex-wrap:wrap}
        .dps .path {grid-template-columns:minmax(0,1fr)}.dps .path-location {grid-row:auto}
        .dps .path button {justify-self:start}
      }
    `

    function toggle(ids, id) {
      return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]
    }

    function groupItems(items) {
      const groups = new Map(groupNames.map(key => [key, []]))
      const plugins = new Map()
      for (const item of items) {
        const kind = item.kind === 'config' ? 'plugin' : groups.has(item.kind) ? item.kind : 'other'
        if (!groups.has(kind)) groups.set(kind, [])
        groups.get(kind).push(item)
        if (kind !== 'plugin') continue
        const moduleName = item.kind === 'plugin' ? item.id.slice(7) : decodeURIComponent(item.id.slice(7).split('/')[0])
        const owner = item.ownerPackage || moduleName.split('/').slice(0, moduleName.startsWith('@') ? 2 : 1).join('/')
        if (!plugins.has(owner)) plugins.set(owner, [])
        plugins.get(owner).push(item)
      }
      return { groups, plugins }
    }

    const restorable = item => item.action === 'download'

    async function request(action, params, t, signal) {
      const send = window.__DSH_TRANSPORT__?.fetch ?? ((url, init) => window.fetch(url, init))
      const response = await send('api/dsh-private-sync', {
        method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...params }), signal,
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || t('httpError', { code: response.status }))
      if (!data || typeof data !== 'object') throw new Error(t('invalid'))
      return data
    }

    function Panel({ translate: t }) {
      const [state, setState] = useState(null)
      const [draft, setDraft] = useState(null)
      const [token, setToken] = useState('')
      const [passphrase, setPassphrase] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [plan, setPlan] = useState(null)
      const [restoreItems, setRestoreItems] = useState(null)
      const [restoreIds, setRestoreIds] = useState([])
      const implicitPlugins = useRef(new Set())
      const [restoreCategory, setRestoreCategory] = useState('plugin')
      const [restorePlan, setRestorePlan] = useState(null)
      const [restoreResult, setRestoreResult] = useState('')
      const [restoreActivity, setRestoreActivity] = useState(null)
      const [choices, setChoices] = useState({})
      const [page, setPage] = useState('syncSettings')
      const [category, setCategory] = useState('plugin')
      const [focusField, setFocusField] = useState(null)
      const inputs = useRef({})
      useEffect(() => {
        if (focusField && !busy) {
          inputs.current[focusField]?.focus()
          setFocusField(null)
        }
      }, [page, focusField, busy])
      const current = useRef(null)
      const dirty = !!draft && (token !== '' || passphrase !== '' || JSON.stringify(draft) !== JSON.stringify(state.settings))

      async function load(signal) {
        const next = await request('state', {}, t, signal)
        if (!next.settings || !Array.isArray(next.items) || !Array.isArray(next.settings.paths) || !Array.isArray(next.settings.selected)) throw new Error(t('invalid'))
        if (!signal.aborted) { setState(next); setDraft(next.settings) }
      }
      async function run(work) {
        if (current.current) return
        const controller = new AbortController()
        current.current = controller
        setBusy(true); setError(''); setNotice('')
        try { await work(controller.signal) }
        catch (e) { if (!controller.signal.aborted) setError(e.message || String(e)) }
        finally {
          if (current.current === controller) { current.current = null; setBusy(false) }
        }
      }
      useEffect(() => {
        run(load)
        return () => { current.current?.abort(); current.current = null }
      }, [])

      async function refreshStatus(signal) {
        const next = await request('autoStatus', {}, t, signal)
        if (!next.autoSync) throw new Error(t('invalid'))
        if (!signal.aborted) setState(previous => previous ? { ...previous, autoSync: next.autoSync } : previous)
      }
      useEffect(() => {
        if (!(state?.settings.intervalMinutes > 0)) return
        const controller = new AbortController()
        let timer
        const poll = async () => {
          try { if (!document.hidden) await refreshStatus(controller.signal) }
          catch { /* Keep the last known result; a manual refresh reports errors. */ }
          if (!controller.signal.aborted) timer = window.setTimeout(poll, 30_000)
        }
        timer = window.setTimeout(poll, 30_000)
        return () => { controller.abort(); window.clearTimeout(timer) }
      }, [state?.settings.intervalMinutes])

      function change(patch) {
        setDraft(before => ({ ...before, ...patch })); setPlan(null); setNotice(''); setError('')
      }
      function changePath(index, patch) {
        change({ paths: draft.paths.map((row, i) => i === index ? { ...row, ...patch } : row) })
      }
      async function saveDraft(signal) {
          const invalidPath = draft.paths.findIndex(row => !row.label.trim() || !row.path.trim())
          if (invalidPath >= 0) {
            setCategory(draft.paths[invalidPath].category || 'file')
            reveal(`path-${invalidPath}-${draft.paths[invalidPath].label.trim() ? 'location' : 'name'}`)
            throw new Error(t('invalidPaths'))
          }
          const minutes = draft.intervalMinutes ?? 0
          if (minutes === '' || !Number.isInteger(Number(minutes)) || Number(minutes) < 0 || Number(minutes) > 1440) { reveal('interval'); throw new Error(t('intervalInvalid')) }
          const removed = state.settings.paths.filter(old => !draft.paths.some(row => row.label.trim() === old.label))
          const removedIds = new Set(removed.map(row => `file:${row.label}`))
          const settings = { ...draft, intervalMinutes: Number(minutes), selected: draft.selected.filter(id => !removedIds.has(id)) }
          await request('save', { settings, ...(token && { token }), ...(passphrase && { passphrase }) }, t, signal)
          if (signal.aborted) return
          setToken(''); setPassphrase(''); setPlan(null)
          implicitPlugins.current.clear()
          setRestoreItems(null); setRestoreIds([]); setRestorePlan(null); setRestoreResult('')
          await load(signal)
          return settings
      }
      function save() {
        run(async signal => {
          await saveDraft(signal)
          if (!signal.aborted) setNotice(t('saved'))
        })
      }
      function previewSync() {
        run(async signal => {
          setPlan(null)
          const selected = draft.selected
          const result = await request('preview', { selected }, t, signal)
          if (!Array.isArray(result.items) || !result.revision) throw new Error(t('invalid'))
          if (!signal.aborted) { setPlan({ ...result, selected }); setChoices({}) }
        })
      }
      function runRestore(activity, work) {
        run(async signal => {
          setRestoreActivity(activity)
          try { await work(signal) }
          finally { if (!signal.aborted) setRestoreActivity(null) }
        })
      }
      function fetchRestoreItems() {
        if (!ready) return
        runRestore('restoreLoading', async signal => {
          setRestorePlan(null); setRestoreResult(''); setRestoreItems(null)
          const result = await request('pullPreview', {}, t, signal)
          if (!Array.isArray(result.items)) throw new Error(t('invalid'))
          if (signal.aborted) return
          const availableIds = new Set(result.items.filter(restorable).map(item => item.id))
          setRestoreItems(result.items)
          setRestoreIds(ids => ids.filter(id => availableIds.has(id)))
          const first = groupItems(result.items).groups
          setRestoreCategory(category => first.get(category)?.length ? category : [...first].find(([, rows]) => rows.length)?.[0] || 'plugin')
        })
      }
      function changePage(next) {
        if (page === next) return
        setPage(next); setError(''); setNotice('')
        if (next !== 'restore') setRestorePlan(null)
        else if (!restoreResult) fetchRestoreItems()
      }
      function previewRestore() {
        if (!ready || !restoreIds.length || !restoreItems) return
        runRestore('restorePreviewing', async signal => {
          const selected = restoreIds
          const result = await request('pullPreview', { selected }, t, signal)
          if (!Array.isArray(result.items) || !result.revision) throw new Error(t('invalid'))
          if (!signal.aborted) setRestorePlan({ ...result, selected })
        })
      }
      function confirmRestore() {
        if (!ready || !restorePlan) return
        const { selected, revision } = restorePlan
        const installPlugins = restorePlan.installPlugins === true || restorePlan.items.some(row => row.requiresPlugin)
        runRestore(installPlugins ? 'restoringAndInstalling' : 'restoring', async signal => {
          setRestorePlan(null); setRestoreItems(null)
          const result = await request('pull', { selected, revision, installPlugins }, t, signal)
          if (signal.aborted) return
          implicitPlugins.current.clear()
          setRestoreIds([])
          setRestoreResult({ message: result.message, incomplete: result.incomplete })
          await load(signal)
        })
      }
      function reveal(field) {
        setPage(field === 'selection' || field.startsWith('path-') ? 'selection' : 'syncSettings')
        setFocusField(field)
      }
      function syncNow() {
        if (missing) {
          const [, field, message] = missing
          setError(t(message)); setNotice('')
          reveal(field)
          return
        }
        run(async signal => {
          setPlan(null); setChoices({})
          const settings = dirty ? await saveDraft(signal) : draft
          if (signal.aborted) return
          const selected = settings.selected
          if (!selected.length) { reveal('selection'); throw new Error(t('selectFirst')) }
          const next = await request('preview', { selected }, t, signal)
          if (!Array.isArray(next.items) || !next.revision) throw new Error(t('invalid'))
          if (signal.aborted) return
          if (next.items.some(row => !['skip', 'upload'].includes(row.action))) {
            setPlan({ ...next, selected })
            return
          }
          if (!next.items.some(row => row.action === 'upload')) {
            setNotice(t(next.items.some(row => row.status === 'missing') ? 'noChanges' : 'upToDate'))
            return
          }
          const result = await request('push', { selected, revision: next.revision }, t, signal)
          if (!signal.aborted) setNotice(result.message || t('uploaded'))
        })
      }
      function applyPlan() {
        run(async signal => {
          const result = await request('push', {
            selected: plan.selected, revision: plan.revision, resolutions: choices,
          }, t, signal)
          if (signal.aborted) return
          setPlan(null); setNotice(result.message || t('uploaded'))
          await load(signal)
        })
      }
      const button = (key, click, disabled = false, primary = false) => h('button', {
        type: 'button', onClick: click, disabled, className: primary ? 'primary' : undefined,
      }, t(key))
      function field(key, value, set, options = {}) {
        return h('label', { className: 'field' }, h('span', null, t(key)), h('input', {
          type: options.secret ? 'password' : 'text', value, spellCheck: false, autoComplete: options.secret ? 'new-password' : 'off',
          ref: node => { inputs.current[key] = node }, placeholder: options.placeholder, onChange: e => set(e.target.value),
        }), options.hint && h('small', null, t(options.hint)))
      }
      function checkbox(item, checked, onChange, disabled) {
        return h('label', { className: 'item', key: item.id }, h('input', { type: 'checkbox', checked, onChange, disabled }),
          h('span', { className: 'stack' }, h('span', { className: 'item-title' }, item.label || item.id), item.description && h('small', null, item.description)))
      }
      const status = h('div', { role: error ? 'alert' : 'status', 'aria-live': 'polite' }, error || (busy && !restoreActivity ? t('busy') : notice))
      if (!draft) return h('section', { className: 'dps' }, h('style', null, css), status,
        !busy && button('retry', () => run(load)))

      const { groups, plugins: pluginRows } = groupItems(state.items)
      const selectedIds = new Set(draft.selected)
      const selectSyncItems = selected => change({ selected })
      function pluginRow([owner, parts], selection, select, canSelect = () => true) {
        const selected = new Set(selection)
        const body = parts.find(item => item.kind === 'plugin')
        const selectable = parts.filter(canSelect)
        const selectedCount = selectable.filter(item => selected.has(item.id)).length
        const all = selectable.length > 0 && selectedCount === selectable.length
        function togglePlugin() {
          const next = new Set(selection)
          for (const item of selectable) {
            if (all) next.delete(item.id)
            else next.add(item.id)
          }
          select([...next])
        }
        return h('div', { className: 'plugin-row', key: owner },
          h('label', { className: 'item' }, h('input', { type: 'checkbox', checked: all, disabled: !selectable.length, onChange: togglePlugin,
            ref: node => { if (node) node.indeterminate = selectedCount > 0 && !all } }),
            h('strong', null, body?.label || owner)),
          h('div', { className: 'plugin-parts' }, [...(body ? [body] : []), ...parts.filter(item => item.kind === 'config')].map(item => {
            const label = item.kind === 'plugin' ? t('pluginBody') : t('config') + ' · ' + (item.instanceId || decodeURIComponent(item.id.split('/').pop()))
            const disabled = !canSelect(item)
            return h('label', { key: item.id, title: item.description }, h('input', {
              type: 'checkbox', checked: !disabled && selected.has(item.id), disabled, onChange: () => select(toggle(selection, item.id)),
            }), h('span', { className: 'stack' }, label,
              item.requiresPlugin && h('small', null, t('configAfterInstall')),
              disabled && h('small', null, item.description || t('unavailable'))))
          })))
      }
      const unavailable = draft.selected.filter(id => !state.items.some(item => item.id === id))
      if (unavailable.length) groups.set('absent', unavailable.map(id => ({ id, label: id })))
      const activeCategory = groups.has(category) ? category : 'plugin'
      const shown = groups.get(activeCategory)
      const count = shown.filter(item => selectedIds.has(item.id)).length
      const lastAt = state.autoSync?.lastAt ? new Date(state.autoSync.lastAt) : null
      const time = lastAt && Number.isFinite(lastAt.getTime()) ? lastAt.toLocaleString() : null
      const ready = !dirty && !!draft.repo && state.hasToken && state.hasPassphrase
      const missing = [
        [!draft.repo.trim(), 'repo', 'needRepo'],
        [!state.hasToken && !token.trim(), 'token', 'needToken'],
        [!state.hasPassphrase && !passphrase, 'passphrase', 'needPassphrase'],
        [!draft.selected.length, 'selection', 'selectFirst'],
      ].find(([absent]) => absent)
      const manualHint = missing ? missing[2] : dirty ? 'saveOnSync' : 'manualHint'
      const isConflict = row => row.action === 'conflict'
      const localWrites = plan?.items.filter(row => row.action === 'download' || (isConflict(row) && choices[row.id] === 'remote'))
      const applicable = plan && plan.items.every(row => row.action !== 'unavailable' && (!isConflict(row) || choices[row.id])) && plan.items.some(row => row.action !== 'skip')
      const itemState = row => [row.kind, row.status, row.action].filter(Boolean).map(value => t(value)).join(' · ')
      function renderPlan() {
        if (!plan) return null
        return h('section', { className: 'preview', 'aria-label': t('preview') }, h('h3', null, t('pushPlan')),
          localWrites?.length > 0 && h('div', null, h('h4', null, t('localWrites')), h('small', null, t('replaceHint')),
            h('ul', null, localWrites.map(row => h('li', { key: row.id }, row.label || row.id)))),
          plan.items.length === 0 && h('small', null, t('noChanges')),
          plan.items.map(row => h('div', { key: row.id, className: 'planrow' },
            h('strong', null, row.label || row.id),
            row.description && h('small', null, row.description),
            h('div', { className: 'hint' }, itemState(row)),
            isConflict(row) && h('select', { value: choices[row.id] || '', 'aria-label': t('resolve'),
              onChange: e => setChoices({ ...choices, [row.id]: e.target.value }) },
              ['', 'local', 'remote'].map(value => h('option', { value, key: value }, t(value || 'resolve')))))),
          h('div', { className: 'bar' }, button('push', applyPlan, !applicable, true), button('cancel', () => setPlan(null))))
      }
      function renderRestore() {
        const heading = h('h3', null, t('restore'))
        const target = state.settings.repo && h('small', { className: 'restore-target' },
          [state.settings.repo, state.settings.branch || t('defaultBranch'), state.settings.folder].filter(Boolean).join(' · '))
        if (!ready) return h('section', { className: 'card' }, heading, target,
          h('p', null, t(dirty ? 'restoreSaveFirst' : 'restoreSetup')),
          !dirty && h('div', { className: 'bar' }, button('goSyncSettings', () => changePage('syncSettings'))))
        if (restoreActivity) return h('section', { className: 'card' }, heading, target,
          h('p', { role: 'status' }, t(restoreActivity)))
        if (restoreResult) return h('section', { className: 'card' }, h('h3', null, t(restoreResult.incomplete ? 'restoreIncomplete' : 'restored')), target,
          h('p', { role: 'status' }, restoreResult.message),
          h('div', { className: 'bar' }, button('backCatalog', fetchRestoreItems, false, true)))
        if (restorePlan) {
          const hasWrites = restorePlan.items.some(restorable)
          const canInstall = restorePlan.items.some(row => row.installable)
          const required = restorePlan.items.some(row => row.requiresPlugin)
          const installPlugins = canInstall && (required || restorePlan.installPlugins === true)
          const invalid = restorePlan.items.some(row => !['download', 'skip'].includes(row.action)) || (required && !canInstall)
          return h('section', { className: 'card' }, h('h3', null, t('pullPlan')), target,
            hasWrites && h('p', { className: 'hint' }, t('restoreWrites')),
            !hasWrites && !canInstall && !invalid && h('p', null, t('noChanges')),
            restorePlan.items.map(row => h('div', { key: row.id, className: 'planrow' },
              h('strong', null, row.label || row.id),
              h('div', { className: 'hint' }, [installPlugins && row.installable ? t(row.action === 'download' ? 'pullAndInstallAction' : 'installAction') : itemState(row), row.instanceId].filter(Boolean).join(' · ')),
              !(installPlugins && row.installable) && row.description && h('small', null, row.description))),
            canInstall && !required && !invalid && h('label', { className: 'item' },
              h('input', { type: 'checkbox', checked: installPlugins,
                onChange: event => setRestorePlan({ ...restorePlan, installPlugins: event.target.checked }) }),
              h('span', null, t('installRestoredPlugins'))),
            required && !invalid && h('p', { className: 'hint' }, t('restoreConfigAfterInstall')),
            h('div', { className: 'bar' }, button('backCatalog', () => { setRestorePlan(null); setError('') }),
              button(installPlugins ? (hasWrites ? 'pullAndInstall' : 'installSelectedPlugins') : 'pull', confirmRestore, !(hasWrites || installPlugins) || invalid, true)))
        }
        if (!restoreItems?.length) return h('section', { className: 'card' }, heading, target,
          h('p', null, t(restoreItems ? 'restoreEmpty' : 'restoreLoadHint')),
          h('div', { className: 'bar' }, button(restoreItems ? 'refreshCatalog' : 'loadCatalog', fetchRestoreItems, false, true)))
        const { groups: remoteGroups, plugins } = groupItems(restoreItems)
        const shown = remoteGroups.get(restoreCategory) || []
        const chosen = new Set(restoreIds)
        function selectRestorePlugins(selection) {
          const next = new Set(selection)
          const needed = new Set()
          for (const item of restoreItems) {
            const dependency = item.requiresPlugin
            if (!dependency || !next.has(item.id)) continue
            if (chosen.has(dependency) && !next.has(dependency)) {
              next.delete(item.id)
              continue
            }
            if (!next.has(dependency)) {
              next.add(dependency)
              implicitPlugins.current.add(dependency)
            }
            needed.add(dependency)
          }
          for (const dependency of implicitPlugins.current) {
            if (needed.has(dependency)) continue
            next.delete(dependency)
            implicitPlugins.current.delete(dependency)
          }
          setRestoreIds([...next])
        }
        return h('section', { className: 'card' },
          h('div', { className: 'section-title' }, heading, button('refreshCatalog', fetchRestoreItems)), target,
          h('p', { className: 'hint' }, t('restoreChoose')),
          h('label', { className: 'field' }, t('chooseGroup'), h('select', { value: restoreCategory, onChange: e => setRestoreCategory(e.target.value) },
            [...remoteGroups].map(([key, rows]) => h('option', { key, value: key }, key === 'plugin' ? t('pluginCount', { count: plugins.size }) : `${t(key)} (${rows.length})`)))),
          !shown.length && h('small', null, t('empty')),
          h('div', { className: 'entries' }, restoreCategory === 'plugin' ? [...plugins].map(row => pluginRow(row, restoreIds, selectRestorePlugins, restorable))
            : shown.map(item => checkbox(item, chosen.has(item.id), () => setRestoreIds(ids => toggle(ids, item.id)), !restorable(item)))),
          h('div', { className: 'section-title restore-actions' },
            h('span', null, t('restoreSelected', { count: restoreIds.length })), button('previewSelected', previewRestore, !restoreIds.length, true)))
      }
      return h('div', { className: 'dps', 'aria-busy': busy }, h('style', null, css),
        h('div', { className: 'head' }, h('h2', null, t('title')), h('div', { className: 'toolbar' }, dirty && h('small', null, t('unsaved')), button('save', save, busy || !dirty, dirty))),
        h('div', { className: 'layout' },
          h('nav', { className: 'side', 'aria-label': t('title') }, ['syncSettings', 'selection', 'restore'].map(key => h('button', {
            type: 'button', key, 'aria-current': page === key ? 'page' : undefined, disabled: busy, onClick: () => changePage(key),
          }, t(key)))),
          h('fieldset', { className: 'pane', disabled: busy, 'aria-label': t(page) }, status,
          page === 'syncSettings' ? h(React.Fragment, null,
          h('section', { className: 'card' }, h('div', { className: 'section-title' }, h('h3', null, t('target')),
            button('test', () => run(async signal => {
              const result = await request('test', {}, t, signal)
              if (!signal.aborted) setNotice(result.message || t('tested'))
            }), dirty || !draft.repo || !state.hasToken)),
            field('repo', draft.repo, repo => change({ repo }), { placeholder: 'owner/repository' }),
            field('branch', draft.branch, branch => change({ branch }), { placeholder: t('defaultBranch') }),
            field('folder', draft.folder, folder => change({ folder }), { placeholder: 'backups/dsh' }),
            field('token', token, value => { setToken(value); setPlan(null) }, { secret: true, placeholder: state.hasToken ? t('savedSecret') : '', hint: 'tokenHint' }),
            field('passphrase', passphrase, value => { setPassphrase(value); setPlan(null) }, { secret: true, placeholder: state.hasPassphrase ? t('savedSecret') : '', hint: 'passHint' })),
          h('section', { className: 'card' }, h('h3', null, t('manual')),
            h('div', { className: 'manual-actions' }, h('div', { className: 'bar' }, button(dirty && !missing ? 'saveAndSync' : 'manual', syncNow, busy, true),
              button('preview', previewSync, !ready || !draft.selected.length)), h('small', null, t(manualHint))),
            renderPlan()),
          h('section', { className: 'card' }, h('div', { className: 'section-title' }, h('h3', null, t('autoTitle')),
            h('small', null, state.settings.intervalMinutes > 0 ? t('autoEnabled', { count: state.settings.intervalMinutes }) : t('autoOff'))),
            h('label', { className: 'field' }, h('span', null, t('interval')), h('span', { className: 'inline' },
              h('input', { className: 'number', ref: node => { inputs.current.interval = node }, type: 'number', min: 0, max: 1440, step: 1, value: draft.intervalMinutes ?? 0,
                onChange: e => change({ intervalMinutes: e.target.value === '' ? '' : Number(e.target.value) }) }), h('span', null, t('minutes'))),
              h('small', null, t('intervalHint'))),
            h('div', { className: 'meta' }, h('strong', null, t('lastSync')), time ? h('time', { dateTime: lastAt.toISOString() }, time) : h('small', null, t('never')), button('refreshStatus', () => run(refreshStatus))),
            state.autoSync?.lastMessage && h('p', { className: 'hint' }, state.autoSync.lastMessage))) : page === 'restore' ? renderRestore() :
          h('section', { className: 'card' }, h('div', { className: 'section-title' }, h('h3', null, t('selection')), h('small', null, t('selectCount', { count: draft.selected.length }))),
            h('label', { className: 'field' }, t('chooseGroup'), h('select', { value: activeCategory, ref: node => { inputs.current.selection = node }, onChange: e => setCategory(e.target.value) },
              [...groups].map(([key, rows]) => h('option', { key, value: key }, key === 'plugin' ? t('pluginCount', { count: pluginRows.size }) : `${t(key)} (${rows.length})`)))),
            h('div', { className: 'section-title' }, h('h4', null, t(activeCategory)), h('small', null, t('groupCount', { count, total: shown.length }))),
            activeCategory === 'plugin' && shown.length > 0 && h('small', null, t('pluginChoices')),
             activeCategory === 'systemConfig' && shown.length > 0 && h('small', null, t('configHint')),
            shown.length === 0 && h('small', null, t('empty')),
            h('div', { className: 'entries' }, activeCategory === 'plugin' ? [...pluginRows].map(row => pluginRow(row, draft.selected, selectSyncItems)) : shown.map(item => checkbox(item, selectedIds.has(item.id), () => change({ selected: toggle(draft.selected, item.id) })))),
            pathCategories.includes(activeCategory) && h('div', { className: 'path-editor' }, h('h4', null, t('paths')), h('p', { className: 'hint' }, t('pathHint')),
              draft.paths.map((row, i) => (row.category || 'file') === activeCategory && h('div', { className: 'path', key: i },
                h('select', { 'aria-label': t('category'), value: row.category || 'file', onChange: e => changePath(i, { category: e.target.value }) },
                  pathCategories.map(key => h('option', { key, value: key }, t(key)))),
                h('input', { ref: node => { inputs.current[`path-${i}-name`] = node }, 'aria-label': t('name'), placeholder: t('name'), value: row.label, onChange: e => changePath(i, { label: e.target.value }) }),
                h('input', { className: 'path-location', ref: node => { inputs.current[`path-${i}-location`] = node }, 'aria-label': t('path'), placeholder: t('path'), value: row.path, spellCheck: false, onChange: e => changePath(i, { path: e.target.value }) }),
                button('remove', () => change({ paths: draft.paths.filter((_, index) => index !== i) })))),
              h('div', { className: 'bar' }, button('add', () => change({ paths: [...draft.paths, { label: '', path: '', category: activeCategory }] }))))))))
    }
    return {
      inject: ['slots', 'locale'],
      async apply(ctx) {
        const dictionaries = await require.async('./client.locale.js')
        ctx.effect(() => ctx.locale.register(ns, dictionaries))
        const translate = ctx.locale.bind(ns)
        ctx.slots.inject(sectionSlot, () => ctx.slots.register({
          name: sectionSlot, id: ns, order: 55, label: () => translate('title'), inject: () => ({ translate }),
        }, Panel))
      },
    }
  },
})
