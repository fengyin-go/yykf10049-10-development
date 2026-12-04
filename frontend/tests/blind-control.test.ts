import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  BATCH_RECEIVED,
  MASKED_STANDARD,
  PUBLIC_COPY,
  UNBLIND_COPY,
  approvedSlotsFor,
  buildUnblindTodos,
  buildViewRows,
  canReadStandard,
  confirmBatchReceipt,
  continueReceipt,
  exportBlindData,
  openReceipt,
  previewBatch,
  processSameWindow,
  reapplyReceipt,
  receivedBatches,
  scopeWithin,
  submitRequisition,
  syncHandoffBatch,
  type Row,
} from '../src/domain/blind-control.ts'

let idSeq = 0
function row(fields: Record<string, string>): Row {
  idSeq += 1
  return { id: idSeq, status: fields['状态'] ?? '', pending: true, abnormal: false, ...fields }
}

const SUBMITTER = '采样员甲'
const UNBLINDER = '揭盲员乙'

function blindRows(): Row[] {
  const make = (batch: string, slot: number, standard: string, received: boolean) =>
    row({
      盲样编号: `BLIN-${batch}-0${slot}`,
      插入批次: batch,
      插入位置: `第${slot}槽`,
      瓶号: `${batch}-${slot}`,
      数量: '1',
      标准值: standard,
      送检人: SUBMITTER,
      状态: received ? '已收样' : '待收样',
    })
  return [
    make('B1', 1, '12.40', true),
    make('B1', 2, '18.75', true),
    make('B1', 3, '23.10', true),
    make('B2', 1, '7.62', false),
    make('B2', 2, '9.05', false),
    make('B2', 3, '15.88', false),
  ]
}

function handoffRows(): Row[] {
  return [
    row({ 交接联编号: 'HAND-B1-PUB', 插入批次: 'B1', 联别: PUBLIC_COPY, 送检人: SUBMITTER, 获准揭盲人: '', 批准范围: '', 状态: '盲态送达' }),
    row({ 交接联编号: 'HAND-B1-UNB', 插入批次: 'B1', 联别: UNBLIND_COPY, 送检人: SUBMITTER, 获准揭盲人: UNBLINDER, 批准范围: 'B1-1、B1-2、B1-3', 状态: '授权领用' }),
    row({ 交接联编号: 'HAND-B2-PUB', 插入批次: 'B2', 联别: PUBLIC_COPY, 送检人: SUBMITTER, 获准揭盲人: '', 批准范围: '', 状态: '待同步' }),
    row({ 交接联编号: 'HAND-B2-UNB', 插入批次: 'B2', 联别: UNBLIND_COPY, 送检人: SUBMITTER, 获准揭盲人: UNBLINDER, 批准范围: 'B2-1、B2-2、B2-3', 状态: '待同步' }),
  ]
}

function receiptRows(): Row[] {
  return [
    row({ 回执编号: 'RCPT-B1-01', 插入批次: 'B1', 获准揭盲人: UNBLINDER, 申请范围: 'B1-1、B1-2、B1-3', 领用用途: 'B1 全批', 原回执编号: '', 状态: '已接续' }),
    row({ 回执编号: 'RCPT-B2-01', 插入批次: 'B2', 获准揭盲人: UNBLINDER, 申请范围: 'B2-1、B2-2', 领用用途: 'B2 前两槽分析', 原回执编号: '', 状态: '待收样' }),
    row({ 回执编号: 'RCPT-B2-02', 插入批次: 'B2', 获准揭盲人: UNBLINDER, 申请范围: 'B2-3', 领用用途: 'B2 第三槽复核', 原回执编号: '', 状态: '待收样' }),
  ]
}

function batchReceiptRows(): Row[] {
  return [
    row({ 确认编号: 'RCV-B1', 插入批次: 'B1', 收样时间: '2026-11-20', 经办人: UNBLINDER, 收样状态: BATCH_RECEIVED }),
  ]
}

test('scopeWithin 只在内部范围完全落入批准范围时通过', () => {
  assert.equal(scopeWithin(['B2-1'], ['B2-1', 'B2-2']), true)
  assert.equal(scopeWithin(['B2-1', 'B2-3'], ['B2-1', 'B2-2']), false)
  assert.equal(scopeWithin([], ['B2-1']), false)
})

