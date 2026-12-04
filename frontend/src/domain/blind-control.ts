/**
 * 盲样受控工作流的纯领域规则。
 *
 * 本文件不接触 localStorage、不读取时间、不发起网络请求，所有写操作都返回新数组，
 * 便于在 node:test 中直接验证送检人 / 获准揭盲人两条受控入口的规则。
 *
 * 角色模型：
 * - submitter 送检人：插入盲样、持有公开联；揭盲前只能核对瓶号、数量、插入位置，永不可读标准值。
 * - unblinder 获准揭盲人：凭揭盲联上的经办权限递交领用、收样后按批准范围揭盲。
 */

export type Row = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type Role = 'submitter' | 'unblinder'

export const SUBMITTER_ROLE: Role = 'submitter'
export const UNBLINDER_ROLE: Role = 'unblinder'

export const ROLE_LABEL: Record<Role, string> = {
  submitter: '送检人',
  unblinder: '获准揭盲人',
}

/** 标准值被受控隐藏时的占位文案。 */
export const MASKED_STANDARD = '******（受控，无权读取）'

export const PUBLIC_COPY = '公开联'
export const UNBLIND_COPY = '揭盲联'

export const HANDOFF_STATUSES = ['待同步', '盲态送达', '授权领用', '已关闭'] as const
export const RECEIPT_STATUSES = ['待收样', '已接续', '需重签', '已收样', '已关闭'] as const
export const BATCH_RECEIVED = '已收样'
export const BATCH_NOT_RECEIVED = '未收样'

export type ActionResult<T = undefined> = { ok: boolean; message: string; data?: T }

export function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

