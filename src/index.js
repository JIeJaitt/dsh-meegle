// dsh-meegle —— Host 半区
//
// 路由:
//   GET /api/dsh-meegle/list[?refresh=1]  读取当前用户参与的飞书项目需求(默认缓存 60 秒)
//
// 数据来自本机 meegle CLI(node_modules/@lark-project/meegle/bin/meegle.js):
//   - 配置了 viewId 时读取该视图(可选,适合个人/团队已保存的视图)
//   - 未配置 viewId 时用 MQL 查询我参与的需求:
//     WHERE array_contains(all_participate_persons(), current_login_user())
//   - 「可以开始」= 需求状态属于 ACTIVE_STAGES
//   - 总数为视图/我名下全部需求数(含已完成/已上线),用于页面「可开始 / 全部」计数
//
// 不依赖任何宿主 Client 包;浏览器半区(src/client.js)只通过同源 fetch 读取本路由。

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'

export const name = 'dsh-meegle'

// 空 inject:webServer 在 apply 内软注入,插件激活本身不需要任何服务,
// 任一服务缺失都不会让本条目 pending。
export const inject = []

const NS = 'dsh-meegle'
const ROUTE_LIST = '/api/dsh-meegle/list'
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024

/** 视为「可以开始」的需求状态;其余状态(已上线/已拒绝/已终止等)只计入总数。 */
export const ACTIVE_STAGES = [
  '需求池', '待排期', '规划中', '待评审', '技术方案评审',
  'UI设计', '实现中', '开发测试支持', 'UAT验收', '待上线',
]

export const DEFAULT_PROMPT =
  '请阅读并处理这个飞书项目需求：\n标题：{title}\n链接：{url}\n当前阶段：{stage} · 业务线：{businessLine} · 优先级：{priority}\n\n请先读取需求详情，梳理需求内容并给出实现计划，等我确认后再开始改代码。'

const DEFAULT_CONFIG = {
  projectKey: '',
  projectName: '飞书项目',
  simpleName: '',
  host: 'project.feishu.cn',
  viewId: '',
  cacheTtlMs: 60000,
  timeoutMs: 120000,
  nodePath: 'node',
  meegleEntry: '',
  startPrompt: DEFAULT_PROMPT,
}

/** 插件配置表单的 Schema；projectKey 为空时页面会显示首次配置引导。 */
export const Config = z.object({
  projectKey: z.string().description('飞书项目空间 key 或 simpleName（必填，例如项目地址里的空间标识）').default('').loose(),
  projectName: z.string().description('页面副标题展示的项目名称').default(DEFAULT_CONFIG.projectName).loose(),
  simpleName: z.string().description('飞书项目空间 simple_name（用于拼接需求链接；留空时使用 projectKey）').default('').loose(),
  host: z.string().description('飞书项目域名').default(DEFAULT_CONFIG.host).loose(),
  viewId: z.string().description('可选：飞书项目视图 ID；留空时按 MQL 查询我参与的需求').default('').loose(),
  cacheTtlMs: z.number().description('需求列表缓存时长（毫秒）').min(0).max(86400000).default(DEFAULT_CONFIG.cacheTtlMs).loose(),
  timeoutMs: z.number().description('单次 meegle 查询超时（毫秒）').min(1000).max(600000).default(DEFAULT_CONFIG.timeoutMs).loose(),
  nodePath: z.string().description('运行 meegle CLI 的 Node 可执行文件').default(DEFAULT_CONFIG.nodePath).loose(),
  meegleEntry: z.string().description('可选：meegle.js 的绝对路径；留空时从 npm 全局目录自动查找').default('').loose(),
  startPrompt: z.string().description('「开始」按钮预填到新会话的提示词模板，支持 {title} {url} {stage} {businessLine} {priority} {id}').default(DEFAULT_PROMPT).loose(),
})

