<template>
  <section class="page blind-control" data-module="blind_control">
    <header class="page-head">
      <div>
        <h2>盲样揭盲管控</h2>
        <p class="page-desc">
          送检人与获准揭盲人使用不同受控入口：送检人揭盲前只能核对瓶号、数量、插入位置；揭盲仅对获准经办人开放，且只能查看确实已收样的批次。
        </p>
      </div>
      <div class="role-switch">
        <button
          v-for="option in roleOptions"
          :key="option.role"
          class="btn"
          :class="{ primary: role === option.role }"
          type="button"
          :data-testid="`role-${option.role}`"
          @click="switchRole(option.role)"
        >
          {{ option.label }}入口（{{ option.person }}）
        </button>
      </div>
    </header>

    <p class="status-legend" data-testid="current-role">
      当前受控入口：<strong>{{ roleLabel(role) }}</strong> · 经办人：<strong>{{ person }}</strong>
    </p>

    <nav class="tab-bar">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="btn"
        :class="{ primary: activeTab === tab.key }"
        type="button"
        :data-testid="`tab-${tab.key}`"
        @click="activeTab = tab.key"
      >
        {{ tab.label }}
      </button>
    </nav>

    <p v-if="notice" class="notice" :data-testid="'notice'" :class="{ error: !noticeOk }">{{ notice }}</p>

    <!-- 1. 盲样受控视图 -->
    <div v-if="activeTab === 'slots'" class="tab-panel">
      <div class="page-actions">
        <button v-if="role === 'submitter'" class="btn" type="button" data-testid="preview-b2" @click="loadPreview('B2')">
          预览 B2 三个槽位
        </button>
        <button class="btn primary" type="button" data-testid="controlled-export" @click="exportData">
          {{ role === 'submitter' ? '盲态下载（不含标准值）' : '按批准范围导出' }}
        </button>
      </div>

      <div v-if="previewRows.length" class="preview-box" data-testid="preview-box">
        <h4>B2 槽位核对（仅瓶号 / 数量 / 插入位置）</h4>
        <table class="data-table">
          <thead><tr><th>瓶号</th><th>数量</th><th>插入位置</th></tr></thead>
          <tbody>
            <tr v-for="item in previewRows" :key="item.瓶号">
              <td>{{ item.瓶号 }}</td><td>{{ item.数量 }}</td><td>{{ item.插入位置 }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th v-for="column in blindColumns" :key="column">{{ column }}</th>
            <th>当前状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in viewRows" :key="String(row.id)" :data-testid="`slot-${row.id}`">
            <td v-for="column in blindColumns" :key="column" :data-testid="`cell-${row.id}-${column}`">{{ row[column] ?? '—' }}</td>
            <td>{{ row.status }}</td>
          </tr>
          <tr v-if="!viewRows.length">
            <td :colspan="blindColumns.length + 1" class="empty-state">
              获准揭盲人只能查看确实已收样的批次，当前没有可见批次
            </td>
          </tr>
        </tbody>
      </table></div>
      <p v-if="role === 'submitter'" class="hint">送检人视图的标准值始终受控隐藏，盲态下载不包含标准值列。</p>
    </div>

    <!-- 2. 揭盲交接联 -->
    <div v-if="activeTab === 'handoff'" class="tab-panel">
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr><th>交接联编号</th><th>批次</th><th>联别</th><th>送检人</th><th>获准揭盲人</th><th>批准范围</th><th>用途</th><th>状态</th><th>可执行动作</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in handoffRows" :key="String(row.id)" :data-testid="`handoff-${row.id}`">
            <td>{{ row.交接联编号 }}</td>
            <td>{{ row.插入批次 }}</td>
            <td>{{ row.联别 }}</td>
            <td>{{ row.送检人 }}</td>
            <td>{{ row.获准揭盲人 || '—' }}</td>
            <td>{{ row.批准范围 || '—' }}</td>
            <td>{{ row.用途说明 }}</td>
            <td>{{ row.状态 }}</td>
            <td class="row-actions">
              <button
                v-if="role === 'unblinder' && row.状态 === '待同步'"
                class="link"
                type="button"
                :data-testid="`sync-handoff-${row.插入批次}`"
                @click="doSync(String(row.插入批次))"
              >
                回网同步本批
              </button>
              <span v-else class="hint">{{ role === 'submitter' ? '仅可查看公开联进度' : '已处理' }}</span>
            </td>
          </tr>
        </tbody>
      </table></div>
      <p class="hint">回网同步按揭盲交接联分别处理：公开联按盲态送达、揭盲联按授权领用，同批两联一起传递；经办仅限揭盲联登记的获准揭盲人。</p>
    </div>

    <!-- 3. 领用回执与揭盲待办 -->
    <div class="tab-panel" v-show="activeTab === 'receipt'">
      <div class="page-actions">
        <button v-if="role === 'unblinder'" class="btn primary" type="button" data-testid="open-requisition" @click="openRequisitionModal">
          递交领用（收样前可提前递交）
        </button>
      </div>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr><th>回执编号</th><th>批次</th><th>获准揭盲人</th><th>申请范围</th><th>用途</th><th>原回执</th><th>状态</th><th>可执行动作</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in receiptRows" :key="String(row.id)" :data-testid="`receipt-${row.id}`">
            <td>{{ row.回执编号 }}</td>
            <td>{{ row.插入批次 }}</td>
            <td>{{ row.获准揭盲人 }}</td>
            <td>{{ row.申请范围 }}</td>
            <td>{{ row.领用用途 }}</td>
            <td>{{ row.原回执编号 || '—' }}</td>
            <td>{{ row.状态 }}</td>
            <td class="row-actions">
              <template v-if="role === 'unblinder' && row.获准揭盲人 === person">
                <button
                  v-if="row.状态 === '待收样' || row.状态 === '需重签'"
                  class="link" type="button"
                  :data-testid="`continue-${row.id}`"
                  @click="doContinue(Number(row.id))"
                >持原回执继续</button>
                <button
                  v-if="row.状态 === '需重签'"
                  class="link" type="button"
                  :data-testid="`reapply-${row.id}`"
                  @click="openReapplyModal(row)"
                >重新签收</button>
                <button class="link" type="button" :data-testid="`open-receipt-${row.id}`" @click="doOpenReceipt(Number(row.id))">打开回执</button>
              </template>
              <button
                v-else-if="role === 'submitter'"
                class="link" type="button"
                :data-testid="`submitter-open-${row.id}`"
                @click="doOpenReceipt(Number(row.id))"
              >查看办理结论</button>
              <span v-else class="hint">无权操作</span>
            </td>
          </tr>
        </tbody>
      </table></div>

      <h4>揭盲待办（领用结果同步）</h4>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>回执编号</th><th>批次</th><th>获准揭盲人</th><th>申请范围</th><th>回执状态</th><th>批次已收样</th><th>待办提示</th></tr></thead>
        <tbody>
          <tr v-for="todo in todos" :key="todo.id" :data-testid="`todo-${todo.id}`">
            <td>{{ todo.回执编号 }}</td>
            <td>{{ todo.插入批次 }}</td>
            <td>{{ todo.获准揭盲人 }}</td>
            <td>{{ todo.申请范围 }}</td>
            <td>{{ todo.回执状态 }}</td>
            <td>{{ todo.批次已收样 ? '是' : '否' }}</td>
            <td>{{ todo.待办提示 }}</td>
          </tr>
          <tr v-if="!todos.length"><td colspan="7" class="empty-state">暂无待办</td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- 4. 批次收样确认 -->
    <div v-if="activeTab === 'receive'" class="tab-panel">
      <div class="page-actions">
        <button v-if="role === 'unblinder'" class="btn primary" type="button" data-testid="open-receive" @click="openReceiveModal">
          登记批次收样确认
        </button>
      </div>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>确认编号</th><th>批次</th><th>收样时间</th><th>经办人</th><th>收样状态</th></tr></thead>
        <tbody>
          <tr v-for="row in batchRows" :key="String(row.id)" :data-testid="`batch-${row.插入批次}`">
            <td>{{ row.确认编号 }}</td><td>{{ row.插入批次 }}</td><td>{{ row.收样时间 }}</td><td>{{ row.经办人 }}</td><td>{{ row.收样状态 }}</td>
          </tr>
          <tr v-if="!batchRows.length"><td colspan="5" class="empty-state">尚无批次完成收样确认</td></tr>
        </tbody>
      </table></div>
      <p class="hint">只有确实已收样的批次才会出现在获准揭盲人的盲样视图里，并允许按批准范围读取标准值。</p>
    </div>

    <!-- 5. 同窗口并发事务 -->
    <div v-if="activeTab === 'window'" class="tab-panel">
      <p class="hint">模拟收样确认、送检人重领、揭盲人重新领取、导出在同一窗口并发到达，按登记顺序原子处理。</p>
      <div class="page-actions">
        <button class="btn primary" type="button" data-testid="window-scenario" @click="runScenario">
          运行 B2 同窗口场景
        </button>
      </div>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>顺序</th><th>事件</th><th>结果</th><th>处理说明</th></tr></thead>
        <tbody>
          <tr v-for="(item, index) in windowResults" :key="index" :data-testid="`window-result-${index}`">
            <td>{{ index + 1 }}</td><td>{{ item.event }}</td>
            <td :class="item.ok ? 'ok-text' : 'error-text'">{{ item.ok ? '通过' : '拦截' }}</td>
            <td>{{ item.message }}</td>
          </tr>
          <tr v-if="!windowResults.length"><td colspan="4" class="empty-state">尚未运行</td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- 领用弹窗 -->
    <div v-if="modal === 'requisition'" class="modal-backdrop" data-testid="requisition-modal">
      <form class="modal" @submit.prevent="submitRequisitionForm">
        <h3>{{ reapply ? '重新领取（须对应原批准范围）' : '递交领用回执' }}</h3>
        <label class="create-field"><span>回执编号</span><input v-model="form.回执编号" data-testid="form-receipt-no" required /></label>
        <label class="create-field"><span>插入批次</span><input v-model="form.插入批次" data-testid="form-batch" required /></label>
        <label class="create-field"><span>申请范围（槽位，顿号分隔）</span><input v-model="form.申请范围" data-testid="form-scope" required /></label>
        <label class="create-field"><span>领用用途</span><input v-model="form.领用用途" data-testid="form-purpose" required /></label>
        <label v-if="reapply" class="create-field"><span>原回执编号</span><input v-model="form.原回执编号" data-testid="form-origin" required /></label>
        <div class="page-actions">
          <button class="btn" type="button" @click="modal = ''">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-requisition">确认递交</button>
        </div>
      </form>
    </div>

    <!-- 收样弹窗 -->
    <div v-if="modal === 'receive'" class="modal-backdrop" data-testid="receive-modal">
      <form class="modal" @submit.prevent="submitReceiveForm">
        <h3>登记批次收样确认</h3>
        <label class="create-field"><span>确认编号</span><input v-model="receiveForm.确认编号" data-testid="rcv-no" required /></label>
        <label class="create-field"><span>插入批次</span><input v-model="receiveForm.插入批次" data-testid="rcv-batch" required /></label>
        <label class="create-field"><span>收样时间</span><input v-model="receiveForm.收样时间" data-testid="rcv-time" required /></label>
        <div class="page-actions">
          <button class="btn" type="button" @click="modal = ''">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-receive">确认收样</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  batchPreview,
  controlledBlindRows,
  controlledExport,
  continueRequisition,
  createReapply,
  createRequisition,
  downloadControlled,
  openRequisition,
  receiveBatch,
  roleLabel,
  runSameWindow,
  syncHandoff,
  unblindTodos,
} from '@/api/blind-control-service'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type { RequisitionInput, Role, Row, WindowEvent } from '@/domain/blind-control'