test('揭盲前送检人只能查看瓶号、数量、插入位置，标准值恒为受控占位', () => {
  const view = buildViewRows(blindRows(), 'submitter', handoffRows(), receiptRows(), batchReceiptRows(), SUBMITTER)
  assert.equal(view.length, blindRows().length)
  assert.ok(view.every((item) => item['标准值'] === MASKED_STANDARD))
  const preview = previewBatch(blindRows(), 'B2')
  assert.deepEqual(preview, [
    { 瓶号: 'B2-1', 数量: '1', 插入位置: '第1槽' },
    { 瓶号: 'B2-2', 数量: '1', 插入位置: '第2槽' },
    { 瓶号: 'B2-3', 数量: '1', 插入位置: '第3槽' },
  ])
  assert.ok(!JSON.stringify(preview).includes('7.62'))
})

test('送检人任何情况下都不能读取标准值，即使批次已收样', () => {
  const received = receivedBatches(batchReceiptRows())
  const b1 = blindRows().find((item) => item['瓶号'] === 'B1-1') as Row
  assert.equal(canReadStandard(b1, 'submitter', received, ['B1-1']), false)
})

test('获准揭盲人只能查看确实已收样的批次，未收样 B2 不可见', () => {
  const view = buildViewRows(blindRows(), 'unblinder', handoffRows(), receiptRows(), batchReceiptRows(), UNBLINDER)
  const batches = new Set(view.map((item) => String(item['插入批次'])))
  assert.deepEqual([...batches], ['B1'])
})

test('揭盲仅对获准经办人开放：非登记揭盲人无法同步揭盲联', () => {
  const denied = syncHandoffBatch(handoffRows(), 'B2', 'unblinder', '其他人')
  assert.equal(denied.ok, false)
  assert.match(denied.message, /不是.*获准经办人/)
  const submitterDenied = syncHandoffBatch(handoffRows(), 'B2', 'submitter', SUBMITTER)
  assert.equal(submitterDenied.ok, false)
})

test('回网同步按揭盲交接联分别处理盲态送达与授权领用，同批两联一起传递', () => {
  const result = syncHandoffBatch(handoffRows(), 'B2', 'unblinder', UNBLINDER)
  assert.equal(result.ok, true)
  const synced = result.data?.rows ?? []
  const pub = synced.find((item) => item['交接联编号'] === 'HAND-B2-PUB')
  const unb = synced.find((item) => item['交接联编号'] === 'HAND-B2-UNB')
  assert.equal(pub?.['状态'], '盲态送达')
  assert.equal(unb?.['状态'], '授权领用')
})

test('收样前获准人递交领用仍保持未揭，且申请范围受批准范围约束', () => {
  const result = submitRequisition(receiptRows(), handoffRows(), 'unblinder', {
    回执编号: 'RCPT-B2-NEW',
    插入批次: 'B2',
    获准揭盲人: UNBLINDER,
    申请范围: 'B2-1',
    领用用途: '提前递交',
  })
  assert.equal(result.ok, true)
  assert.equal(result.data?.receipt['状态'], '待收样')
  const overScope = submitRequisition(receiptRows(), handoffRows(), 'unblinder', {
    回执编号: 'RCPT-B2-X',
    插入批次: 'B2',
    获准揭盲人: UNBLINDER,
    申请范围: 'B1-1',
    领用用途: '跨批越权',
  })
  assert.equal(overScope.ok, false)
})

test('送检人不能递交揭盲领用', () => {
  const result = submitRequisition(receiptRows(), handoffRows(), 'submitter', {
    回执编号: 'X', 插入批次: 'B2', 获准揭盲人: SUBMITTER, 申请范围: 'B2-1', 领用用途: '尝试',
  })
  assert.equal(result.ok, false)
})