/** 归一化插件配置(每个值都有显式默认值)。 */
export function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const number = (value, fallback, min, max) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return fallback
    return Math.min(Math.max(Math.trunc(n), min), max)
  }
  const text = (value, fallback) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback)
  const token = (value) => {
    const t = typeof value === 'string' ? value.trim() : ''
    return /^[A-Za-z0-9_-]+$/.test(t) ? t : ''
  }
  const projectKey = token(input.projectKey)
  const simpleNameRaw = token(input.simpleName)
  const host = typeof input.host === 'string' && /^[A-Za-z0-9.-]+$/.test(input.host.trim())
    ? input.host.trim()
    : DEFAULT_CONFIG.host
  return {
    projectKey,
    projectName: text(input.projectName, DEFAULT_CONFIG.projectName),
    simpleName: simpleNameRaw !== '' ? simpleNameRaw : projectKey,
    host,
    viewId: typeof input.viewId === 'string' && /^[A-Za-z0-9_-]*$/.test(input.viewId.trim()) ? input.viewId.trim() : '',
    cacheTtlMs: number(input.cacheTtlMs, DEFAULT_CONFIG.cacheTtlMs, 0, 24 * 60 * 60 * 1000),
    timeoutMs: number(input.timeoutMs, DEFAULT_CONFIG.timeoutMs, 1000, 10 * 60 * 1000),
    nodePath: text(input.nodePath, DEFAULT_CONFIG.nodePath),
    meegleEntry: typeof input.meegleEntry === 'string' ? input.meegleEntry.trim() : '',
    startPrompt: typeof input.startPrompt === 'string' && input.startPrompt.trim() !== '' ? input.startPrompt : DEFAULT_PROMPT,
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

// ---- meegle CLI 调用 ---------------------------------------------------------

function resolveRunner(config) {
  if (config.meegleEntry !== '') {
    if (!existsSync(config.meegleEntry)) {
      throw new Error('找不到配置的 meegleEntry: ' + config.meegleEntry)
    }
    return { command: config.nodePath, argsPrefix: [config.meegleEntry], label: config.meegleEntry }
  }
  const candidates = []
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  candidates.push(join(appData, 'npm', 'node_modules', '@lark-project', 'meegle', 'bin', 'meegle.js'))
  candidates.push(join(homedir(), 'AppData', 'Roaming', 'npm', 'node_modules', '@lark-project', 'meegle', 'bin', 'meegle.js'))
  for (const entry of candidates) {
    if (existsSync(entry)) {
      return { command: config.nodePath, argsPrefix: [entry], label: entry }
    }
  }
  if (process.platform !== 'win32') {
    return { command: 'meegle', argsPrefix: [], label: 'meegle' }
  }
  // Windows 上不通过 shell/cmd 拼接参数(MQL 含空格、括号、单引号、反引号,易被 cmd 破坏),
  // 找不到 JS 入口时直接给出可操作的错误,让用户配置 meegleEntry。
  throw new Error('找不到本机 meegle CLI(@lark-project/meegle)，请先全局安装 meegle，或在插件配置里指定 meegleEntry(meegle.js 的绝对路径)')
}

function parseJsonOutput(text) {
  const trimmed = String(text || '').trim()
  if (trimmed === '') throw new Error('meegle CLI 没有返回任何内容')
  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('meegle CLI 返回的不是 JSON: ' + trimmed.slice(0, 200))
    try {
      parsed = JSON.parse(trimmed.slice(start, end + 1))
    } catch {
      throw new Error('meegle CLI 返回的不是 JSON: ' + trimmed.slice(0, 200))
    }
  }
  if (parsed && typeof parsed === 'object' && parsed.error) {
    const error = parsed.error
    const message = typeof error === 'string' ? error : (error.message || error.err_msg || JSON.stringify(error))
    throw new Error('meegle: ' + message)
  }
  return parsed
}

function runMeegle(config, args) {
  let runner
  try {
    runner = resolveRunner(config)
  } catch (error) {
    return Promise.reject(error)
  }
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(runner.command, [...runner.argsPrefix, ...args], {
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      reject(new Error('无法启动 meegle CLI(' + runner.label + '): ' + String((error && error.message) || error)))
      return
    }
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* noop */ }
      finish(reject, new Error('meegle 查询超时(' + config.timeoutMs + 'ms)'))
    }, config.timeoutMs)
    child.stdout.on('data', (chunk) => {
      stdoutBytes += Buffer.byteLength(chunk, 'utf8')
      stdout += chunk
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        try { child.kill() } catch { /* noop */ }
        finish(reject, new Error('meegle 输出过大'))
      }
    })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => {
      finish(reject, new Error('无法运行 meegle CLI(' + runner.label + '): ' + String((error && error.message) || error)))
    })
    child.on('close', (code) => {
      if (code !== 0) {
        const detail = (stdout.trim() || stderr.trim() || ('exit code ' + code)).slice(0, 600)
        finish(reject, new Error('meegle 命令失败: ' + detail))
        return
      }
      try {
        finish(resolve, parseJsonOutput(stdout))
      } catch (error) {
        finish(reject, error)
      }
    })
  })
}

function runQuery(config, args) {
  return runMeegle(config, ['workitem', 'query', '--project-key', config.projectKey, ...args, '--format', 'json'])
}