/** 把 "B2-1, B2-2；B2/3" 这类范围文本拆成槽位编号集合。 */
export function parseScope(scopeText: unknown): string[] {
  return text(scopeText)
    .split(/[,，;；、/\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function scopeToText(slots: string[]): string {
  return slots.join('、')
}

/** inner 是否完全落在 outer 批准范围内。 */
export function scopeWithin(innerSlots: string[], outerSlots: string[]): boolean {
  if (innerSlots.length === 0) return false
  const outer = new Set(outerSlots)
  return innerSlots.every((slot) => outer.has(slot))
}

export function slotId(row: Row): string {
  return text(row['瓶号'])
}

export function batchOf(row: Row): string {
  return text(row['插入批次'])
}

/** 该批次是否已经收样确认——揭盲与标准值读取的唯一闸门。 */
export function isBatchReceived(batchReceiptRows: Row[], batch: string): boolean {
  return batchReceiptRows.some(
    (row) => batchOf(row) === batch && text(row['收样状态']) === BATCH_RECEIVED,
  )
}

export function receivedBatches(batchReceiptRows: Row[]): Set<string> {
  return new Set(
    batchReceiptRows
      .filter((row) => text(row['收样状态']) === BATCH_RECEIVED)
      .map((row) => batchOf(row)),
  )
}

/* ------------------------------------------------------------------ */
/* 受控可见性                                                          */
/* ------------------------------------------------------------------ */

/**
 * 获准揭盲人当前可依批准范围办理的槽位：取揭盲联批准范围与本人有效回执申请范围的交集。
 * 揭盲仅对获准经办人开放，经办人以揭盲联上登记的「获准揭盲人」为准。
 */
export function approvedSlotsFor(
  handoffRows: Row[],
  receiptRows: Row[],
  batch: string,
  person: string,
): string[] {
  const approved = new Set<string>()
  for (const handoff of handoffRows) {
    if (
      batchOf(handoff) === batch &&
      text(handoff['联别']) === UNBLIND_COPY &&
      text(handoff['获准揭盲人']) === person &&
      text(handoff['状态']) !== '已关闭'
    ) {
      parseScope(handoff['批准范围']).forEach((slot) => approved.add(slot))
    }
  }
  const receiptSlots = new Set<string>()
  for (const receipt of receiptRows) {
    if (
      batchOf(receipt) === batch &&
      text(receipt['获准揭盲人']) === person &&
      text(receipt['状态']) !== '已关闭'
    ) {
      parseScope(receipt['申请范围']).forEach((slot) => receiptSlots.add(slot))
    }
  }
  return [...approved].filter((slot) => receiptSlots.has(slot))
}

/**
 * 标准值读取判定。
 * - 送检人：任何情况下都不能取得标准值。
 * - 获准揭盲人：批次确实已收样，且该槽位在本人批准范围内。
 */
export function canReadStandard(
  row: Row,
  role: Role,
  received: Set<string>,
  accessibleSlots: string[],
): boolean {
  if (role !== UNBLINDER_ROLE) return false
  if (!received.has(batchOf(row))) return false
  return accessibleSlots.includes(slotId(row))
}

/** 按角色过滤可见盲样：揭盲人只能看到确实已收样的批次。 */
export function visibleBlindRows(
  blindRows: Row[],
  role: Role,
  batchReceiptRows: Row[],
): Row[] {
  if (role === SUBMITTER_ROLE) return blindRows
  const received = receivedBatches(batchReceiptRows)
  return blindRows.filter((row) => received.has(batchOf(row)))
}

/**
 * 生成角色视图行：不修改原始数据，返回脱敏后的副本。
 * 送检人视图与揭盲人无权读取的行，标准值一律替换为受控占位。
 */
export function buildViewRows(
  blindRows: Row[],
  role: Role,
  handoffRows: Row[],
  receiptRows: Row[],
  batchReceiptRows: Row[],
  person: string,
): Row[] {
  const received = receivedBatches(batchReceiptRows)
  return visibleBlindRows(blindRows, role, batchReceiptRows).map((row) => {
    const accessible =
      role === UNBLINDER_ROLE
        ? approvedSlotsFor(handoffRows, receiptRows, batchOf(row), person)
        : []
    const readable = canReadStandard(row, role, received, accessible)
    if (readable) return { ...row }
    return { ...row, 标准值: MASKED_STANDARD }
  })
}

/** 送检人预览：只核对瓶号、数量、插入位置三个槽位信息，不含标准值。 */
export function previewBatch(
  blindRows: Row[],
  batch: string,
): { 瓶号: string; 数量: string; 插入位置: string }[] {
  return blindRows
    .filter((row) => batchOf(row) === batch)
    .map((row) => ({
      瓶号: text(row['瓶号']),
      数量: text(row['数量']),
      插入位置: text(row['插入位置']),
    }))
}

/* ------------------------------------------------------------------ */
/* 揭盲交接联：回网同步分别处理盲态送达与授权领用                       */
/* ------------------------------------------------------------------ */

function findHandoffs(handoffRows: Row[], batch: string): Row[] {
  return handoffRows.filter((row) => batchOf(row) === batch)
}

/**
 * 回网同步按交接联分别处理：
 * - 公开联：待同步 -> 盲态送达（送检人侧，只承载盲态信息）。
 * - 揭盲联：待同步 -> 授权领用（仅揭盲联登记的获准揭盲人可执行经办）。
 * 同批的公开联和揭盲联在同一次同步中一起传递。
 */
export function syncHandoffBatch(
  handoffRows: Row[],
  batch: string,
  role: Role,
  person: string,
): ActionResult<{ rows: Row[] }> {
  if (role !== UNBLINDER_ROLE) {
    return { ok: false, message: '只有获准揭盲人可以办理揭盲交接联同步，经办受控' }
  }
  const copies = findHandoffs(handoffRows, batch)
  if (copies.length === 0) {
    return { ok: false, message: `批次 ${batch} 没有登记揭盲交接联` }
  }
  const unblindCopy = copies.find((row) => text(row['联别']) === UNBLIND_COPY)
  if (!unblindCopy) {
    return { ok: false, message: `批次 ${batch} 缺少揭盲联，无法授权领用` }
  }
  if (text(unblindCopy['获准揭盲人']) !== person) {
    return { ok: false, message: `${person} 不是批次 ${batch} 揭盲联登记的获准经办人` }
  }
  let touched = false
  const rows = handoffRows.map((row) => {
    if (batchOf(row) !== batch) return row
    const isPublic = text(row['联别']) === PUBLIC_COPY
    const target = isPublic ? '盲态送达' : '授权领用'
    if (text(row['状态']) === target || text(row['状态']) === '已关闭') {
      return row
    }
    touched = true
    return { ...row, 状态: target, pending: target !== '授权领用' }
  })
  if (!touched) {
    return { ok: false, message: `批次 ${batch} 的交接联均已同步，没有待处理联` }
  }
  return {
    ok: true,
    message: `批次 ${batch} 已同步：公开联按盲态送达，揭盲联按授权领用`,
    data: { rows },
  }
}

/* ------------------------------------------------------------------ */
/* 领用回执：提前递交、收样接续、重新领取                               */
/* ------------------------------------------------------------------ */

function nextId(rows: Row[]): number {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

function findReceipt(receiptRows: Row[], receiptId: number): Row | undefined {
  return receiptRows.find((row) => Number(row.id) === Number(receiptId))
}

function handoffApprovedScope(handoffRows: Row[], batch: string, person: string): string[] {
  const slots = new Set<string>()
  for (const handoff of handoffRows) {
    if (
      batchOf(handoff) === batch &&
      text(handoff['联别']) === UNBLIND_COPY &&
      text(handoff['获准揭盲人']) === person &&
      text(handoff['状态']) !== '已关闭'
    ) {
      parseScope(handoff['批准范围']).forEach((slot) => slots.add(slot))
    }
  }
  return [...slots]
}

export type RequisitionInput = {
  回执编号: string
  插入批次: string
  获准揭盲人: string
  申请范围: string
  领用用途: string
  原回执编号?: string
}

/**
 * 获准揭盲人提前递交领用。
 * 收样确认尚未到达也允许递交，但批次保持未揭；申请范围必须落在揭盲联批准范围内。
 */
export function submitRequisition(
  receiptRows: Row[],
  handoffRows: Row[],
  role: Role,
  input: RequisitionInput,
): ActionResult<{ rows: Row[]; receipt: Row }> {
  if (role !== UNBLINDER_ROLE) {
    return { ok: false, message: '领用回执仅对获准揭盲人开放，送检人不能递交揭盲领用' }
  }
  const batch = text(input.插入批次)
  const person = text(input.获准揭盲人)
  const scope = parseScope(input.申请范围)
  if (!batch || !person || scope.length === 0) {
    return { ok: false, message: '回执编号、批次、获准揭盲人与申请范围为必填项' }
  }
  const approved = handoffApprovedScope(handoffRows, batch, person)
  if (approved.length === 0) {
    return { ok: false, message: `批次 ${batch} 没有登记给 ${person} 的有效揭盲联` }
  }
  if (!scopeWithin(scope, approved)) {
    return {
      ok: false,
      message: `申请范围 ${scopeToText(scope)} 超出揭盲联批准范围 ${scopeToText(approved)}`,
    }
  }
  if (input.原回执编号) {
    const original = receiptRows.find((row) => text(row['回执编号']) === text(input.原回执编号))
    if (!original) {
      return { ok: false, message: `原回执 ${input.原回执编号} 不存在，不能凭它重新领取` }
    }
    const originalScope = parseScope(original['申请范围'])
    if (!scopeWithin(scope, originalScope)) {
      return {
        ok: false,
        message: `重新领取范围必须对应原批准范围（原回执 ${text(original['回执编号'])}：${scopeToText(originalScope)}）`,
      }
    }
  }
  const receipt: Row = {
    id: nextId(receiptRows),
    status: '待收样',
    pending: true,
    abnormal: false,
    回执编号: text(input.回执编号),
    插入批次: batch,
    获准揭盲人: person,
    申请范围: scopeToText(scope),
    领用用途: text(input.领用用途),
    原回执编号: text(input.原回执编号 ?? ''),
    状态: '待收样',
    附注: '',
  }
  return {
    ok: true,
    message: `领用回执 ${input.回执编号} 已递交，批次 ${batch} 收样确认到达前保持未揭`,
    data: { rows: [...receiptRows, receipt], receipt },
  }
}

/** 登记批次收样确认；同一批次重复确认不会产生第二条已收样记录。 */
export function confirmBatchReceipt(
  batchReceiptRows: Row[],
  input: { 确认编号: string; 插入批次: string; 收样时间: string; 经办人: string },
): ActionResult<{ rows: Row[]; confirmation: Row }> {
  const batch = text(input.插入批次)
  if (!batch || !text(input.确认编号) || !text(input.收样时间)) {
    return { ok: false, message: '确认编号、批次与收样时间为必填项' }
  }
  if (isBatchReceived(batchReceiptRows, batch)) {
    return { ok: false, message: `批次 ${batch} 已完成收样确认，不能重复确认` }
  }
  const confirmation: Row = {
    id: nextId(batchReceiptRows),
    status: BATCH_RECEIVED,
    pending: false,
    abnormal: false,
    确认编号: text(input.确认编号),
    插入批次: batch,
    收样时间: text(input.收样时间),
    经办人: text(input.经办人),
    收样状态: BATCH_RECEIVED,
    附注: '',
  }
  return {
    ok: true,
    message: `批次 ${batch} 收样确认完成，揭盲待办已可接续办理`,
    data: { rows: [...batchReceiptRows, confirmation], confirmation },
  }
}

/**
 * 收样后持原回执继续办理。
 * - 申请范围仍在当前揭盲联批准范围内（没有发生新揭盲/范围变化）：原申请接续，回执置「已接续」。
 * - 范围已不能对应原批准：要求本人重新签收，回执置「需重签」。
 */
export function continueReceipt(
  receiptRows: Row[],
  handoffRows: Row[],
  batchReceiptRows: Row[],
  receiptId: number,
  role: Role,
  person: string,
): ActionResult<{ rows: Row[]; receipt: Row; decision: '已接续' | '需重签' }> {
  if (role !== UNBLINDER_ROLE) {
    return { ok: false, message: '只有获准揭盲人可以持回执接续办理' }
  }
  const receipt = findReceipt(receiptRows, receiptId)
  if (!receipt) return { ok: false, message: '没有找到该领用回执' }
  if (text(receipt['获准揭盲人']) !== person) {
    return { ok: false, message: '只能由回执本人持原回执办理' }
  }
  const status = text(receipt['状态'])
  if (status !== '待收样' && status !== '需重签') {
    return { ok: false, message: `回执当前为「${status}」，不需要接续办理` }
  }
  const batch = batchOf(receipt)
  if (!isBatchReceived(batchReceiptRows, batch)) {
    return { ok: false, message: `批次 ${batch} 收样确认尚未到达，回执保持待收样` }
  }
  const approved = handoffApprovedScope(handoffRows, batch, person)
  const requested = parseScope(receipt['申请范围'])
  const decision: '已接续' | '需重签' = scopeWithin(requested, approved) ? '已接续' : '需重签'
  const updated: Row = {
    ...receipt,
    状态: decision,
    status: decision,
    pending: decision === '需重签',
  }
  const rows = receiptRows.map((row) => (Number(row.id) === Number(receiptId) ? updated : row))
  return {
    ok: true,
    message:
      decision === '已接续'
        ? `回执 ${text(receipt['回执编号'])} 的原申请已接续办理，按原范围揭盲`
        : `回执 ${text(receipt['回执编号'])} 的范围已变化，需要本人重新签收后再领用`,
    data: { rows, receipt: updated, decision },
  }
}

/**
 * 重新领取：没有发生新揭盲时，新回执必须对应原批准范围。
 * 收样确认尚未到达也允许递交（同窗口场景），但批次仍保持未揭。
 */
export function reapplyReceipt(
  receiptRows: Row[],
  handoffRows: Row[],
  role: Role,
  input: RequisitionInput,
): ActionResult<{ rows: Row[]; receipt: Row }> {
  if (role !== UNBLINDER_ROLE) {
    return { ok: false, message: '重新领取仅对获准揭盲人开放' }
  }
  const original = receiptRows.find(
    (row) => text(row['回执编号']) === text(input.原回执编号),
  )
  if (!original) {
    return { ok: false, message: '重新领取必须携带原回执编号' }
  }
  if (text(original['获准揭盲人']) !== text(input.获准揭盲人)) {
    return { ok: false, message: '重新领取必须由回执本人办理' }
  }
  const requested = parseScope(input.申请范围)
  const originalScope = parseScope(original['申请范围'])
  if (!scopeWithin(requested, originalScope)) {
    return {
      ok: false,
      message: `没有发生新揭盲，重新领取回执必须对应原批准范围：${scopeToText(originalScope)}`,
    }
  }
  return submitRequisition(receiptRows, handoffRows, role, input)
}

/**
 * 打开回执查看。
 * - 送检人：可查看回执办理结论（原申请已接续 / 需本人再签），但取得数据为空，永不含标准值。
 * - 获准揭盲人本人：可见回执，可取得数据严格限定在回执申请范围与批准范围的交集，
 *   且批次必须已收样；打开旧回执也只能拿到该回执对应范围（如 B2）的数据。
 */
export function openReceipt(
  receiptRows: Row[],
  handoffRows: Row[],
  batchReceiptRows: Row[],
  receiptId: number,
  role: Role,
  person: string,
): ActionResult<{ receipt: Row; accessibleSlots: string[]; batchReceived: boolean }> {
  const receipt = findReceipt(receiptRows, receiptId)
  if (!receipt) return { ok: false, message: '没有找到该领用回执' }
  const batch = batchOf(receipt)
  const received = isBatchReceived(batchReceiptRows, batch)
  if (role === SUBMITTER_ROLE) {
    return {
      ok: true,
      message: `回执当前「${text(receipt['状态'])}」，送检人仅可查看办理结论，不能取得标准值`,
      data: { receipt, accessibleSlots: [], batchReceived: received },
    }
  }
  if (text(receipt['获准揭盲人']) !== person) {
    return { ok: false, message: '该回执不属于当前经办人，无权打开' }
  }
  const approved = handoffApprovedScope(handoffRows, batch, person)
  const accessible = parseScope(receipt['申请范围']).filter((slot) => approved.includes(slot))
  return {
    ok: true,
    message: received
      ? `回执已打开，可取得范围：${scopeToText(accessible) || '（空）'}`
      : '批次尚未收样，回执可查看但暂无可取得数据',
    data: { receipt, accessibleSlots: received ? accessible : [], batchReceived: received },
  }
}

/* ------------------------------------------------------------------ */
/* 揭盲待办：领用结果同步                                              */
/* ------------------------------------------------------------------ */

export type UnblindTodo = {
  id: number
  回执编号: string
  插入批次: string
  获准揭盲人: string
  申请范围: string
  领用用途: string
  回执状态: string
  批次已收样: boolean
  待办提示: string
}

/** 揭盲待办由回执派生：待收样的等收样，需重签的等本人重新签收。 */
export function buildUnblindTodos(
  receiptRows: Row[],
  batchReceiptRows: Row[],
): UnblindTodo[] {
  return receiptRows
    .filter((row) => ['待收样', '需重签'].includes(text(row['状态'])))
    .map((row) => {
      const received = isBatchReceived(batchReceiptRows, batchOf(row))
      const status = text(row['状态'])
      const hint =
        status === '需重签'
          ? '范围已变化，等待本人重新签收'
          : received
            ? '批次已收样，可持原回执接续办理'
            : '已提前递交领用，等待批次收样确认'
      return {
        id: Number(row.id),
        回执编号: text(row['回执编号']),
        插入批次: batchOf(row),
        获准揭盲人: text(row['获准揭盲人']),
        申请范围: text(row['申请范围']),
        领用用途: text(row['领用用途']),
        回执状态: status,
        批次已收样: received,
        待办提示: hint,
      }
    })
}

/* ------------------------------------------------------------------ */
/* 受控导出：送检人盲态下载，揭盲人按批准范围                          */
/* ------------------------------------------------------------------ */

function csvCell(value: unknown): string {
  let textValue = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(textValue)) textValue = `'${textValue}`
  return `"${textValue.replace(/"/g, '""')}"`
}

/**
 * 盲样数据导出。
 * - 送检人：预览和盲态下载均不含标准值，标准值整列不下发。
 * - 获准揭盲人：只能导出已收样批次，标准值仅对批准范围内槽位下发。
 */
export function exportBlindData(
  blindRows: Row[],
  role: Role,
  handoffRows: Row[],
  receiptRows: Row[],
  batchReceiptRows: Row[],
  person: string,
): { filename: string; content: string } {
  const view = buildViewRows(blindRows, role, handoffRows, receiptRows, batchReceiptRows, person)
  const blindColumns = ['盲样编号', '插入批次', '插入位置', '瓶号', '数量', '送检人']
  const columns = role === SUBMITTER_ROLE ? blindColumns : [...blindColumns, '标准值']
  const lines = [columns.map(csvCell).join(',')]
  for (const row of view) {
    lines.push(columns.map((column) => csvCell(row[column] ?? '')).join(','))
  }
  return {
    filename: role === SUBMITTER_ROLE ? 'blind-blind-state.csv' : 'blind-unblinded.csv',
    content: `﻿${lines.join('\n')}`,
  }
}

/* ------------------------------------------------------------------ */
/* 同窗口事务：收样确认与重新领取/导出并发时按受控规则原子处理          */
/* ------------------------------------------------------------------ */

export type WindowEvent =
  | { type: 'confirmReceipt'; input: { 确认编号: string; 插入批次: string; 收样时间: string; 经办人: string } }
  | { type: 'unblinderReapply'; role: Role; input: RequisitionInput }
  | { type: 'submitterReclaim'; role: Role; person: string; batch: string }
  | { type: 'export'; role: Role; person: string }

export type WindowState = {
  blindRows: Row[]
  handoffRows: Row[]
  receiptRows: Row[]
  batchReceiptRows: Row[]
}

export type WindowOutcome = WindowState & {
  results: { event: string; ok: boolean; message: string }[]
}

/**
 * 把同一窗口内并发到达的事件按登记顺序串行应用，保证：
 * - 收样确认与重新领取同窗口发生时，回执/收样状态一致，不出现未收样先揭盲；
 * - 并发导出时送检人只能取得盲态数据，获准揭盲人依批准范围办理。
 */
export function processSameWindow(state: WindowState, events: WindowEvent[]): WindowOutcome {
  let work: WindowState = {
    blindRows: state.blindRows.map((row) => ({ ...row })),
    handoffRows: state.handoffRows.map((row) => ({ ...row })),
    receiptRows: state.receiptRows.map((row) => ({ ...row })),
    batchReceiptRows: state.batchReceiptRows.map((row) => ({ ...row })),
  }
  const results: WindowOutcome['results'] = []
  for (const event of events) {
    if (event.type === 'confirmReceipt') {
      const outcome = confirmBatchReceipt(work.batchReceiptRows, event.input)
      results.push({ event: '收样确认', ok: outcome.ok, message: outcome.message })
      if (outcome.ok && outcome.data) work = { ...work, batchReceiptRows: outcome.data.rows }
      continue
    }
    if (event.type === 'unblinderReapply') {
      const outcome = reapplyReceipt(work.receiptRows, work.handoffRows, event.role, event.input)
      results.push({ event: '揭盲人重新领取', ok: outcome.ok, message: outcome.message })
      if (outcome.ok && outcome.data) work = { ...work, receiptRows: outcome.data.rows }
      continue
    }
    if (event.type === 'submitterReclaim') {
      if (event.role !== SUBMITTER_ROLE) {
        results.push({ event: '送检人重领', ok: false, message: '该入口仅送检人可用' })
        continue
      }
      const batch = text(event.batch)
      const stillBlind = work.blindRows
        .filter((row) => batchOf(row) === batch)
        .map((row) => ({ ...row, 标准值: MASKED_STANDARD }))
      results.push({
        event: '送检人重领',
        ok: stillBlind.length > 0,
        message:
          stillBlind.length > 0
            ? `送检人重新领取批次 ${batch}，仅取得盲态数据（瓶号/数量/插入位置），标准值不下发`
            : `批次 ${batch} 没有可重领的盲样`,
      })
      continue
    }
    const exported = exportBlindData(
      work.blindRows,
      event.role,
      work.handoffRows,
      work.receiptRows,
      work.batchReceiptRows,
      event.person,
    )
    const blindSafe =
      event.role !== UNBLINDER_ROLE && !exported.content.includes('标准值')
    results.push({
      event: '导出',
      ok: true,
      message:
        event.role === SUBMITTER_ROLE
          ? blindSafe
            ? '并发导出：送检人仅取得盲态数据，导出内容不含标准值列'
            : '受控拦截：送检人导出异常包含标准值'
          : '并发导出：获准揭盲人依批准范围取得已收样批次数据',
    })
  }
  return { ...work, results }
}