const roleOptions: { role: Role; label: string; person: string }[] = [
  { role: 'submitter', label: '送检人', person: '采样员甲' },
  { role: 'unblinder', label: '获准揭盲人', person: '揭盲员乙' },
]
const tabs = [
  { key: 'slots', label: '盲样受控视图' },
  { key: 'handoff', label: '揭盲交接联' },
  { key: 'receipt', label: '领用回执与待办' },
  { key: 'receive', label: '批次收样确认' },
  { key: 'window', label: '同窗口并发' },
] as const

const role = ref<Role>('submitter')
const person = ref('采样员甲')
const activeTab = ref('slots')
const notice = ref('')
const noticeOk = ref(true)
const viewRows = ref<Row[]>([])
const handoffRows = ref<EntryRow[]>([])
const receiptRows = ref<EntryRow[]>([])
const batchRows = ref<EntryRow[]>([])
const todos = ref<ReturnType<typeof unblindTodos>>([])
const previewRows = ref<ReturnType<typeof batchPreview>>([])
const windowResults = ref<ReturnType<typeof runSameWindow>>([])
const modal = ref<'' | 'requisition' | 'receive'>('')
const reapply = ref(false)

const blindColumns = ['盲样编号', '插入批次', '插入位置', '瓶号', '数量', '标准值', '送检人']
const emptyForm = (): RequisitionInput => ({
  回执编号: '',
  插入批次: 'B2',
  获准揭盲人: '揭盲员乙',
  申请范围: '',
  领用用途: '',
  原回执编号: '',
})
const form = ref<RequisitionInput>(emptyForm())
const receiveForm = ref({ 确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: '揭盲员乙' })