test('收样后持原回执：范围仍对应批准则已接续，否则需重签', () => {
  const receipts = receiptRows()
  const b2ReceiptId = Number(receipts.find((item) => item['回执编号'] === 'RCPT-B2-01')?.id)
  const before = continueReceipt(receipts, handoffRows(), batchReceiptRows(), b2ReceiptId, 'unblinder', UNBLINDER)
  assert.equal(before.ok, false)
  assert.match(before.message, /收样确认尚未到达/)

  const confirm = confirmBatchReceipt(batchReceiptRows(), {
    确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: UNBLINDER,
  })
  assert.equal(confirm.ok, true)
  const afterBatch = confirm.data?.rows ?? []

  const continued = continueReceipt(receipts, handoffRows(), afterBatch, b2ReceiptId, 'unblinder', UNBLINDER)
  assert.equal(continued.ok, true)
  assert.equal(continued.data?.decision, '已接续')
  assert.equal(continued.data?.receipt['状态'], '已接续')
})

test('揭盲联批准范围变化时，原回执要求本人重新签收（需重签）', () => {
  const receipts = receiptRows()
  const targetId = Number(receipts.find((item) => item['回执编号'] === 'RCPT-B2-01')?.id)
  const confirmed = (confirmBatchReceipt(batchReceiptRows(), {
    确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: UNBLINDER,
  }).data?.rows ?? [])
  // 批准范围缩小，只剩 B2-1，原申请 B2-1、B2-2 无法对应
  const narrowed = handoffRows().map((item) =>
    item['交接联编号'] === 'HAND-B2-UNB' ? { ...item, 批准范围: 'B2-1' } : item,
  )
  const result = continueReceipt(receipts, narrowed, confirmed, targetId, 'unblinder', UNBLINDER)
  assert.equal(result.ok, true)
  assert.equal(result.data?.decision, '需重签')
  assert.equal(result.data?.receipt['状态'], '需重签')
})

test('没有发生新揭盲时，重新领取回执必须对应原批准范围', () => {
  const original = receiptRows()
  const base = {
    插入批次: 'B2',
    获准揭盲人: UNBLINDER,
    领用用途: '重领',
    原回执编号: 'RCPT-B2-01',
  }
  const within = reapplyReceipt(original, handoffRows(), 'unblinder', {
    ...base, 回执编号: 'RCPT-B2-03', 申请范围: 'B2-1',
  })
  assert.equal(within.ok, true)
  const beyond = reapplyReceipt(original, handoffRows(), 'unblinder', {
    ...base, 回执编号: 'RCPT-B2-04', 申请范围: 'B2-3',
  })
  assert.equal(beyond.ok, false)
  assert.match(beyond.message, /必须对应原批准范围/)
})

test('获准人领取 B2 后再次打开旧回执，仍只能拿到 B2 范围数据', () => {
  const confirmed = confirmBatchReceipt(batchReceiptRows(), {
    确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: UNBLINDER,
  }).data?.rows ?? []
  const receipts = receiptRows()
  const b2Id = Number(receipts.find((item) => item['回执编号'] === 'RCPT-B2-01')?.id)
  const opened = openReceipt(receipts, handoffRows(), confirmed, b2Id, 'unblinder', UNBLINDER)
  assert.equal(opened.ok, true)
  assert.deepEqual(opened.data?.accessibleSlots, ['B2-1', 'B2-2'])
  const b1Id = Number(receipts.find((item) => item['回执编号'] === 'RCPT-B1-01')?.id)
  const openB1 = openReceipt(receipts, handoffRows(), confirmed, b1Id, 'unblinder', UNBLINDER)
  assert.deepEqual(openB1.data?.accessibleSlots, ['B1-1', 'B1-2', 'B1-3'])
})

test('送检人打开回执只能看办理结论，取得范围为空且无标准值', () => {
  const receipts = receiptRows()
  const b2Id = Number(receipts.find((item) => item['回执编号'] === 'RCPT-B2-01')?.id)
  const opened = openReceipt(receipts, handoffRows(), batchReceiptRows(), b2Id, 'submitter', SUBMITTER)
  assert.equal(opened.ok, true)
  assert.deepEqual(opened.data?.accessibleSlots, [])
})

