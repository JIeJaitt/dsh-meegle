// Offline stand-in for the real meegle CLI used by tests.
// Set FAKE_MEEGLE_LOG to a file path to record every invocation.

import { appendFileSync } from 'node:fs'
import { metaFields, viewPages, mqlActiveResponse, mqlTotalResponse } from './data.mjs'

const args = process.argv.slice(2)
if (process.env.FAKE_MEEGLE_LOG) {
  appendFileSync(process.env.FAKE_MEEGLE_LOG, args.join(' ') + '\n')
}

const valueOf = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}
const respond = (payload) => {
  process.stdout.write(JSON.stringify(payload))
}

if (args[0] === 'workitem' && args[1] === 'meta-fields') {
  respond(metaFields)
} else if (args[0] === 'view' && args[1] === 'get') {
  const page = Number(valueOf('--page-num') || '1')
  respond(viewPages[page] || { pagination: { has_more: false, page_num: page, page_size: 50, total: 3 }, work_item_list: [] })
} else if (args[0] === 'workitem' && args[1] === 'query') {
  const mql = valueOf('--mql') || ''
  respond(mql.includes('`work_item_status` IN') ? mqlActiveResponse : mqlTotalResponse)
} else {
  process.stderr.write('fake-meegle: unsupported args: ' + args.join(' ') + '\n')
  process.exit(2)
}
