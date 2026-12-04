import type { EntryRow } from '@/data/types'

export const MODULE = 'blind_handoff'
export const ENTITY = '揭盲交接联'
export const NAME = '揭盲交接'
export const OPERATION_TERM = '交接确认'
// 同一批回网同步同时传递公开联和揭盲联；揭盲联带获准经办权限，公开联对送检人只呈现盲态信息。
export const FIELDS = ['交接联编号', '插入批次', '联别', '送检人', '获准揭盲人', '批准范围', '用途说明', '状态', '附注']
export const REQUIRED_FIELDS = ['交接联编号', '插入批次', '联别']
export const STATUS_ORDER = ['待同步', '盲态送达', '授权领用', '已关闭']
export const ACTION_RULES: Record<string, string> = {
  交接确认: '授权领用',
  提交确认: '盲态送达',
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
