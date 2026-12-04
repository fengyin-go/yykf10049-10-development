/**
 * 盲样受控工作流服务：把 domain/blind-control 的纯规则接到本地持久化层。
 * 受控入口（BlindControlView）只调用这里的方法，工作台本身不写盲态业务判断。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'
import {
  ROLE_LABEL,
  buildUnblindTodos,
  buildViewRows,
  confirmBatchReceipt,
  continueReceipt,
  exportBlindData,
  openReceipt,
  previewBatch,
  processSameWindow,
  reapplyReceipt,
  submitRequisition,
  syncHandoffBatch,
  type RequisitionInput,
  type Role,
  type Row,
  type UnblindTodo,
  type WindowEvent,
} from '@/domain/blind-control'

export const BLIND = 'blind'
export const HANDOFF = 'blind_handoff'
export const RECEIPT = 'blind_receipt'
export const BATCH_RECEIPT = 'batch_receipt'

function toRows(key: string): Row[] {
  return listRows(key) as Row[]
}

function persist(key: string, rows: Row[]): void {
  saveRows(key, rows as EntryRow[])
}

type ServiceResult<T = undefined> = { ok: boolean; message: string; data?: T }

export function roleLabel(role: Role): string {
  return ROLE_LABEL[role]
}

/* ---------------- 受控视图 ---------------- */

export function controlledBlindRows(role: Role, person: string): Row[] {
  return buildViewRows(
    toRows(BLIND),
    role,
    toRows(HANDOFF),
    toRows(RECEIPT),
    toRows(BATCH_RECEIPT),
    person,
  )
}

export function batchPreview(batch: string) {
  return previewBatch(toRows(BLIND), batch)
}

/* ---------------- 揭盲交接联同步 ---------------- */

export function syncHandoff(batch: string, role: Role, person: string): ActionResult {
  const outcome = syncHandoffBatch(toRows(HANDOFF), batch, role, person)
  if (outcome.ok && outcome.data) persist(HANDOFF, outcome.data.rows)
  return { ok: outcome.ok, message: outcome.message }
}

/* ---------------- 领用回执 ---------------- */

export function createRequisition(role: Role, input: RequisitionInput): ActionResult {
  const outcome = submitRequisition(toRows(RECEIPT), toRows(HANDOFF), role, input)
  if (outcome.ok && outcome.data) persist(RECEIPT, outcome.data.rows)
  return { ok: outcome.ok, message: outcome.message }
}

export function createReapply(role: Role, input: RequisitionInput): ActionResult {
  const outcome = reapplyReceipt(toRows(RECEIPT), toRows(HANDOFF), role, input)
  if (outcome.ok && outcome.data) persist(RECEIPT, outcome.data.rows)
  return { ok: outcome.ok, message: outcome.message }
}

export function continueRequisition(
  receiptId: number,
  role: Role,
  person: string,
): ServiceResult<{ decision: '已接续' | '需重签' }> {
  const outcome = continueReceipt(
    toRows(RECEIPT),
    toRows(HANDOFF),
    toRows(BATCH_RECEIPT),
    receiptId,
    role,
    person,
  )
  if (outcome.ok && outcome.data) {
    persist(RECEIPT, outcome.data.rows)
    return { ok: true, message: outcome.message, data: { decision: outcome.data.decision } }
  }
  return { ok: false, message: outcome.message }
}

export function openRequisition(receiptId: number, role: Role, person: string) {
  return openReceipt(
    toRows(RECEIPT),
    toRows(HANDOFF),
    toRows(BATCH_RECEIPT),
    receiptId,
    role,
    person,
  )
}

/* ---------------- 收样确认 ---------------- */

export function receiveBatch(input: {
  确认编号: string
  插入批次: string
  收样时间: string
  经办人: string
}): ActionResult {
  const outcome = confirmBatchReceipt(toRows(BATCH_RECEIPT), input)
  if (outcome.ok && outcome.data) persist(BATCH_RECEIPT, outcome.data.rows)
  return { ok: outcome.ok, message: outcome.message }
}

/* ---------------- 揭盲待办 ---------------- */

export function unblindTodos(): UnblindTodo[] {
  return buildUnblindTodos(toRows(RECEIPT), toRows(BATCH_RECEIPT))
}

/* ---------------- 同窗口事务 ---------------- */

export function runSameWindow(events: WindowEvent[]) {
  const state = {
    blindRows: toRows(BLIND),
    handoffRows: toRows(HANDOFF),
    receiptRows: toRows(RECEIPT),
    batchReceiptRows: toRows(BATCH_RECEIPT),
  }
  const outcome = processSameWindow(state, events)
  persist(HANDOFF, outcome.handoffRows)
  persist(RECEIPT, outcome.receiptRows)
  persist(BATCH_RECEIPT, outcome.batchReceiptRows)
  return outcome.results
}

/* ---------------- 受控导出 ---------------- */

export function controlledExport(role: Role, person: string): { filename: string; content: string } {
  return exportBlindData(
    toRows(BLIND),
    role,
    toRows(HANDOFF),
    toRows(RECEIPT),
    toRows(BATCH_RECEIPT),
    person,
  )
}

export function downloadControlled(role: Role, person: string): void {
  const { filename, content } = controlledExport(role, person)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}
