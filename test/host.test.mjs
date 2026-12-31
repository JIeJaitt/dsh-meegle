import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ACTIVE_STAGES,
  Config,
  apply,
  buildBusinessMap,
  businessLabel,
  normalizeRow,
  normalizeViewRow,
  queryRequirements,
  queryViewRows,
  resolveConfig,
} from '../src/index.js'
import { metaFields, viewPages } from './fixtures/data.mjs'

const fakeMeegle = fileURLToPath(new URL('./fixtures/fake-meegle.mjs', import.meta.url))
const failMeegle = fileURLToPath(new URL('./fixtures/fail-meegle.mjs', import.meta.url))

function demoConfig(overrides = {}) {
  return resolveConfig({
    projectKey: 'demo-space',
    projectName: '演示项目',
    simpleName: 'demo-space',
    viewId: 'view-demo',
    meegleEntry: fakeMeegle,
    nodePath: process.execPath,
    ...overrides,
  })
}

function makeCtx() {
  let handler = null
  const ctx = {
    logger: { warn() {} },
    inject(_deps, callback) {
      callback({
        effect(fn) { return fn() },
        webServer: {
          register(route) {
            handler = route.handler
            return () => {}
          },
        },
      })
    },
  }
  return { ctx, getHandler: () => handler }
}

async function callRoute(handler, method, url) {
  const response = {
    status: null,
    body: null,
    writeHead(status) { this.status = status },
    end(body) { this.body = body },
  }
  await handler({ method, url }, response)
  return { status: response.status, body: response.body ? JSON.parse(response.body) : null }
}

test('Config schema projects defaults and resolveConfig sanitizes values', () => {
  assert.equal(Boolean(Config && Config[Symbol.for('schemastery')]), true)
  const defaults = Config({})
  assert.equal(defaults.projectKey, '')
  assert.equal(defaults.projectName, '飞书项目')
  assert.equal(defaults.viewId, '')
  assert.equal(defaults.cacheTtlMs, 60000)

  const empty = resolveConfig({})
  assert.equal(empty.projectKey, '')
  assert.equal(empty.viewId, '')
  assert.equal(empty.projectName, '飞书项目')

  const demo = resolveConfig({ projectKey: 'demo-space', viewId: 'view-123' })
  assert.equal(demo.simpleName, 'demo-space')
  assert.equal(demo.viewId, 'view-123')

  const bad = resolveConfig({ projectKey: 'bad key`; drop', viewId: 'bad view!', host: 'bad host!' })
  assert.equal(bad.projectKey, '')
  assert.equal(bad.viewId, '')
  assert.equal(bad.host, 'project.feishu.cn')
})

test('business map follows project metadata and never uses hardcoded option ids', () => {
  const map = buildBusinessMap(metaFields)
  assert.equal(map.get('b-wealth1'), '财富1')
  assert.equal(map.get('b-wealth2'), '财富2')
  assert.equal(map.get('b-ticket'), '票据')
  assert.equal(map.get('b-ai'), 'AI')
  assert.equal(map.get('b-app-ai'), 'AI')
  assert.equal(map.get('b-account'), '账户')
  assert.equal(buildBusinessMap(null).size, 0)

  assert.equal(businessLabel({ label: '财富', children: [{ label: '财富2 (债券/票据)' }] }), '财富2')
  assert.equal(businessLabel({ label: '其他(不要选择这个业务线)', children: [{ label: '公募基金' }] }), '公募基金')
  assert.equal(businessLabel({ label: 'AI', children: [{ label: 'APP AI' }] }), 'AI')
  assert.equal(businessLabel({ label: '虚拟共享' }), '虚拟共享')
})

test('normalizeViewRow and normalizeRow map the fields shown by the panel', () => {
  const map = buildBusinessMap(metaFields)
  const config = demoConfig()
  const active = normalizeViewRow(viewPages[1].work_item_list[0], config, map)
  assert.equal(active.id, '101')
  assert.equal(active.title, '实现中需求')
  assert.equal(active.stage, '实现中')
  assert.equal(active.businessLine, '财富1')
  assert.equal(active.type, '产品需求')
  assert.equal(active.priority, 'Top')
  assert.equal(active.available, true)
  assert.equal(active.url, 'https://project.feishu.cn/demo-space/story/detail/101')
  assert.equal(typeof active.updatedAt, 'number')

  const done = normalizeViewRow(viewPages[2].work_item_list[0], config, map)
  assert.equal(done.available, false)
  assert.equal(done.businessLine, '财富2')

  const mql = normalizeRow({
    moql_field_list: [
      { key: 'work_item_id', value: { long_value: 201 }, value_type: 'long_value' },
      { key: 'name', value: { string_value: 'MQL 实现中需求' }, value_type: 'string_value' },
      { key: 'work_item_status', value: { key_label_value_list: [{ key: 's', label: '实现中' }] }, value_type: 'key_label_value_list' },
      { key: 'priority', value: { key_label_value: { key: 'p', label: 'High' } }, value_type: 'key_label_value' },
      { key: 'business', value: { cascade_key_label_value: { label: '财富', children: [{ label: '财富1 (公募/私募/现金通/支付机构)' }] } }, value_type: 'cascade_key_label_value' },
      { key: 'template', value: { key_label_value: { key: 't', label: '技术需求' } }, value_type: 'key_label_value' },
      { key: 'updated_at', value: { string_value: '2026-12-30' }, value_type: 'string_value' },
      { key: 'finish_status', value: { bool_value: false }, value_type: 'bool_value' },
    ],
  }, config)
  assert.equal(mql.id, '201')
  assert.equal(mql.businessLine, '财富1')
  assert.equal(mql.priority, 'High')
  assert.equal(mql.type, '技术需求')
  assert.equal(mql.available, true)
})