function runViewGet(config, viewId, pageNum) {
  return runMeegle(config, [
    'view', 'get', '--project-key', config.projectKey, '--view-id', viewId,
    '--page-num', String(pageNum), '--format', 'json',
  ])
}

// ---- 业务线 option id -> 展示名 -------------------------------------------------

function displayBusinessLabel(label, parentLabel) {
  if (parentLabel === '财富' || String(parentLabel || '').startsWith('其他')) return shortenBusiness(label)
  if (parentLabel) return shortenBusiness(parentLabel)
  return shortenBusiness(label)
}

/** 从 meta-fields 的 business 树构建 option_id -> 展示名映射。 */
export function buildBusinessMap(meta) {
  const map = new Map()
  const fields = (meta && Array.isArray(meta.list)) ? meta.list : []
  const businessField = fields.find(field => field.field_key === 'business')
  if (!businessField || !Array.isArray(businessField.option)) {
    return map
  }
  const walk = (options, parentLabel) => {
    for (const option of options || []) {
      if (!option || !option.option_id) continue
      map.set(option.option_id, displayBusinessLabel(option.option_name || '', parentLabel))
      if (Array.isArray(option.children) && option.children.length > 0) walk(option.children, option.option_name || '')
    }
  }
  walk(businessField.option, '')
  return map
}

async function fetchBusinessMap(config) {
  const meta = await runMeegle(config, [
    'workitem', 'meta-fields', '--project-key', config.projectKey,
    '--work-item-type', 'story', '--format', 'json',
  ])
  return buildBusinessMap(meta)
}

// ---- MQL 结果解析 ------------------------------------------------------------

function fieldValue(field) {
  if (!field || !field.value) return undefined
  const value = field.value
  switch (field.value_type) {
    case 'string_value': return value.string_value
    case 'long_value': return value.long_value
    case 'bool_value': return value.bool_value
    case 'key_label_value': return value.key_label_value ? value.key_label_value.label : undefined
    case 'key_label_value_list': return (value.key_label_value_list || []).map(item => item.label)
    case 'cascade_key_label_value': return value.cascade_key_label_value
    default: return value
  }
}

function rowsOf(response) {
  const data = response && response.data
  if (!data || typeof data !== 'object') return []
  const direct = data['1']
  if (Array.isArray(direct)) return direct
  for (const value of Object.values(data)) {
    if (Array.isArray(value)) return value
  }
  return []
}

function fieldsOf(row) {
  const map = new Map()
  const list = (row && Array.isArray(row.moql_field_list)) ? row.moql_field_list : []
  for (const field of list) map.set(field.key, fieldValue(field))
  return map
}

function shortenBusiness(label) {
  if (typeof label !== 'string') return ''
  return label.replace(/\s*[（(].*[)）]\s*$/, '').trim() || label.trim()
}

/** 业务线取展示名:财富线细化到 财富1/财富2/财富3,其余取一级业务线。 */
export function businessLabel(cascade) {
  if (!cascade || typeof cascade !== 'object') return ''
  const parent = typeof cascade.label === 'string' ? cascade.label : ''
  const children = Array.isArray(cascade.children) ? cascade.children : []
  if ((parent === '财富' || parent.startsWith('其他')) && children.length > 0) return shortenBusiness(children[0].label || '')
  return shortenBusiness(parent || (children[0] && children[0].label) || '')
}

function parseDateMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (!match) return null
  const ms = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
  return Number.isFinite(ms) ? ms : null
}

/** 把 MQL 行归一化成页面使用的需求对象。 */
export function normalizeRow(row, config) {
  const fields = fieldsOf(row)
  const idValue = fields.get('work_item_id')
  const id = idValue === undefined || idValue === null ? '' : String(idValue)
  const statusValue = fields.get('work_item_status')
  const stage = Array.isArray(statusValue) ? (statusValue[0] || '') : (statusValue || '')
  const updatedRaw = fields.get('updated_at')
  const business = fields.get('business')
  return {
    id,
    title: String(fields.get('name') || ''),
    url: id === '' ? '' : 'https://' + config.host + '/' + encodeURIComponent(config.simpleName) + '/story/detail/' + encodeURIComponent(id),
    stage,
    businessLine: businessLabel(business),
    type: String(fields.get('template') || ''),
    priority: String(fields.get('priority') || ''),
    updatedAt: parseDateMs(updatedRaw),
    available: !fields.get('finish_status') && ACTIVE_STAGES.includes(stage),
  }
}