function flash(message: string, ok = true) {
  notice.value = message
  noticeOk.value = ok
}

function switchRole(next: Role) {
  role.value = next
  person.value = roleOptions.find((item) => item.role === next)?.person ?? ''
  previewRows.value = []
  refresh()
}

function refresh() {
  viewRows.value = controlledBlindRows(role.value, person.value)
  handoffRows.value = listRows('blind_handoff')
  receiptRows.value = listRows('blind_receipt')
  batchRows.value = listRows('batch_receipt')
  todos.value = unblindTodos()
}

function loadPreview(batch: string) {
  if (role.value !== 'submitter') {
    flash('槽位预览是送检人入口的受控动作', false)
    return
  }
  previewRows.value = batchPreview(batch)
  flash('预览仅含瓶号、数量、插入位置，不含标准值')
}

function doSync(batch: string) {
  const result = syncHandoff(batch, role.value, person.value)
  flash(result.message, result.ok)
  refresh()
}

function openRequisitionModal() {
  reapply.value = false
  form.value = emptyForm()
  modal.value = 'requisition'
}

function openReapplyModal(row: EntryRow) {
  reapply.value = true
  form.value = {
    回执编号: '',
    插入批次: String(row.插入批次 ?? ''),
    获准揭盲人: person.value,
    申请范围: String(row.申请范围 ?? ''),
    领用用途: String(row.领用用途 ?? ''),
    原回执编号: String(row.回执编号 ?? ''),
  }
  modal.value = 'requisition'
}

