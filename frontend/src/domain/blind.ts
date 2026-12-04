import type { EntryRow } from '@/data/types'

export const MODULE = 'blind'
export const ENTITY = '盲样'
export const NAME = '盲样插入'
export const OPERATION_TERM = "盲样确认"
// 揭盲前送检人只能核对瓶号、数量和插入位置；标准值是受控字段，不在普通登记入口暴露给送检人。
export const FIELDS = ["盲样编号", "插入批次", "插入位置", "瓶号", "数量", "标准值", "送检人", "附注"]
export const REQUIRED_FIELDS = ["盲样编号", "插入批次", "插入位置"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "待收样", "已收样", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"盲样确认": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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
