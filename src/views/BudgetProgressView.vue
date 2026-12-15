<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import api from '@/api/client'
import { scrollToElement } from '@/utils/scrollToElement'
import { simulateBudgetLoanCountdown } from '@/utils/budgetLoanCountdown'
import { formatMoney } from '@/utils/loanCountdown'
import {
  fetchIncomeChanges,
  formatChange,
  incomeChangesSignature,
  runningIncomeChange,
} from '@/utils/incomeChanges'
import LoanPayoffGantt from '@/components/LoanPayoffGantt.vue'


const defaultBalanceFirst = 6584
const defaultBalanceFifteenth = 3584

const daysCount = ref(0)
const sumItems = ref([])
const spaItems = ref([])
const dateItems = ref([])
// Full YYYY-MM-DD paycheck key for each sum item (dateItems is only M/D).
const paycheckKeys = ref([])
const cuLoans = ref([])
const cuLoansLoading = ref(false)
const cuLoansError = ref('')
const testMode = ref(false)
const nextDate = ref(0)
const prevDate = ref(0)
const spaAmount = 57.5
// Starting balance for the paycheck on screen, with its income changes added in.
const initBalance = ref(0)
const incomeChanges = ref([])
const incomeChangesError = ref('')
const incomeChangesLoaded = ref(false)
const appliedIncomeChange = ref(0)
const initBalanceFirst = ref(defaultBalanceFirst)
const initBalanceFifteenth = ref(defaultBalanceFifteenth)
const extraSum = ref(0)
const disposablePerDay = ref(11)
const remove15Days = ref(false)
const payDate = ref(new Date())
const payDateFormatted = ref('')
const determinedDisposable = ref(0)
const titleDate = ref('')
const dateValue = ref('')
const day40 = ref('')
const balance = ref(0)
const sumTotal = ref(0)
const sumSpa = ref(0)
const averages = ref([])
const showDisposableUpdated = ref(false)
const deductLabel1 = ref('Test1')
const deductValue1 = ref(0)
const deductLabel2 = ref('Test2')
const deductValue2 = ref(0)
const loading = ref(false)
const mainError = ref('')
const CUTOFF_PAYCHECK_STORAGE_KEY = 'budget_progress_cutoff_paycheck_date'
const cutoffPaycheckDate = ref('')
const fillingToCutoff = ref(false)
const resetting = ref(false)
const fillProgress = ref('')

// Runaway guard: ~8 years of paychecks.
const MAX_PAYCHECK_FILL = 200

/* ---------- saved Submit results ---------- */

// Everything the totals list, averages, loan countdown and Gantt chart are built from.
const RESULTS_STORAGE_KEY = 'budget_progress_results'
const savedResultsInfo = ref(null) // { savedAt, cutoff, incomeChanges }

function saveResults() {
  if (!sumItems.value.length) {
    clearSavedResults()
    return
  }
  const info = {
    savedAt: savedResultsInfo.value?.savedAt || new Date().toISOString(),
    cutoff: savedResultsInfo.value?.cutoff || '',
    incomeChanges:
      savedResultsInfo.value?.incomeChanges ?? incomeChangesSignature(incomeChanges.value),
  }
  try {
    localStorage.setItem(
      RESULTS_STORAGE_KEY,
      JSON.stringify({
        ...info,
        sumItems: sumItems.value,
        dateItems: dateItems.value,
        paycheckKeys: paycheckKeys.value,
        spaItems: spaItems.value,
      })
    )
    savedResultsInfo.value = info
  } catch {
    /* storage full or unavailable */
  }
}