test('揭盲待办由回执派生：待收样等收样、需重签等重签', () => {
  const todos = buildUnblindTodos(receiptRows(), batchReceiptRows())
  const b2Todos = todos.filter((item) => item.插入批次 === 'B2')
  assert.equal(b2Todos.length, 2)
  assert.ok(b2Todos.every((item) => item.批次已收样 === false))
  const confirmed = confirmBatchReceipt(batchReceiptRows(), {
    确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: UNBLINDER,
  }).data?.rows ?? []
  const after = buildUnblindTodos(receiptRows(), confirmed)
  assert.ok(after.some((item) => item.插入批次 === 'B2' && item.待办提示.includes('可持原回执接续')))
})

test('送检人盲态导出不含标准值列；揭盲人导出仅含已收样批次且按批准范围脱敏', () => {
  const submitterFile = exportBlindData(blindRows(), 'submitter', handoffRows(), receiptRows(), batchReceiptRows(), SUBMITTER)
  assert.ok(!submitterFile.content.includes('标准值'))
  assert.ok(!submitterFile.content.includes('7.62') && !submitterFile.content.includes('12.40'))

  const unblindFile = exportBlindData(blindRows(), 'unblinder', handoffRows(), receiptRows(), batchReceiptRows(), UNBLINDER)
  assert.ok(unblindFile.content.includes('标准值'))
  assert.ok(!unblindFile.content.includes('B2-1'))
  assert.ok(unblindFile.content.includes('12.40'))
  // 揭盲人对 B1-1 有交接联批准且有回执申请范围，可读到真值
  const approved = approvedSlotsFor(handoffRows(), receiptRows(), 'B1', UNBLINDER)
  assert.deepEqual(approved, ['B1-1', 'B1-2', 'B1-3'])
})

test('同窗口：收样确认与送检人重领并发，送检人只取得盲态数据', () => {
  const state = {
    blindRows: blindRows(),
    handoffRows: handoffRows(),
    receiptRows: receiptRows(),
    batchReceiptRows: batchReceiptRows(),
  }
  const outcome = processSameWindow(state, [
    { type: 'confirmReceipt', input: { 确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: UNBLINDER } },
    { type: 'submitterReclaim', role: 'submitter', person: SUBMITTER, batch: 'B2' },
    { type: 'export', role: 'submitter', person: SUBMITTER },
    { type: 'export', role: 'unblinder', person: UNBLINDER },
  ])
  const reclaim = outcome.results.find((item) => item.event === '送检人重领')
  assert.equal(reclaim?.ok, true)
  const submitterExport = outcome.results.filter((item) => item.event === '导出')[0]
  assert.match(submitterExport.message, /不含标准值/)
  assert.ok(outcome.batchReceiptRows.some((item) => item['插入批次'] === 'B2' && item['收样状态'] === BATCH_RECEIVED))
})

test('同窗口揭盲人重新领取受原批准范围约束，越界被拦截', () => {
  const state = {
    blindRows: blindRows(),
    handoffRows: handoffRows(),
    receiptRows: receiptRows(),
    batchReceiptRows: batchReceiptRows(),
  }
  const outcome = processSameWindow(state, [
    {
      type: 'unblinderReapply',
      role: 'unblinder',
      input: {
        回执编号: 'RCPT-B2-BAD',
        插入批次: 'B2',
        获准揭盲人: UNBLINDER,
        申请范围: 'B2-3',
        领用用途: '越界重领',
        原回执编号: 'RCPT-B2-01',
      },
    },
  ])
  const reapplyEvent = outcome.results.find((item) => item.event === '揭盲人重新领取')
  assert.equal(reapplyEvent?.ok, false)
  assert.match(reapplyEvent?.message ?? '', /必须对应原批准范围/)
  assert.equal(outcome.receiptRows.length, state.receiptRows.length)
})

test('同一批 B2 两份用途不同的领用各自独立保留并各自进入待办', () => {
  const receipts = receiptRows()
  const b2 = receipts.filter((item) => item['插入批次'] === 'B2')
  assert.equal(b2.length, 2)
  assert.notEqual(b2[0]['领用用途'], b2[1]['领用用途'])
  const todos = buildUnblindTodos(receipts, batchReceiptRows()).filter((item) => item.插入批次 === 'B2')
  assert.equal(todos.length, 2)
})
