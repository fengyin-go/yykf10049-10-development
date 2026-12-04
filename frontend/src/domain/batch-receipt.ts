import type { EntryRow } from '@/data/types'

export const MODULE = 'batch_receipt'
export const ENTITY = '批次收样确认'
export const NAME = '批次收样确认'
export const OPERATION_TERM = '收样确认'
// 揭盲仅对获准经办人开放，且只能查看确实已收样的批次；收样登记是揭盲待办与标准值可见的唯一闸门。
export const FIELDS = ['确认编号', '插入批次', '收样时间', '经办人', '收样状态', '附注']
export const REQUIRED_FIELDS = ['确认编号', '插入批次', '收样时间']
export const STATUS_ORDER = ['未收样', '已收样']
export const ACTION_RULES: Record<string, string> = {
  收样确认: '已收样',
  提交确认: '未收样',
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