function clearSavedResults() {
  savedResultsInfo.value = null
  try {
    localStorage.removeItem(RESULTS_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

function restoreResults() {
  try {
    const saved = JSON.parse(localStorage.getItem(RESULTS_STORAGE_KEY) || 'null')
    const lists = [saved?.sumItems, saved?.dateItems, saved?.paycheckKeys, saved?.spaItems]
    const n = saved?.sumItems?.length
    if (!n || !lists.every((list) => Array.isArray(list) && list.length === n)) {
      if (saved) clearSavedResults()
      return
    }
    sumItems.value = saved.sumItems
    dateItems.value = saved.dateItems
    paycheckKeys.value = saved.paycheckKeys
    spaItems.value = saved.spaItems
    savedResultsInfo.value = {
      savedAt: saved.savedAt || '',
      cutoff: saved.cutoff || '',
      incomeChanges: saved.incomeChanges || '',
    }
    calcFinalSums()
  } catch {
    clearSavedResults()
  }
}

async function resetResults() {
  clearSavedResults()
  sumItems.value = []
  dateItems.value = []
  paycheckKeys.value = []
  spaItems.value = []
  calcFinalSums()
  mainError.value = ''
  // Loans and income changes may have been edited in another tab.
  resetting.value = true
  try {
    await Promise.all([loadCuLoans(), loadIncomeChanges()])
    await loadPage('')
  } finally {
    resetting.value = false
  }
}

const savedResultsLabel = computed(() => {
  const info = savedResultsInfo.value
  if (!info) return ''
  const parts = []
  if (info.cutoff) parts.push(`through ${formatPaycheckLabel(info.cutoff)}`)
  if (info.savedAt) {
    const d = new Date(info.savedAt)
    if (!Number.isNaN(d.getTime())) {
      parts.push(
        `saved ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
      )
    }
  }
  return parts.length ? `Showing saved results ${parts.join(', ')}.` : 'Showing saved results.'
})

const savedResultsOutdated = computed(
  () =>
    incomeChangesLoaded.value &&
    Boolean(savedResultsInfo.value) &&
    savedResultsInfo.value.incomeChanges !== incomeChangesSignature(incomeChanges.value)
)

// Keep the saved copy in step with hand edits too (amount changes, X, spa, +).
// During Submit it's saved once at the end instead of after every paycheck.
watch(
  [sumItems, spaItems],
  () => {
    if (!fillingToCutoff.value) saveResults()
  },
  { deep: true }
)

const latestPaycheckAvg = computed(() => {
  for (let i = averages.value.length - 1; i >= 0; i--) {
    if (averages.value[i] != null && averages.value[i] !== '') {
      return parseFloat(averages.value[i])
    }
  }
  return null
})

const monthlyDisposable = computed(() => {
  if (latestPaycheckAvg.value == null || Number.isNaN(latestPaycheckAvg.value)) return null
  return Math.round(latestPaycheckAvg.value * 2 * 100) / 100
})

const monthlyDisposableAfter = computed(() => {
  if (monthlyDisposable.value == null) return null
  const v1 = parseFloat(deductValue1.value) || 0
  const v2 = parseFloat(deductValue2.value) || 0
  return Math.round((monthlyDisposable.value - v1 - v2) * 100) / 100
})

const monthlyDisposableDisplay = computed(() =>
  monthlyDisposable.value == null ? '—' : monthlyDisposable.value
)
const monthlyDisposableAfterDisplay = computed(() =>
  monthlyDisposableAfter.value == null ? '—' : monthlyDisposableAfter.value
)

const averageRows = computed(() => {
  const rows = []
  let paycheckSum = 0
  let monthlySum = 0
  let count = 0
  averages.value.forEach((avg, index) => {
    if (avg == null || avg === '') return
    const paycheckAvg = parseFloat(avg)
    if (Number.isNaN(paycheckAvg)) return
    const monthly = monthlyFromAvg(paycheckAvg)
    if (monthly === '') return
    count += 1
    paycheckSum += paycheckAvg
    monthlySum += parseFloat(monthly) || 0
    rows.push({
      index,
      paycheckAvg,
      paycheckRunningAvg: Math.round((paycheckSum / count) * 100) / 100,
      monthly,
      monthlyRunningAvg: Math.round((monthlySum / count) * 100) / 100,
      firstDate: dateItems.value[index - 1] || '',
      secondDate: dateItems.value[index] || '',
    })
  })
  return rows
})

const loanCountdown = computed(() =>
  simulateBudgetLoanCountdown(
    cuLoans.value,
    sumItems.value.map((amount, index) => {
      const key = paycheckKeys.value[index] || ''
      return {
        key,
        label: key ? formatPaycheckLabel(key) : dateItems.value[index] || '',
        amount: parseFloat(amount) || 0,
      }
    })
  )
)

async function loadCuLoans() {
  cuLoansLoading.value = true
  cuLoansError.value = ''
  try {
    const { data } = await api.get('/api/credit_utilization/list.php', {
      params: { sort: 'milestone_order', sort_dir: 'ASC', increase_credit_limit_by: 0 },
    })
    cuLoans.value = data.loans || []
  } catch (err) {
    cuLoansError.value = err.response?.data?.message || 'Failed to load loans from Credit Utilization.'
    cuLoans.value = []
  } finally {
    cuLoansLoading.value = false
  }
}

async function loadIncomeChanges() {
  incomeChangesError.value = ''
  try {
    incomeChanges.value = await fetchIncomeChanges()
    incomeChangesLoaded.value = true
    return true
  } catch (err) {
    incomeChangesError.value = 'Could not load Income Changes, so paychecks may be missing them.'
    return false
  }
}

// Credit Utilization takes the cutoff as a whole dollar amount.
function scrollToCreditUtilButton() {
  scrollToElement(document.getElementById('budget-progress-credit-util'))
}

const monthlyAveragesTotal = computed(() => {
  const total = averageRows.value.reduce((sum, row) => sum + (parseFloat(row.monthly) || 0), 0)
  return Math.round(total * 100) / 100
})

const finalAvgMonthSplitText = computed(() => {
  const rows = averageRows.value
  if (!rows.length) return ''
  const avgMonth = parseFloat(rows[rows.length - 1].monthlyRunningAvg)
  if (Number.isNaN(avgMonth)) return ''
  const minus1000 = Math.round(avgMonth - 1000)
  return `${minus1000} | 1000`
})

function saveTestMode() {
  localStorage.setItem('testMode', testMode.value ? '1' : '0')
}
function saveRemove15Days() {
  localStorage.setItem('remove15Days', remove15Days.value ? '1' : '0')
  getExpenseDays()
}
function saveDeductLabel1() {
  localStorage.setItem('deductLabel1', deductLabel1.value == null ? '' : String(deductLabel1.value))
}
function saveDeductLabel2() {
  localStorage.setItem('deductLabel2', deductLabel2.value == null ? '' : String(deductLabel2.value))
}
function saveDeductValue1() {
  const value = parseFloat(deductValue1.value)
  deductValue1.value = Number.isNaN(value) ? 0 : value
  localStorage.setItem('deductValue1', String(deductValue1.value))
}
function saveDeductValue2() {
  const value = parseFloat(deductValue2.value)
  deductValue2.value = Number.isNaN(value) ? 0 : value
  localStorage.setItem('deductValue2', String(deductValue2.value))
}

// The paycheck (1st or 15th) the next request will load. The API moves one
// paycheck from pay_date when prev/next is set (BillDateHelper::loadBillDates).
function targetPaycheckStart(action = '') {
  const d = payDate.value
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() < 15 ? 1 : 15)
  const y = start.getFullYear()
  const m = start.getMonth()
  if (action === 'next') {
    return start.getDate() === 1 ? new Date(y, m, 15) : new Date(y, m + 1, 1)
  }
  if (action === 'prev') {
    return start.getDate() === 15 ? new Date(y, m, 1) : new Date(y, m - 1, 15)
  }
  return start
}

// Pick the starting balance by the paycheck being loaded — 1st paycheck uses the
// 1st balance, 15th uses the 15th — the same rule the bills220 calendar uses.
// Income Changes in effect by that paycheck are added on top.
function initializeBalance(action = '') {
  const target = targetPaycheckStart(action)
  const starting =
    target.getDate() === 1
      ? parseFloat(initBalanceFirst.value) || defaultBalanceFirst
      : parseFloat(initBalanceFifteenth.value) || defaultBalanceFifteenth
  appliedIncomeChange.value = runningIncomeChange(incomeChanges.value, toPaycheckKey(target))
  initBalance.value = Math.round((starting + appliedIncomeChange.value) * 100) / 100
}

function updatePayDateFormatted() {
  const date2 = parseInt(payDate.value.getDate(), 10)
  const formatted = new Date(payDate.value.getFullYear(), payDate.value.getMonth(), date2)
  if (date2 < 15) {
    formatted.setDate(1)
  } else {
    formatted.setDate(15)
  }
  payDateFormatted.value = formatted.toISOString().split('T')[0]
}

function saveInitBalanceFirst() {
  const value = parseFloat(initBalanceFirst.value)
  if (Number.isNaN(value)) return
  initBalanceFirst.value = value
  localStorage.setItem('initBalanceFirst', String(value))
  initializeBalance()
  if (targetPaycheckStart().getDate() === 1) {
    getExpenseDays()
  }
}

function saveInitBalanceFifteenth() {
  const value = parseFloat(initBalanceFifteenth.value)
  if (Number.isNaN(value)) return
  initBalanceFifteenth.value = value
  localStorage.setItem('initBalanceFifteenth', String(value))
  initializeBalance()
  if (targetPaycheckStart().getDate() === 15) {
    getExpenseDays()
  }
}

async function loadPage(action) {
  nextDate.value = 0
  prevDate.value = 0
  if (action === 'next') {
    nextDate.value = 1
  } else if (action === 'prev') {
    prevDate.value = 1
  }

  titleDate.value = payDate.value.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
  dateValue.value = `${payDate.value.getMonth() + 1}/${payDate.value.getDate()}`
  initializeBalance(action)
  await getExpenseDays()
}

// Paychecks land on the 1st and the 15th, so any date maps to one of them.
function toPaycheckKey(date) {
  const day = date.getDate() < 15 ? 1 : 15
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${String(day).padStart(2, '0')}`
}

function nextPaycheckKey(key) {
  const [year, month, day] = key.split('-').map(Number)
  if (day < 15) return toPaycheckKey(new Date(year, month - 1, 15))
  return toPaycheckKey(new Date(year, month, 1))
}

function formatPaycheckLabel(key) {
  const [year, month, day] = String(key).split('-').map(Number)
  if (!year || !month || !day) return ''
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

// How far ahead the Cutoff Paycheck Date dropdown reaches (1 year 6 months).
const CUTOFF_MONTHS_AHEAD = 18

function cutoffEndFromPaycheckKey(key) {
  const [year, month, day] = String(key).split('-').map(Number)
  if (!year || !month || !day) return ''
  return toPaycheckKey(new Date(year, month - 1 + CUTOFF_MONTHS_AHEAD, day))
}

const cutoffPaycheckOptions = computed(() => {
  const currentKey = toPaycheckKey(new Date())
  const startKey = nextPaycheckKey(currentKey)
  const endKey = cutoffEndFromPaycheckKey(currentKey)
  const options = []
  let key = startKey
  while (key && key <= endKey && options.length < CUTOFF_MONTHS_AHEAD * 2) {
    options.push({
      value: key,
      label: formatPaycheckLabel(key),
    })
    key = nextPaycheckKey(key)
  }
  return options
})

function cutoffKeyFromInput() {
  const selected = String(cutoffPaycheckDate.value || '')
  return cutoffPaycheckOptions.value.some((option) => option.value === selected) ? selected : ''
}

function restoreCutoffPaycheckDate() {
  try {
    const saved = localStorage.getItem(CUTOFF_PAYCHECK_STORAGE_KEY)
    if (!saved) return
    if (cutoffPaycheckOptions.value.some((option) => option.value === saved)) {
      cutoffPaycheckDate.value = saved
    } else {
      localStorage.removeItem(CUTOFF_PAYCHECK_STORAGE_KEY)
    }
  } catch {
    /* ignore */
  }
}

watch(cutoffPaycheckDate, (value) => {
  try {
    if (value) {
      localStorage.setItem(CUTOFF_PAYCHECK_STORAGE_KEY, value)
    } else {
      localStorage.removeItem(CUTOFF_PAYCHECK_STORAGE_KEY)
    }
  } catch {
    /* ignore */
  }
})

function countPaychecksTo(fromKey, targetKey) {
  let key = fromKey
  let count = 0
  while (key < targetKey && count < MAX_PAYCHECK_FILL) {
    key = nextPaycheckKey(key)
    count += 1
  }
  return count
}

async function fillToCutoff() {
  const targetKey = cutoffKeyFromInput()
  if (!targetKey) {
    mainError.value = 'Pick a cutoff paycheck date first.'
    return
  }

  if (targetKey <= toPaycheckKey(new Date())) {
    mainError.value = 'Pick a cutoff paycheck date after the current paycheck.'
    return
  }

  mainError.value = ''
  fillingToCutoff.value = true
  // Pick up the latest changes before replacing the results with new ones.
  if (!(await loadIncomeChanges())) {
    fillingToCutoff.value = false
    return
  }
  clearSavedResults()
  sumItems.value = []
  dateItems.value = []
  paycheckKeys.value = []
  spaItems.value = []
  calcFinalSums()

  try {
    // Always rewind to the paycheck containing today, so the first one added
    // below is the very next coming paycheck.
    fillProgress.value = 'Starting at the current paycheck…'
    payDate.value = new Date()
    await loadPage('')
    if (mainError.value) return

    let previousKey = toPaycheckKey(payDate.value)
    if (targetKey <= previousKey) {
      mainError.value = 'Pick a cutoff paycheck date after the current paycheck.'
      return
    }
    const expected = countPaychecksTo(previousKey, targetKey)

    for (let i = 0; i < MAX_PAYCHECK_FILL; i++) {
      fillProgress.value = `Loading paycheck ${i + 1} of ${expected}…`
      await loadPage('next')
      if (mainError.value) return

      const key = toPaycheckKey(payDate.value)
      if (key === previousKey) {
        mainError.value = 'Stopped early — the paycheck date stopped advancing.'
        return
      }
      previousKey = key

      addSumItem()
      if (key >= targetKey) return
    }
    mainError.value = `Stopped after ${MAX_PAYCHECK_FILL} paychecks without reaching the cutoff.`
  } finally {
    fillingToCutoff.value = false
    fillProgress.value = ''
    savedResultsInfo.value = {
      savedAt: new Date().toISOString(),
      cutoff: targetKey,
      incomeChanges: incomeChangesSignature(incomeChanges.value),
    }
    saveResults()
  }
}

function checkBalance() {
  loadPage('')
}

function addSumItem() {
  const amount = parseFloat(day40.value) || 0
  sumItems.value.push(amount)
  dateItems.value.push(dateValue.value)
  paycheckKeys.value.push(toPaycheckKey(payDate.value))
  spaItems.value.push(0)
  calcFinalSums()
}

function removeSumItem(index) {
  sumItems.value.splice(index, 1)
  dateItems.value.splice(index, 1)
  paycheckKeys.value.splice(index, 1)
  spaItems.value.splice(index, 1)
  calcFinalSums()
}

function updateDisposablePerDay() {
  localStorage.setItem('disposable_per_day', String(disposablePerDay.value))
  getExpenseDays()
}

function saveSpa(index) {
  spaItems.value[index] = spaAmount
  sumItems.value[index] -= spaAmount
  calcFinalSums()
}

function removeSpaItem(index) {
  sumItems.value[index] += spaAmount
  spaItems.value[index] = 0
  calcFinalSums()
}

function calcFinalSums() {
  let sumAmount = 0
  sumItems.value.forEach((item) => {
    sumAmount += parseFloat(item) || 0
  })
  sumAmount += parseFloat(extraSum.value) || 0
  sumTotal.value = sumAmount

  let spaTotal = 0
  spaItems.value.forEach((item) => {
    spaTotal += parseFloat(item) || 0
  })
  sumSpa.value = spaTotal
  calcAverages()
}

function monthlyFromAvg(avg) {
  const value = parseFloat(avg)
  if (Number.isNaN(value)) return ''
  return Math.round(value * 2 * 100) / 100
}

function calcAverages() {
  averages.value = []
  for (let i = 0; i < sumItems.value.length; i += 2) {
    if (i + 1 < sumItems.value.length) {
      const firstVal = parseFloat(sumItems.value[i]) || 0
      const secondVal = parseFloat(sumItems.value[i + 1]) || 0
      if (firstVal !== 0 && secondVal !== 0) {
        const avg = Math.round(((firstVal + secondVal) / 2) * 100) / 100
        averages.value.push(null)
        averages.value.push(avg)
      } else {
        averages.value.push(null)
        averages.value.push(null)
      }
    } else {
      averages.value.push(null)
    }
  }
}

function calcDisposable() {
  const perDay = parseFloat(disposablePerDay.value) || 0
  return balance.value - perDay * daysCount.value
}

async function addDeterminedDisposable() {
  try {
    const { data } = await api.get('/api/updatePaycheckDisposable.php', {
      params: {
        paycheck_date: payDateFormatted.value,
        amount: determinedDisposable.value,
      },
    })
    if (data?.success) {
      showDisposableUpdated.value = true
      setTimeout(() => {
        showDisposableUpdated.value = false
      }, 8000)
    }
  } catch (err) {
    mainError.value = err.response?.data?.error || 'Failed to update paycheck disposable.'
  }
}

async function getExpenseDays() {
  loading.value = true
  mainError.value = ''
  const curBalance = parseFloat(initBalance.value) || 0
  const payDateStr = payDate.value.toLocaleDateString()

  try {
    const { data } = await api.get('/api/loadBillDates2.php', {
      params: {
        user_id: 1,
        pay_date: payDateStr,
        current_balance: curBalance,
        test_mode: testMode.value ? 1 : 0,
        includeWeekends: 1,
        next_date: nextDate.value,
        prev_date: prevDate.value,
      },
    })

    if (data?.results?.length > 0) {
      if (!data.pay_date) {
        payDate.value = new Date()
      } else {
        payDate.value = new Date(data.pay_date)
        nextDate.value = 0
        prevDate.value = 0
      }

      updatePayDateFormatted()
      titleDate.value = payDate.value.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
      dateValue.value = `${payDate.value.getMonth() + 1}/${payDate.value.getDate()}`

      const runningTotalBalance = data.curBalance
        ? data.curBalance
        : parseFloat(initBalance.value) || 0

      daysCount.value = 0
      balance.value = runningTotalBalance

      data.results.forEach((week) => {
        week.days.forEach((day) => {
          day.desc.forEach((expense) => {
            balance.value -= expense.amount
          })
          if (day.showAsDay == 1) {
            daysCount.value += 1
          }
        })
      })

      if (remove15Days.value) {
        daysCount.value = 15
      }

      determinedDisposable.value = data.paycheck_disposable_amount
        ? parseFloat(data.paycheck_disposable_amount)
        : 0

      day40.value = calcDisposable()
    } else {
      balance.value = 0
    }
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to load bill dates.'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  const savedFirst = localStorage.getItem('initBalanceFirst')
  if (savedFirst !== null && savedFirst !== '') {
    initBalanceFirst.value = parseFloat(savedFirst)
  }
  const savedFifteenth = localStorage.getItem('initBalanceFifteenth')
  if (savedFifteenth !== null && savedFifteenth !== '') {
    initBalanceFifteenth.value = parseFloat(savedFifteenth)
  }

  const savedDeductLabel1 = localStorage.getItem('deductLabel1')
  if (savedDeductLabel1 !== null) deductLabel1.value = savedDeductLabel1
  const savedDeductLabel2 = localStorage.getItem('deductLabel2')
  if (savedDeductLabel2 !== null) deductLabel2.value = savedDeductLabel2

  const savedDeductValue1 = localStorage.getItem('deductValue1')
  if (savedDeductValue1 !== null && savedDeductValue1 !== '') {
    deductValue1.value = parseFloat(savedDeductValue1) || 0
  }
  const savedDeductValue2 = localStorage.getItem('deductValue2')
  if (savedDeductValue2 !== null && savedDeductValue2 !== '') {
    deductValue2.value = parseFloat(savedDeductValue2) || 0
  }

  const savedTestMode = localStorage.getItem('testMode')
  if (savedTestMode !== null) {
    testMode.value = savedTestMode === '1' || savedTestMode === 'true'
  }
  const savedRemove15Days = localStorage.getItem('remove15Days')
  if (savedRemove15Days !== null) {
    remove15Days.value = savedRemove15Days === '1' || savedRemove15Days === 'true'
  }
  if (localStorage.getItem('disposable_per_day')) {
    disposablePerDay.value = localStorage.getItem('disposable_per_day')
  }

  restoreCutoffPaycheckDate()
  restoreResults()

  loadCuLoans()
  await loadIncomeChanges()
  loadPage('')
})
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <h2 class="text-xl font-semibold text-neutral-900 sm:text-2xl dark:text-white">
        Budget Progress
      </h2>
      <p v-if="loading" class="text-sm text-neutral-500">Loading…</p>
    </div>

    <div
      v-if="showDisposableUpdated"
      class="rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 dark:border-success-800 dark:bg-success-900/30 dark:text-success-200"
    >
      Paycheck disposable updated successfully!
    </div>
    <div
      v-if="mainError"
      class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
    >
      {{ mainError }}
    </div>
    <div
      v-if="incomeChangesError"
      class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
    >
      {{ incomeChangesError }}
    </div>

    <div
      class="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-600 dark:bg-dark-2"
    >
      <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          v-model="initBalanceFirst"
          type="number"
          class="form-control h-11 rounded-xl px-3"
          placeholder="Initial Balance 1st"
          @change="saveInitBalanceFirst"
        />
        <input
          v-model="initBalanceFifteenth"
          type="number"
          class="form-control h-11 rounded-xl px-3"
          placeholder="Initial Balance 15th"
          @change="saveInitBalanceFifteenth"
        />
      </div>

      <div class="mb-4 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          class="rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-600"
          @click="checkBalance"
        >
          +
        </button>
        <button
          type="button"
          class="rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-600"
          @click="loadPage('prev')"
        >
          &lt;
        </button>
        <h4 class="min-w-[9rem] text-center text-base font-semibold text-neutral-900 dark:text-white">
          {{ titleDate }}
        </h4>
        <button
          type="button"
          class="rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-600"
          @click="loadPage('next')"
        >
          &gt;
        </button>
        <button
          type="button"
          class="rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-600"
          @click="addSumItem"
        >
          +
        </button>
        <input
          v-model="day40"
          type="number"
          readonly
          class="form-control h-10 w-24 rounded-lg px-2 text-sm"
        />
      </div>

      <p
        v-if="appliedIncomeChange"
        class="-mt-2 mb-4 text-center text-xs text-neutral-500 dark:text-neutral-400"
      >
        Paycheck counted as ${{ formatMoney(initBalance) }}, including
        {{ formatChange(appliedIncomeChange) }} from
        <RouterLink
          to="/income-changes"
          class="text-primary-600 hover:underline dark:text-primary-400"
          >Income Changes</RouterLink
        >.
      </p>

      <div class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-center">
        <div>
          <label class="mb-1 block text-sm text-neutral-600 dark:text-neutral-300">
            Cutoff Paycheck Date
          </label>
          <select
            v-model="cutoffPaycheckDate"
            class="form-control h-11 w-full rounded-xl px-3 sm:w-56"
            :disabled="fillingToCutoff"
          >
            <option value="">Select a paycheck</option>
            <option
              v-for="option in cutoffPaycheckOptions"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
        </div>
        <button
          type="button"
          class="h-11 rounded-xl bg-primary-600 px-4 text-sm font-medium text-white hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="fillingToCutoff || resetting || !cutoffPaycheckDate"
          title="Add every paycheck from here through the cutoff date"
          @click="fillToCutoff"
        >
          Submit
        </button>
        <button
          type="button"
          class="h-11 rounded-xl border border-neutral-300 px-4 text-sm font-medium text-neutral-800 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-dark-3"
          :disabled="fillingToCutoff"
          title="Jump to the totals"
          @click="scrollToCreditUtilButton"
        >
          Jump
        </button>
        <button
          v-if="sumItems.length"
          type="button"
          class="h-11 rounded-xl border border-red-300 px-4 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
          :disabled="fillingToCutoff"
          title="Clear these results so you can run it again with a different date"
          @click="resetResults"
        >
          Reset
        </button>
        <p v-if="fillProgress" class="text-sm text-neutral-500 sm:self-center">
          {{ fillProgress }}
        </p>
      </div>
      <p
        v-if="savedResultsLabel && !fillingToCutoff"
        class="-mt-2 mb-4 text-center text-xs text-neutral-500 dark:text-neutral-400"
      >
        {{ savedResultsLabel }}
        <strong v-if="savedResultsOutdated" class="block text-amber-700 dark:text-amber-300">
          Income Changes have been edited since. Press Submit to recalculate.
        </strong>
      </p>

      <div class="mb-4 space-y-3">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            v-model="deductLabel1"
            type="text"
            class="form-control h-11 rounded-xl px-3"
            placeholder="Label 1"
            @blur="saveDeductLabel1"
          />
          <input
            v-model="deductValue1"
            type="number"
            class="form-control h-11 rounded-xl px-3"
            placeholder="0"
            @blur="saveDeductValue1"
          />
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            v-model="deductLabel2"
            type="text"
            class="form-control h-11 rounded-xl px-3"
            placeholder="Label 2"
            @blur="saveDeductLabel2"
          />
          <input
            v-model="deductValue2"
            type="number"
            class="form-control h-11 rounded-xl px-3"
            placeholder="0"
            @blur="saveDeductValue2"
          />
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="rounded-xl bg-neutral-50 p-3 dark:bg-dark-3">
            <div class="text-xs text-neutral-500">Monthly Disposable</div>
            <div class="text-lg font-semibold">{{ monthlyDisposableDisplay }}</div>
          </div>
          <div class="rounded-xl bg-neutral-50 p-3 dark:bg-dark-3">
            <div class="text-xs text-neutral-500">
              After {{ deductLabel1 }} + {{ deductLabel2 }}
            </div>
            <div class="text-lg font-semibold">{{ monthlyDisposableAfterDisplay }}</div>
          </div>
        </div>
      </div>

      <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          v-model="determinedDisposable"
          type="number"
          class="form-control h-11 w-full rounded-xl px-3 sm:w-40"
          placeholder="Determined Disposable"
        />
        <button
          type="button"
          class="rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700"
          @click="addDeterminedDisposable"
        >
          Update Paycheck Disposable
        </button>
      </div>

      <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          v-model="extraSum"
          type="number"
          class="form-control h-11 rounded-xl px-3"
          placeholder="Extra Sum"
          @change="calcFinalSums"
        />
        <div class="flex flex-wrap items-center gap-3 text-sm">
          <label class="inline-flex items-center gap-2">
            <input v-model="testMode" type="checkbox" class="rounded" @change="saveTestMode" />
            Test Mode
          </label>
          <label class="inline-flex items-center gap-2">
            <input
              v-model="disposablePerDay"
              type="number"
              class="form-control h-9 w-16 rounded-lg px-2"
              @blur="updateDisposablePerDay"
            />
            Disposable
          </label>
          <label class="inline-flex items-center gap-2">
            <input
              v-model="remove15Days"
              type="checkbox"
              class="rounded"
              @change="saveRemove15Days"
            />
            15 Days
          </label>
        </div>
      </div>

      <div>
        <!-- md (768px): covers iPhone landscape (~932px on 15 Pro Max); lg was 1024 and stayed stacked -->
        <div
          class="mb-3 hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 md:grid"
        >
          <h5 class="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Totals
          </h5>
          <h5 class="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Avg / Month
          </h5>
        </div>
        <h5 class="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500 md:hidden">
          Totals
        </h5>

        <div class="space-y-2">
          <div
            v-for="(item, index) in sumItems"
            :key="`sum-${index}`"
            class="grid grid-cols-1 items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-4"
          >
            <div class="flex min-w-0 items-center gap-2">
              <input
                v-model="sumItems[index]"
                type="number"
                class="form-control h-10 w-20 shrink-0 rounded-lg px-2 sm:w-24"
                @change="calcFinalSums"
              />
              <button
                type="button"
                class="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-lg border border-neutral-300 text-xs dark:border-neutral-600"
                @click="removeSumItem(index)"
              >
                X
              </button>
              <span class="truncate text-sm text-neutral-600 dark:text-neutral-300">{{
                dateItems[index]
              }}</span>
            </div>

            <div
              v-if="averages[index]"
              class="grid grid-cols-2 gap-2"
            >
              <input
                type="number"
                :value="averages[index]"
                class="form-control h-10 rounded-lg px-2"
                readonly
                title="Average disposable per paycheck"
              />
              <input
                type="number"
                :value="monthlyFromAvg(averages[index])"
                class="form-control h-10 rounded-lg px-2"
                readonly
                title="Average disposable per month"
              />
            </div>
            <div v-else class="hidden h-10 md:block" aria-hidden="true"></div>
          </div>
        </div>
      </div>

      <div
        id="budget-progress-credit-util"
        class="mt-4 flex scroll-mt-24 flex-wrap items-center gap-3"
      >
        <input
          type="number"
          :value="sumTotal"
          class="form-control h-11 w-full max-w-xs rounded-xl px-3"
          placeholder="Total"
          readonly
        />
      </div>

      <div v-if="averageRows.length" class="mt-6">
        <h5 class="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Avg / Month
        </h5>
        <div class="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-600">
          <table class="min-w-full text-left text-sm">
            <thead class="bg-neutral-50 text-neutral-600 dark:bg-dark-3 dark:text-neutral-300">
              <tr>
                <th class="px-3 py-2 font-medium">Paychecks</th>
                <th class="px-3 py-2 font-medium">Paycheck</th>
                <th class="px-3 py-2 font-medium">Avg Paycheck</th>
                <th class="px-3 py-2 font-medium">Month</th>
                <th class="px-3 py-2 font-medium">Avg Month</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in averageRows"
                :key="`avg-row-${row.index}`"
                class="border-t border-neutral-100 dark:border-neutral-700"
              >
                <td class="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                  {{ row.firstDate }} – {{ row.secondDate }}
                </td>
                <td class="px-3 py-2">{{ row.paycheckAvg }}</td>
                <td class="px-3 py-2">{{ row.paycheckRunningAvg }}</td>
                <td class="px-3 py-2">{{ row.monthly }}</td>
                <td class="px-3 py-2">{{ row.monthlyRunningAvg }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="border-t border-neutral-200 bg-neutral-50 dark:border-neutral-600 dark:bg-dark-3">
                <td class="px-3 py-2 font-semibold text-neutral-900 dark:text-white">
                  Total
                </td>
                <td class="px-3 py-2"></td>
                <td class="px-3 py-2"></td>
                <td class="px-3 py-2 font-semibold text-neutral-900 dark:text-white">
                  {{ monthlyAveragesTotal }}
                </td>
                <td class="px-3 py-2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <pre
          v-if="finalAvgMonthSplitText"
          class="mt-4 overflow-x-auto rounded bg-gray-50 p-3 text-xs dark:bg-gray-900"
        >{{ finalAvgMonthSplitText }}</pre>
      </div>
    </div>

    <div
      id="budget-progress-loan-countdown"
      class="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-600 dark:bg-dark-2"
    >
      <div>
        <h3 class="text-lg font-semibold text-neutral-900 dark:text-white">Loan Payoff Countdown</h3>
        <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Puts every paycheck's disposable above toward the Credit Utilization loans, in milestone
          order. Each month a loan's balance also drops by its amount to principal. When a loan is paid
          off, half its minimum payment is added to each later paycheck.
        </p>
      </div>

      <p v-if="cuLoansLoading" class="text-sm text-neutral-500">Loading loans…</p>
      <div
        v-else-if="cuLoansError"
        class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
      >
        {{ cuLoansError }}
      </div>
      <p v-else-if="!loanCountdown.results.length" class="text-sm text-neutral-500">
        No Credit Utilization loans with debt owed greater than 0.
      </p>
      <p v-else-if="!sumItems.length" class="text-sm text-neutral-500">
        Add paychecks above (or pick a cutoff date and press Submit) to run the countdown.
      </p>

      <template v-else>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="rounded-xl bg-neutral-50 p-3 dark:bg-dark-3">
            <div class="text-xs text-neutral-500">Starting debt</div>
            <div class="text-lg font-semibold">${{ formatMoney(loanCountdown.totalStart) }}</div>
          </div>
          <div class="rounded-xl bg-neutral-50 p-3 dark:bg-dark-3">
            <div class="text-xs text-neutral-500">Left after last paycheck</div>
            <div class="text-lg font-semibold">${{ formatMoney(loanCountdown.remainingDebt) }}</div>
          </div>
          <div class="rounded-xl bg-neutral-50 p-3 dark:bg-dark-3">
            <div class="text-xs text-neutral-500">Loans paid off</div>
            <div class="text-lg font-semibold">
              {{ loanCountdown.paidOffCount }} / {{ loanCountdown.results.length }}
            </div>
          </div>
          <div class="rounded-xl bg-neutral-50 p-3 dark:bg-dark-3">
            <div class="text-xs text-neutral-500">Freed min pmts / paycheck</div>
            <div class="text-lg font-semibold">${{ formatMoney(loanCountdown.freedPerPaycheck) }}</div>
          </div>
        </div>

        <div v-for="row in loanCountdown.results" :key="'bp-loan-' + row.id" class="space-y-2">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h4 class="text-base font-semibold text-neutral-900 dark:text-white">{{ row.name }}</h4>
            <span class="text-sm text-neutral-500 dark:text-neutral-400">
              Start ${{ formatMoney(row.startingBalance) }} · Min pmt ${{ formatMoney(row.minPayment) }}
              ·
              <strong v-if="row.paidOffLabel" class="text-success-700 dark:text-success-300">
                Paid off {{ row.paidOffLabel }}
              </strong>
              <strong v-else>${{ formatMoney(row.endingBalance) }} left</strong>
            </span>
          </div>
          <div
            v-if="row.schedule.length"
            class="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-600"
          >
            <table class="min-w-full text-left text-sm">
              <thead class="bg-neutral-50 text-neutral-600 dark:bg-dark-3 dark:text-neutral-300">
                <tr>
                  <th class="px-3 py-2 font-medium">Date</th>
                  <th class="px-3 py-2 font-medium">Paycheck</th>
                  <th class="px-3 py-2 font-medium">Freed Min Pmts</th>
                  <th class="px-3 py-2 font-medium">Applied</th>
                  <th class="px-3 py-2 font-medium">Running Total</th>
                  <th class="px-3 py-2 font-medium">Toward Original</th>
                  <th class="px-3 py-2 font-medium">All Debt</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(item, idx) in row.schedule"
                  :key="row.id + '-' + idx"
                  class="border-t border-neutral-100 dark:border-neutral-700"
                >
                  <td class="px-3 py-2 text-neutral-600 dark:text-neutral-300">{{ item.dateLabel }}</td>
                  <td class="px-3 py-2">${{ formatMoney(item.paycheckAmount) }}</td>
                  <td class="px-3 py-2">${{ formatMoney(item.freedMinPayments) }}</td>
                  <td class="px-3 py-2">${{ formatMoney(item.applied) }}</td>
                  <td class="px-3 py-2 font-medium">${{ formatMoney(item.runningTotal) }}</td>
                  <td class="px-3 py-2">
                    {{ item.towardOriginalPercent == null ? '' : `${item.towardOriginalPercent}%` }}
                  </td>
                  <td class="px-3 py-2">{{ item.allDebtPercent }}%</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="text-sm text-neutral-500">
            {{ row.paidOffLabel ? 'Paid off by its monthly minimum payment.' : 'No paychecks reached this loan yet.' }}
          </p>
        </div>
      </template>
    </div>

    <LoanPayoffGantt
      v-if="loanCountdown.bars.length"
      :bars="loanCountdown.bars"
      caption="Same countdown as above, using the paychecks loaded on this page. Loans not paid off end at the last loaded paycheck."
    />
  </div>
</template>
