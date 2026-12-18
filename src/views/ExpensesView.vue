<script setup>
import { onMounted, reactive, ref } from 'vue'
import api from '@/api/client'
import FloatingJobButtons from '@/components/FloatingJobButtons.vue'
import ToggleSwitch from '@/components/ToggleSwitch.vue'

const expenses = ref([])
const loading = ref(false)
const saving = ref(false)
const adding = ref(false)
const mainMsg = ref('')
const mainError = ref('')
const tempMsg = ref('')
const didQueue = ref(false)
const timesRun = ref(0)
const deleteId = ref(null)
const showDeleteModal = ref(false)

const newExpense = reactive({
  vnd_bill: '',
  vnd_frequency_value: '',
  amount: '',
})

/** Native <input type="date"> only accepts YYYY-MM-DD. */
function toDateInputValue(value) {
  if (value == null || value === '') return ''
  const raw = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const datePart = raw.split(/[\sT]/)[0]
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return datePart
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return ''
  const y = parsed.getFullYear()
  const m = String(parsed.getMonth() + 1).padStart(2, '0')
  const d = String(parsed.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const todayStr = toDateInputValue(new Date())

/** Expense date is before today (today itself hasn't passed yet). */
function isPassed(item) {
  return Boolean(item.vnd_frequency_value) && item.vnd_frequency_value < todayStr
}

/** "Y-m-01" / "Y-m-15" -> e.g. "Jan 1 paycheck". */
function paycheckLabel(paycheckDate) {
  if (!paycheckDate) return ''
  const [y, m, d] = String(paycheckDate).split('-').map(Number)
  if (!y || !m || !d) return ''
  const month = new Date(y, m - 1, d).toLocaleString('en-US', { month: 'short' })
  return `${month} ${d} paycheck`
}

async function loadExpenses() {
  loading.value = true
  mainError.value = ''
  try {
    const { data } = await api.get('/api/expenses/list.php')
    expenses.value = (data.expenses || []).map((item) => ({
      ...item,
      vnd_frequency_value: toDateInputValue(item.vnd_frequency_value),
      watch_flag: Boolean(item.watch_flag),
      is_paid: Boolean(item.is_paid),
      unmark_later: Boolean(item.unmark_later),
    }))
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to load expenses.'
  } finally {
    loading.value = false
  }
}

async function updateAll() {
  mainMsg.value = ''
  mainError.value = ''
  if (expenses.value.some((item) => !String(item.vnd_bill ?? '').trim())) {
    mainError.value = 'Every expense needs a description.'
    return
  }
  saving.value = true
  try {
    const { data } = await api.post('/api/expenses/update.php', {
      items: expenses.value.map((item) => ({
        vnd_id: item.vnd_id,
        vnd_bill: String(item.vnd_bill ?? '').trim(),
        vnd_frequency_value: item.vnd_frequency_value,
        amount: item.amount,
        watch_flag: item.watch_flag ? 1 : 0,
      })),
    })
    mainMsg.value = data.message || 'You have updated your Future Expenses.'
    await loadExpenses()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to update expenses.'
  } finally {
    saving.value = false
  }
}

async function addExpense() {
  adding.value = true
  mainMsg.value = ''
  mainError.value = ''
  try {
    const { data } = await api.post('/api/expenses/create.php', {
      vnd_bill: newExpense.vnd_bill.trim(),
      vnd_frequency_value: newExpense.vnd_frequency_value,
      amount: Number(newExpense.amount) || 0,
    })
    mainMsg.value = data.message || 'You have added a future expense.'
    newExpense.vnd_bill = ''
    newExpense.vnd_frequency_value = ''
    newExpense.amount = ''
    await loadExpenses()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to add expense.'
  } finally {
    adding.value = false
  }
}

const savingUnmarkLater = ref(new Set())

/**
 * Saves as soon as the switch is flipped. Uses the paycheck_date the list loaded,
 * not any date edited since, and flips back if the save fails.
 */
async function toggleUnmarkLater(item, value) {
  if (savingUnmarkLater.value.has(item.vnd_id)) return
  const previous = item.unmark_later
  item.unmark_later = value
  savingUnmarkLater.value.add(item.vnd_id)
  mainError.value = ''
  try {
    await api.post('/api/expenses/unmark_later.php', {
      vnd_id: item.vnd_id,
      paycheck_date: item.paycheck_date,
      unmark_later: value ? 1 : 0,
    })
  } catch (err) {
    item.unmark_later = previous
    mainError.value = err.response?.data?.message || 'Failed to save Unmark later.'
  } finally {
    savingUnmarkLater.value.delete(item.vnd_id)
  }
}

function openDelete(item) {
  deleteId.value = item.vnd_id
  showDeleteModal.value = true
}

function closeDelete() {
  deleteId.value = null
  showDeleteModal.value = false
}

async function confirmDelete() {
  if (!deleteId.value) return
  try {
    const { data } = await api.post('/api/expenses/delete.php', { vnd_id: deleteId.value })
    mainMsg.value = data.message || 'You have deleted a future expense.'
    mainError.value = ''
    closeDelete()
    await loadExpenses()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to delete expense.'
  }
}

async function queueDateJob(testMode) {
  mainMsg.value = ''
  mainError.value = ''
  tempMsg.value = 'Queueing job...'
  didQueue.value = true
  timesRun.value = 0
  try {
    const { data } = await api.get(`/api/queue_date_job.php?test_mode=${testMode}`)
    if (data?.return_status === 'success') {
      checkJobsDone()
    } else {
      tempMsg.value = ''
      mainError.value = data?.error || 'Error queueing job.'
      didQueue.value = false
    }
  } catch (err) {
    tempMsg.value = ''
    mainError.value = err.response?.data?.message || 'Error queueing job.'
    didQueue.value = false
  }
}

async function checkJobsDone() {
  if (!didQueue.value) return
  try {
    const { data } = await api.get('/api/check_date_job_done.php')
    if (data?.return_status === 'done') {
      tempMsg.value = ''
      mainMsg.value = 'All jobs completed.'
      mainError.value = ''
      didQueue.value = false
    } else {
      setTimeout(checkJobsDone, 5000)
    }
  } catch {
    if (timesRun.value > 12) {
      mainError.value = 'Error checking job status. Please try again later.'
      tempMsg.value = ''
      didQueue.value = false
      return
    }
    timesRun.value += 1
    setTimeout(checkJobsDone, 5000)
  }
}

onMounted(loadExpenses)
</script>

<template>
  <!-- pb-28 leaves room so the floating job buttons never cover the last form -->
  <div class="space-y-4 pb-28">
    <h2 class="text-xl font-semibold text-neutral-900 sm:text-2xl dark:text-white">
      Future Expenses
    </h2>

    <FloatingJobButtons :disabled="didQueue" @run="queueDateJob" />

    <div
      v-if="mainError"
      class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
    >
      {{ mainError }}
    </div>
    <div
      v-if="mainMsg"
      class="rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 dark:border-success-800 dark:bg-success-900/30 dark:text-success-200"
    >
      {{ mainMsg }}
    </div>
    <div
      v-if="tempMsg"
      class="rounded-xl border border-info-200 bg-info-50 px-4 py-3 text-sm text-info-700 dark:border-info-800 dark:bg-info-900/30 dark:text-info-200"
    >
      {{ tempMsg }}
    </div>

    <div
      class="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-600 dark:bg-dark-2"
    >
      <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 class="text-lg font-semibold text-neutral-900 dark:text-white">Current List</h3>
        <button
          type="button"
          class="rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
          :disabled="saving || !expenses.length"
          @click="updateAll"
        >
          {{ saving ? 'Updating…' : 'Update All' }}
        </button>
      </div>

      <div v-if="loading" class="py-8 text-center text-neutral-500">Loading expenses…</div>

      <div v-else-if="!expenses.length" class="py-8 text-center text-neutral-500">
        No future expenses yet.
      </div>

      <!-- Mobile cards -->
      <div v-else class="space-y-3 md:hidden">
        <div
          v-for="item in expenses"
          :key="`m-${item.vnd_id}`"
          class="rounded-xl border p-3"
          :class="
            item.is_paid
              ? 'border-success-300 bg-success-50/60 dark:border-success-800 dark:bg-success-900/20'
              : 'border-neutral-200 dark:border-neutral-600'
          "
        >
          <div class="mb-2 flex flex-wrap items-center gap-2">
              <span
                v-if="item.is_paid"
                class="inline-flex items-center gap-1 rounded-full bg-success-100 px-2 py-0.5 text-xs font-semibold text-success-700 dark:bg-success-900/40 dark:text-success-200"
                title="Marked paid for this pay period"
              >
                <i class="ph ph-check-circle"></i> Paid
              </span>
              <span
                v-if="isPassed(item)"
                class="inline-flex items-center gap-1 rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-semibold text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200"
                title="This date is before today"
              >
                <i class="ph ph-clock-counter-clockwise"></i> Passed
              </span>
              <span v-if="item.paycheck_date" class="text-xs text-neutral-500">
                {{ paycheckLabel(item.paycheck_date) }}
              </span>
          </div>
          <div v-if="item.is_paid" class="mb-3 flex items-center justify-between gap-3">
            <span class="text-xs text-neutral-500">Unmark later</span>
            <ToggleSwitch
              :model-value="item.unmark_later"
              :disabled="savingUnmarkLater.has(item.vnd_id)"
              label="Unmark later"
              @update:model-value="toggleUnmarkLater(item, $event)"
            />
          </div>
          <div class="mb-3 space-y-2">
            <div>
              <label class="mb-1 block text-xs text-neutral-500">Description</label>
              <input
                v-model="item.vnd_bill"
                type="text"
                required
                class="form-control h-10 rounded-lg px-3 text-sm font-semibold"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs text-neutral-500">Date</label>
              <input
                v-model="item.vnd_frequency_value"
                type="date"
                class="form-control h-10 rounded-lg px-3 text-sm"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs text-neutral-500">Amount</label>
              <input
                v-model="item.amount"
                type="number"
                step="0.01"
                class="form-control h-10 rounded-lg px-3 text-sm"
              />
            </div>
          </div>
          <button
            type="button"
            class="w-full rounded-lg bg-danger-600 px-3 py-2 text-xs font-medium text-white hover:bg-danger-700"
            @click="openDelete(item)"
          >
            Delete
          </button>
        </div>
      </div>

      <!-- Desktop table -->
      <div v-if="expenses.length" class="hidden overflow-x-auto md:block">
        <table class="min-w-full text-left text-sm">
          <thead class="bg-neutral-50 text-neutral-600 dark:bg-dark-3 dark:text-neutral-300">
            <tr>
              <th class="px-4 py-3 font-medium">Description</th>
              <th class="px-4 py-3 font-medium">Date</th>
              <th class="px-4 py-3 font-medium">Amount</th>
              <th class="px-4 py-3 font-medium">Status</th>
              <th class="px-4 py-3 font-medium">Unmark Later</th>
              <th class="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in expenses"
              :key="item.vnd_id"
              class="border-t border-neutral-100 dark:border-neutral-700"
              :class="{ 'bg-success-50/60 dark:bg-success-900/20': item.is_paid }"
            >
              <td class="px-4 py-3 align-middle">
                <input
                  v-model="item.vnd_bill"
                  type="text"
                  required
                  class="form-control h-10 min-w-[12rem] rounded-lg px-3 font-medium"
                />
              </td>
              <td class="px-4 py-3 align-middle">
                <input
                  v-model="item.vnd_frequency_value"
                  type="date"
                  class="form-control h-10 max-w-[11rem] rounded-lg px-3"
                />
              </td>
              <td class="px-4 py-3 align-middle">
                <input
                  v-model="item.amount"
                  type="number"
                  step="0.01"
                  class="form-control h-10 max-w-[8rem] rounded-lg px-3"
                />
              </td>
              <td class="px-4 py-3 align-middle">
                <div class="flex flex-col items-start gap-1">
                  <span
                    v-if="item.is_paid"
                    class="inline-flex items-center gap-1 rounded-full bg-success-100 px-2 py-0.5 text-xs font-semibold text-success-700 dark:bg-success-900/40 dark:text-success-200"
                    title="Marked paid for this pay period"
                  >
                    <i class="ph ph-check-circle"></i> Paid
                  </span>
                  <span v-else class="text-xs text-neutral-400">Not paid</span>
                  <span
                    v-if="isPassed(item)"
                    class="inline-flex items-center gap-1 rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-semibold text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200"
                    title="This date is before today"
                  >
                    <i class="ph ph-clock-counter-clockwise"></i> Passed
                  </span>
                  <span v-if="item.paycheck_date" class="text-xs text-neutral-500">
                    {{ paycheckLabel(item.paycheck_date) }}
                  </span>
                </div>
              </td>
              <td class="px-4 py-3 align-middle">
                <ToggleSwitch
                  v-if="item.is_paid"
                  :model-value="item.unmark_later"
                  :disabled="savingUnmarkLater.has(item.vnd_id)"
                  label="Unmark later"
                  @update:model-value="toggleUnmarkLater(item, $event)"
                />
              </td>
              <td class="px-4 py-3 align-middle">
                <button
                  type="button"
                  class="rounded-lg bg-danger-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-danger-700"
                  @click="openDelete(item)"
                >
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div
      class="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-600 dark:bg-dark-2"
    >
      <h3 class="mb-4 text-lg font-semibold text-neutral-900 dark:text-white">
        Add Future Expense
      </h3>
      <form class="space-y-4" @submit.prevent="addExpense">
        <div class="grid gap-4 sm:grid-cols-3">
          <div class="sm:col-span-1">
            <label class="mb-1.5 block text-sm font-medium" for="vnd_bill">Desc</label>
            <input
              id="vnd_bill"
              v-model="newExpense.vnd_bill"
              type="text"
              required
              class="form-control h-11 rounded-xl px-3"
              placeholder="Description"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-sm font-medium" for="vnd_frequency_value">Date</label>
            <input
              id="vnd_frequency_value"
              v-model="newExpense.vnd_frequency_value"
              type="date"
              required
              class="form-control h-11 rounded-xl px-3"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-sm font-medium" for="amount">Amount</label>
            <input
              id="amount"
              v-model="newExpense.amount"
              type="number"
              step="0.01"
              required
              class="form-control h-11 rounded-xl px-3"
              placeholder="0.00"
            />
          </div>
        </div>
        <button
          type="submit"
          class="w-full rounded-xl bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 sm:w-auto disabled:opacity-60"
          :disabled="adding"
        >
          {{ adding ? 'Adding…' : 'Add' }}
        </button>
      </form>
    </div>

    <div
      v-if="showDeleteModal"
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      @click.self="closeDelete"
    >
      <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-dark-2">
        <h5 class="mb-2 text-lg font-semibold text-neutral-900 dark:text-white">Delete Expense</h5>
        <p class="mb-6 text-neutral-600 dark:text-neutral-300">
          Are you sure you wish to delete this future expense?
        </p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            class="rounded-xl border border-neutral-300 px-4 py-2.5 text-sm dark:border-neutral-600"
            @click="closeDelete"
          >
            Close
          </button>
          <button
            type="button"
            class="rounded-xl bg-danger-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-danger-700"
            @click="confirmDelete"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
