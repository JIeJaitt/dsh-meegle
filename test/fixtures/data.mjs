// Shared fixtures for the fake meegle CLI and the tests.

export const metaFields = {
  list: [
    {
      field_key: 'business',
      field_name: '业务线',
      field_type: '_business',
      option: [
        {
          option_id: 'b-wealth',
          option_name: '财富',
          children: [
            { option_id: 'b-wealth1', option_name: '财富1 (公募/私募/现金通/支付机构)' },
            { option_id: 'b-wealth2', option_name: '财富2 (债券/票据)' },
          ],
        },
        {
          option_id: 'b-other',
          option_name: '其他(不要选择这个业务线)',
          children: [
            { option_id: 'b-ticket', option_name: '票据' },
          ],
        },
        {
          option_id: 'b-ai',
          option_name: 'AI',
          children: [{ option_id: 'b-app-ai', option_name: 'APP AI' }],
        },
        { option_id: 'b-account', option_name: '账户' },
      ],
    },
  ],
}

export function viewItem({ id, name, status, type = '产品需求', priority = 'Top', business = 'b-wealth1', updated = '2026-12-30T10:00:00+08:00' }) {
  return {
    work_item_attribute: {
      work_item_id: String(id),
      work_item_name: name,
      work_item_status: { key: 's', name: status },
      template: { id: 1, name: type },
      update_time: updated,
    },
    work_item_fields: [
      { key: 'priority', name: '优先级', value: { label: priority, value: 'p' } },
      { key: 'business', name: '业务线', value: business },
    ],
  }
}

export const viewPages = {
  1: {
    pagination: { has_more: true, page_num: 1, page_size: 50, total: 3 },
    work_item_list: [
      viewItem({ id: 101, name: '实现中需求', status: '实现中', priority: 'Top', business: 'b-wealth1', updated: '2026-12-30T10:00:00+08:00' }),
      viewItem({ id: 102, name: '待排期需求', status: '待排期', priority: 'High', business: 'b-ticket', updated: '2026-12-29T10:00:00+08:00', type: '技术需求' }),
    ],
  },
  2: {
    pagination: { has_more: false, page_num: 2, page_size: 50, total: 3 },
    work_item_list: [
      viewItem({ id: 103, name: '已上线需求', status: '已上线', priority: 'Low', business: 'b-wealth2', updated: '2026-12-01T10:00:00+08:00' }),
    ],
  },
}

export function mqlRow({ id, name, status, type = '技术需求', priority = 'Top', business }) {
  return {
    moql_field_list: [
      { key: 'work_item_id', value: { long_value: id }, value_type: 'long_value' },
      { key: 'name', value: { string_value: name }, value_type: 'string_value' },
      { key: 'work_item_status', value: { key_label_value_list: [{ key: 's', label: status }] }, value_type: 'key_label_value_list' },
      { key: 'priority', value: { key_label_value: { key: 'p', label: priority } }, value_type: 'key_label_value' },
      { key: 'business', value: { cascade_key_label_value: business }, value_type: 'cascade_key_label_value' },
      { key: 'template', value: { key_label_value: { key: 't', label: type } }, value_type: 'key_label_value' },
      { key: 'updated_at', value: { string_value: '2026-12-30' }, value_type: 'string_value' },
      { key: 'finish_status', value: { bool_value: false }, value_type: 'bool_value' },
    ],
  }
}

const mqlActiveRow = mqlRow({
  id: 201,
  name: 'MQL 实现中需求',
  status: '实现中',
  priority: 'Top',
  business: { label: '财富', children: [{ label: '财富1 (公募/私募/现金通/支付机构)' }] },
})
const mqlDoneRow = mqlRow({
  id: 202,
  name: 'MQL 已上线需求',
  status: '已上线',
  priority: 'Low',
  business: { label: 'AI', children: null },
})

export const mqlActiveResponse = {
  data: { 1: [mqlActiveRow, mqlDoneRow] },
  list: [{ count: 2, group_infos: [{ group_id: '1' }] }],
  session_id: 'mql-session',
}

export const mqlTotalResponse = {
  data: { 1: [mqlActiveRow] },
  list: [{ count: 7, group_infos: [{ group_id: '1' }] }],
  session_id: 'mql-session',
}
