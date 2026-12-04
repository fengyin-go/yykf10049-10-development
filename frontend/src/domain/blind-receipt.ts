import type { EntryRow } from '@/data/types'

export const MODULE = 'blind_receipt'
export const ENTITY = '揭盲领用回执'
export const NAME = '揭盲领用回执'
export const OPERATION_TERM = '回执确认'
// 获准揭盲人提前递交的领用必须落回执；收样后凭原回执接续或重新签收，重新领取范围不得超出原批准范围。
export const FIELDS = ['回执编号', '插入批次', '获准揭盲人', '申请范围', '领用用途', '原回执编号', '状态', '附注']
export const REQUIRED_FIELDS = ['回执编号', '插入批次', '获准揭盲人', '申请范围']
export const STATUS_ORDER = ['待收样', '已接续', '需重签', '已收样', '已关闭']
export const ACTION_RULES: Record<string, string> = {
  回执确认: '已收样',
  提交确认: '待收样',
  撤回记录: '已关闭',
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