function submitRequisitionForm() {
  const result = reapply.value
    ? createReapply(role.value, { ...form.value })
    : createRequisition(role.value, { ...form.value })
  modal.value = ''
  flash(result.message, result.ok)
  refresh()
}

function doContinue(receiptId: number) {
  const result = continueRequisition(receiptId, role.value, person.value)
  flash(result.message, result.ok)
  refresh()
}

function doOpenReceipt(receiptId: number) {
  const outcome = openRequisition(receiptId, role.value, person.value)
  if (!outcome.ok) {
    flash(outcome.message, false)
    return
  }
  const data = outcome.data
  const scope = data ? data.accessibleSlots.join('、') : ''
  flash(
    `${outcome.message}${scope ? `；可取得槽位：${scope}` : '；本次不取得标准值'}`,
    outcome.ok,
  )
  refresh()
}

function openReceiveModal() {
  modal.value = 'receive'
}

function submitReceiveForm() {
  const result = receiveBatch({ ...receiveForm.value })
  modal.value = ''
  flash(result.message, result.ok)
  refresh()
}

function exportData() {
  const file = controlledExport(role.value, person.value)
  const containsStandard = file.content.includes('标准值')
  downloadControlled(role.value, person.value)
  if (role.value === 'submitter') {
    flash(containsStandard ? '受控拦截：送检人导出异常包含标准值' : '送检人仅取得盲态数据，导出不含标准值列', !containsStandard)
  } else {
    flash('获准揭盲人依批准范围导出，仅含已收样批次且标准值按范围下发')
  }
}

function runScenario() {
  // 收样确认与送检人重领在同一窗口发生；揭盲人重新领取必须对应原批准范围；并发导出送检人只能拿到盲态数据。
  const events: WindowEvent[] = [
    {
      type: 'confirmReceipt',
      input: { 确认编号: 'RCV-B2', 插入批次: 'B2', 收样时间: '2026-12-04', 经办人: '揭盲员乙' },
    },
    { type: 'submitterReclaim', role: 'submitter', person: '采样员甲', batch: 'B2' },
    {
      type: 'unblinderReapply',
      role: 'unblinder',
      input: {
        回执编号: 'RCPT-B2-03',
        插入批次: 'B2',
        获准揭盲人: '揭盲员乙',
        申请范围: 'B2-1',
        领用用途: '凭原回执 RCPT-B2-01 重新领取（对应原批准范围）',
        原回执编号: 'RCPT-B2-01',
      },
    },
    { type: 'export', role: 'submitter', person: '采样员甲' },
    { type: 'export', role: 'unblinder', person: '揭盲员乙' },
  ]
  windowResults.value = runSameWindow(events)
  refresh()
  flash('同窗口事务处理完成，见下表处理说明')
}

onMounted(refresh)
</script>

<style scoped>
.role-switch,
.tab-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0;
}
.tab-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.notice {
  background: #e6f4ea;
  border: 1px solid #93c9a4;
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 13px;
}
.notice.error {
  background: #fdecea;
  border-color: #e3a39c;
}
.hint {
  color: var(--muted);
  font-size: 12px;
}
.ok-text {
  color: #1e7d43;
}
.preview-box {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}
.preview-box h4 {
  margin: 0 0 8px;
}
</style>