function priorityLabel(value) {
  if (value && typeof value === 'object' && typeof value.label === 'string') return value.label
  return typeof value === 'string' ? value : ''
}

function businessIdOf(value) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    if (typeof value.value === 'string') return value.value
    if (typeof value.key === 'string') return value.key
    if (typeof value.option_id === 'string') return value.option_id
  }
  return ''
}

/** 把 view get 返回的一行(work_item_attribute + work_item_fields)归一化成需求对象。 */
export function normalizeViewRow(row, config, businessMap) {
  const attr = (row && row.work_item_attribute) || {}
  const fields = Array.isArray(row && row.work_item_fields) ? row.work_item_fields : []
  const fieldOf = (key) => {
    const field = fields.find(item => item && item.key === key)
    return field ? field.value : undefined
  }
  const id = attr.work_item_id === undefined || attr.work_item_id === null ? '' : String(attr.work_item_id)
  const stage = (attr.work_item_status && attr.work_item_status.name) || ''
  const businessId = businessIdOf(fieldOf('business'))
  const businessLine = businessId !== ''
    ? ((businessMap && businessMap.get(businessId)) || '')
    : ''
  const updatedAt = Date.parse(attr.update_time || '')
  return {
    id,
    title: String(attr.work_item_name || ''),
    url: id === '' ? '' : 'https://' + config.host + '/' + encodeURIComponent(config.simpleName) + '/story/detail/' + encodeURIComponent(id),
    stage,
    businessLine,
    type: String((attr.template && attr.template.name) || ''),
    priority: priorityLabel(fieldOf('priority')),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : null,
    available: ACTIVE_STAGES.includes(stage),
  }
}

/** 读取个人视图的全部行(每页 50 条,自动翻页)。 */
export async function queryViewRows(config, viewId) {
  const maxPages = 20
  let page = 1
  let rows = []
  let total = 0
  let truncated = false
  while (page <= maxPages) {
    const response = await runViewGet(config, viewId, page)
    const list = Array.isArray(response && response.work_item_list) ? response.work_item_list : []
    const pagination = (response && response.pagination) || {}
    if (typeof pagination.total === 'number') total = pagination.total
    rows = rows.concat(list)
    const hasMore = pagination.has_more === true
    if (!hasMore || list.length === 0 || (total > 0 && rows.length >= total)) break
    if (page === maxPages) truncated = true
    page += 1
  }
  const finalTotal = total > 0 ? total : rows.length
  return { rows, total: finalTotal, truncated: truncated || rows.length < finalTotal }
}