test('view rows paginate and queryRequirements returns active items plus totals', async () => {
  const config = demoConfig()
  const view = await queryViewRows(config, 'view-demo')
  assert.equal(view.rows.length, 3)
  assert.equal(view.total, 3)
  assert.equal(view.truncated, false)

  const map = buildBusinessMap(metaFields)
  const payload = await queryRequirements(config, map)
  assert.equal(payload.ok, true)
  assert.deepEqual(payload.counts, { total: 3, available: 2 })
  assert.deepEqual(payload.items.map(item => item.id), ['101', '102'])
  assert.deepEqual(payload.items.map(item => item.businessLine), ['财富1', '票据'])
  assert.equal(payload.startPrompt, config.startPrompt)
})

test('MQL fallback returns active items and the total count', async () => {
  const config = demoConfig({ viewId: '' })
  const payload = await queryRequirements(config, null)
  assert.equal(payload.ok, true)
  assert.deepEqual(payload.counts, { total: 7, available: 1 })
  assert.equal(payload.items.length, 2)
  assert.equal(payload.items[0].id, '201')
  assert.equal(payload.items[0].businessLine, '财富1')
  assert.equal(payload.items[1].available, false)
})

test('HTTP route serves cached data, supports refresh, and rejects other methods', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-meegle-test-'))
  const log = join(dir, 'invocations.log')
  process.env.FAKE_MEEGLE_LOG = log
  try {
    const { ctx, getHandler } = makeCtx()
    apply(ctx, {
      projectKey: 'demo-space',
      projectName: '演示项目',
      simpleName: 'demo-space',
      viewId: 'view-demo',
      meegleEntry: fakeMeegle,
      nodePath: process.execPath,
      cacheTtlMs: 60000,
    })
    const handler = getHandler()
    assert.equal(typeof handler, 'function')

    const first = await callRoute(handler, 'GET', '/api/dsh-meegle/list')
    assert.equal(first.status, 200)
    assert.equal(first.body.ok, true)
    assert.equal(first.body.setupRequired, undefined)
    assert.deepEqual(first.body.counts, { total: 3, available: 2 })
    assert.equal(first.body.items.length, 2)
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 3)

    const cached = await callRoute(handler, 'GET', '/api/dsh-meegle/list')
    assert.equal(cached.status, 200)
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 3)

    const refreshed = await callRoute(handler, 'GET', '/api/dsh-meegle/list?refresh=1')
    assert.equal(refreshed.status, 200)
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 5)

    const post = await callRoute(handler, 'POST', '/api/dsh-meegle/list')
    assert.equal(post.status, 405)
    assert.equal(post.body.ok, false)
  } finally {
    delete process.env.FAKE_MEEGLE_LOG
    rmSync(dir, { recursive: true, force: true })
  }
})

test('empty projectKey shows setupRequired without invoking meegle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-meegle-test-'))
  const log = join(dir, 'invocations.log')
  process.env.FAKE_MEEGLE_LOG = log
  try {
    const { ctx, getHandler } = makeCtx()
    apply(ctx, { meegleEntry: fakeMeegle, nodePath: process.execPath })
    const result = await callRoute(getHandler(), 'GET', '/api/dsh-meegle/list')
    assert.equal(result.status, 200)
    assert.equal(result.body.ok, true)
    assert.equal(result.body.setupRequired, true)
    assert.equal(result.body.items.length, 0)
    assert.equal(existsSync(log), false)
  } finally {
    delete process.env.FAKE_MEEGLE_LOG
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI failure returns 502 with an actionable error', async () => {
  const { ctx, getHandler } = makeCtx()
  apply(ctx, {
    projectKey: 'demo-space',
    viewId: '',
    meegleEntry: failMeegle,
    nodePath: process.execPath,
  })
  const result = await callRoute(getHandler(), 'GET', '/api/dsh-meegle/list')
  assert.equal(result.status, 502)
  assert.equal(result.body.ok, false)
  assert.match(result.body.error, /meegle 命令失败/)
})

test('ACTIVE_STAGES contains the ten startable stages', () => {
  assert.equal(ACTIVE_STAGES.length, 10)
  assert.equal(ACTIVE_STAGES.includes('实现中'), true)
  assert.equal(ACTIVE_STAGES.includes('已上线'), false)
})
