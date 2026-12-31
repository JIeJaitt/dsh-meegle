import test from 'node:test'
import assert from 'node:assert/strict'

let capturedModule = null
globalThis.window = {
  __ModuleLoader__: {
    load(module) { capturedModule = module },
  },
}
globalThis.document = {
  createElement() {
    return { setAttribute() {}, textContent: '', remove() {} }
  },
  head: { appendChild() {} },
}

await import('../src/client.js')

const ReactStub = {
  createElement(type, props, ...children) { return { type, props, children } },
  useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
  useEffect() {},
  useMemo(factory) { return factory() },
  useCallback(fn) { return fn },
  Fragment: 'Fragment',
}

function makeClient(uiWorkspace) {
  const exports = capturedModule.factory((id) => {
    if (id === 'react') return ReactStub
    throw new Error('unexpected require: ' + id)
  })
  const entries = []
  const dictionaries = []
  const startCalls = []
  const ctx = {
    get(name) {
      if (name === 'locale') {
        return {
          register(ns, id, dict) { dictionaries.push({ ns, id, dict }); return () => {} },
          bind() { return (key) => key },
        }
      }
      if (name === 'uiWorkspace') {
        if (uiWorkspace === false) return undefined
        return {
          startSession(workspaceId, options) { startCalls.push({ workspaceId, options }) },
        }
      }
      return undefined
    },
    effect(fn) { return fn() },
    slots: {
      inject(_name, callback) { callback() },
      register(options, component) { entries.push({ options, component }); return () => {} },
    },
  }
  exports.apply(ctx)
  return { exports, entries, dictionaries, startCalls }
}

test('client module registers the renamed sidebar entry and main panel', () => {
  assert.equal(capturedModule.id, 'dsh-meegle')
  const { exports, entries, dictionaries } = makeClient(true)
  assert.deepEqual(exports.inject, ['slots'])
  const sidebar = entries.find(entry => entry.options.name === 'sidebar.panellist')
  const main = entries.find(entry => entry.options.name === 'main')
  assert.equal(sidebar.options.id, 'meegle-requirements')
  assert.equal(sidebar.options.locale, 'dsh-meegle')
  assert.equal(main.options.key, 'meegle-requirements')
  assert.equal(main.options.locale, 'dsh-meegle')
  assert.equal(typeof main.options.inject().onStart, 'function')
  assert.deepEqual(dictionaries.map(item => item.id).sort(), ['en', 'zh'])
  assert.equal(dictionaries.every(item => item.ns === 'dsh-meegle'), true)
})

test('onStart replaces the draft and substitutes placeholders in one pass', () => {
  const { entries, startCalls } = makeClient(true)
  const main = entries.find(entry => entry.options.name === 'main')
  const { onStart } = main.options.inject()
  const item = {
    id: '101',
    title: '测试需求 {url} $&',
    url: 'https://project.feishu.cn/demo-space/story/detail/101',
    stage: '实现中',
    businessLine: '财富1',
    priority: 'Top',
  }
  const result = onStart(item, '标题：{title}\n链接：{url}\n金额：$& $1')
  assert.deepEqual(result, { ok: true })
  assert.equal(startCalls.length, 1)
  assert.equal(startCalls[0].workspaceId, undefined)
  assert.equal(startCalls[0].options.whenDraftExists, 'replace')
  assert.equal(
    startCalls[0].options.prompt,
    '标题：测试需求 {url} $&\n链接：https://project.feishu.cn/demo-space/story/detail/101\n金额：$& $1',
  )
})

test('onStart reports a missing uiWorkspace without throwing', () => {
  const { entries } = makeClient(false)
  const main = entries.find(entry => entry.options.name === 'main')
  const { onStart } = main.options.inject()
  const result = onStart({ id: '1', title: '测试', url: 'https://example.test/1', stage: '', businessLine: '', priority: '' }, '')
  assert.equal(result.ok, false)
  assert.equal(typeof result.error, 'string')
})