function stageInClause(stages) {
  return stages.map(stage => "'" + String(stage).replace(/'/g, "''") + "'").join(', ')
}

/** 查询我名下、处于活跃阶段的需求(自动按 50 条/页翻页)。 */
export async function queryActiveRequirements(config) {
  const mql = [
    'SELECT `work_item_id`, `name`, `work_item_status`, `priority`, `business`, `template`, `updated_at`, `finish_status`',
    'FROM `' + config.projectKey + '`.`story`',
    'WHERE array_contains(all_participate_persons(), current_login_user())',
    'AND `work_item_status` IN (' + stageInClause(ACTIVE_STAGES) + ')',
    'ORDER BY `updated_at` DESC',
    'LIMIT 50',
  ].join(' ')
  const first = await runQuery(config, ['--mql', mql])
  const info = (first.list && first.list[0]) || {}
  const totalActive = typeof info.count === 'number' ? info.count : rowsOf(first).length
  const groupId = info.group_infos && info.group_infos[0] && info.group_infos[0].group_id ? info.group_infos[0].group_id : '1'
  const sessionId = first.session_id
  let rows = rowsOf(first)
  const pageCount = Math.ceil(totalActive / 50)
  for (let page = 2; page <= pageCount; page += 1) {
    if (!sessionId) break
    const pagination = JSON.stringify([{ group_id: groupId, page_num: page }])
    const next = await runQuery(config, ['--session-id', sessionId, '--group-pagination-list', pagination])
    rows = rows.concat(rowsOf(next))
  }
  return { rows, totalActive: Math.max(totalActive, rows.length) }
}

/** 查询我名下全部需求数量(含已完成/已上线),用于分母。 */
export async function queryTotalRequirements(config) {
  const mql = [
    'SELECT `work_item_id`',
    'FROM `' + config.projectKey + '`.`story`',
    'WHERE array_contains(all_participate_persons(), current_login_user())',
    'LIMIT 1',
  ].join(' ')
  const response = await runQuery(config, ['--mql', mql])
  const info = (response.list && response.list[0]) || {}
  if (typeof info.count === 'number') return info.count
  return rowsOf(response).length
}

/** 读取并组装页面数据(无缓存)。 */
export async function queryRequirements(config, businessMap) {
  if (config.viewId !== '') {
    const map = businessMap || buildBusinessMap(null)
    const view = await queryViewRows(config, config.viewId)
    const items = view.rows
      .map(row => normalizeViewRow(row, config, map))
      .filter(item => item.available)
      .sort(comparePriorityThenUpdated)
    return {
      ok: true,
      fetchedAt: new Date().toISOString(),
      projectName: config.projectName,
      items,
      counts: { total: view.total, available: items.length },
      startPrompt: config.startPrompt,
      ...(view.truncated ? { warning: '需求数量超过 1000 条，仅展示前 1000 条' } : {}),
    }
  }
  const [active, total] = await Promise.all([
    queryActiveRequirements(config),
    queryTotalRequirements(config),
  ])
  const items = active.rows.map(row => normalizeRow(row, config)).sort(comparePriorityThenUpdated)
  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    projectName: config.projectName,
    items,
    counts: { total, available: items.filter(item => item.available).length },
    startPrompt: config.startPrompt,
    ...(active.rows.length < active.totalActive ? { warning: '活跃需求数量超过 ' + active.rows.length + ' 条，仅展示已读取的部分' } : {}),
  }
}

const PRIORITY_RANK = { top: 0, high: 1, middle: 2, medium: 2, low: 3 }
function priorityRank(priority) {
  const key = String(priority || '').toLowerCase()
  return key in PRIORITY_RANK ? PRIORITY_RANK[key] : 4
}
function comparePriorityThenUpdated(a, b) {
  const pa = priorityRank(a.priority)
  const pb = priorityRank(b.priority)
  if (pa !== pb) return pa - pb
  return (b.updatedAt || 0) - (a.updatedAt || 0)
}

// ---- 路由与缓存 --------------------------------------------------------------

function createRequirementsService(config, logger) {
  let cache = null
  let inflight = null
  let businessMap = null
  let businessMapPromise = null

  const getBusinessMap = async () => {
    if (config.viewId === '') return null
    if (businessMap !== null) return businessMap
    if (businessMapPromise === null) {
      businessMapPromise = fetchBusinessMap(config)
        .then((map) => { businessMap = map; return map })
        .catch(() => buildBusinessMap(null))
        .finally(() => { businessMapPromise = null })
    }
    return businessMapPromise
  }

  const build = async () => {
    const map = await getBusinessMap()
    const payload = await queryRequirements(config, map)
    cache = { expiresAt: Date.now() + config.cacheTtlMs, payload, warning: undefined }
    return payload
  }

  const setupPayload = () => ({
    ok: true,
    setupRequired: true,
    fetchedAt: new Date().toISOString(),
    projectName: config.projectName,
    items: [],
    counts: { total: 0, available: 0 },
    startPrompt: config.startPrompt,
  })

  return async function getPayload(force) {
    if (config.projectKey === '') return setupPayload()
    if (!force && cache !== null && cache.expiresAt > Date.now()) {
      return cache.warning ? { ...cache.payload, warning: cache.warning } : cache.payload
    }
    if (inflight !== null) return inflight
    inflight = (async () => {
      try {
        return await build()
      } catch (error) {
        if (cache !== null) {
          const message = String((error && error.message) || error)
          if (logger && typeof logger.warn === 'function') logger.warn(NS + ': 刷新需求失败,使用缓存: ' + message)
          cache.warning = '刷新失败（显示的是上次缓存的数据）：' + message
          return { ...cache.payload, warning: cache.warning }
        }
        throw error
      } finally {
        inflight = null
      }
    })()
    return inflight
  }
}

export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  const getPayload = createRequirementsService(config, ctx.logger)

  ctx.inject(['webServer'], (scoped) => {
    scoped.effect(() => scoped.webServer.register({
      kind: 'exact',
      path: ROUTE_LIST,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: '仅支持 GET' }))
          return
        }
        const url = new URL(req.url ?? '/', 'http://localhost')
        const force = url.searchParams.get('refresh') === '1'
        try {
          const payload = await getPayload(force)
          sendJson(res, 200, payload)
        } catch (error) {
          if (ctx.logger && typeof ctx.logger.warn === 'function') {
            ctx.logger.warn(NS + ': 读取需求失败: ' + String((error && error.stack) || error))
          }
          sendJson(res, 502, { ok: false, error: String((error && error.message) || error) })
        }
      },
    }), `${NS}: list route`)
  })
}
