<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import api from '@/api/client'
import AddExpenseModal from '@/components/AddExpenseModal.vue'
import FloatingJobButtons from '@/components/FloatingJobButtons.vue'
import { useDateJob } from '@/composables/useDateJob'
import { formatMoney } from '@/utils/synchronyPending'
import {
  balanceAfterRefund,
  currentFunds,
  loadExpectedRefunds,
  parseRefund,
  saveExpectedRefunds,
  totalOwed,
} from '@/utils/expectedRefunds'
import {
  DISPOSABLE_STEP,
  loadDisposable,
  parseDisposable,
  saveDisposable,
  stepDisposable,
} from '@/utils/currentDisposable'
import { defaultExpenseDate } from '@/utils/expenseDate'
import { recommendedPayments } from '@/utils/recommendedPayments'
import { DAY_OPTIONS, loadDays, saveDays } from '@/utils/pendingBalanceDays'

const summary = ref(null)
const loading = ref(true)
const error = ref('')
const jobMessage = ref('')
const { tempMsg, didQueue, queueDateJob } = useDateJob({ message: jobMessage, error })
const refunds = ref(loadExpectedRefunds())
const days = ref(loadDays())
const disposable = ref(loadDisposable())
const showAddExpense = ref(false)
const expenseDate = ref('')
const expenseMessage = ref('')

watch(refunds, saveExpectedRefunds, { deep: true })
watch(days, saveDays)
watch(disposable, saveDisposable)

const disposableInvalid = computed(() => parseDisposable(disposable.value) === null)

function changeDisposable(change) {
  disposable.value = stepDisposable(disposable.value, change)
}

const HEB_ACCOUNT = '9063'

function isHeb(account) {
  return account.account_numbers.includes(HEB_ACCOUNT)
}

function openAddExpense() {
  expenseMessage.value = ''
  expenseDate.value = defaultExpenseDate()
  showAddExpense.value = true
}

function refundKey(account) {
  return account.account_numbers[0]
}

function refundFor(account) {
  return parseRefund(refunds.value[refundKey(account)])
}

// A card balance below zero is money the card owes you.
function balanceKind(account, balance) {
  if (account.type === 'cash') return 'available'
  return balance < 0 ? 'credit' : 'owed'
}

function formatBalance(account, balance) {
  return formatMoney(account.type === 'cash' ? balance : Math.abs(balance))
}

const accounts = computed(() => summary.value?.accounts ?? [])

// The API sends the latest week; its last day is the newest transaction in the file.
const firstDay = computed(() => {
  if (!summary.value?.week_end) return ''
  const day = new Date(`${summary.value.week_end}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - (days.value - 1))
  return day.toISOString().slice(0, 10)
})

function recentTransactions(account) {
  return account.transactions.filter((t) => t.date >= firstDay.value)
}

const hasAllBalances = computed(() => accounts.value.every((a) => a.balance !== null))
const hasRefunds = computed(() => accounts.value.some((a) => refundFor(a)))
const funds = computed(() => currentFunds(accounts.value, (a) => a.balance))
const fundsAfterRefunds = computed(() =>
  currentFunds(accounts.value, (a) => balanceAfterRefund(a, refundFor(a) ?? 0))
)

const cards = computed(() => accounts.value.filter((a) => a.type === 'credit'))
const hasCardBalances = computed(() => cards.value.every((a) => a.balance !== null))
const hasCardRefunds = computed(() => cards.value.some((a) => refundFor(a)))
const owed = computed(() => totalOwed(cards.value, (a) => a.balance))
const owedAfterRefunds = computed(() =>
  totalOwed(cards.value, (a) => balanceAfterRefund(a, refundFor(a) ?? 0))
)

// Null until there is an amount to subtract from and every card has a balance.
const disposableAfterOwed = computed(() => {
  if (!disposable.value || disposableInvalid.value) return null
  if (!summary.value?.uploaded_at || !hasCardBalances.value) return null
  const cents = Math.round(parseDisposable(disposable.value) * 100)
  return (cents - Math.round(owedAfterRefunds.value * 100)) / 100
})

// Payment per card, keyed like refunds; empty when disposable covers every card.
const paymentByCard = computed(() => {
  if (!disposable.value || disposableInvalid.value || !hasCardBalances.value) return {}
  const payments = recommendedPayments(
    cards.value.map((a) => balanceAfterRefund(a, refundFor(a) ?? 0)),
    parseDisposable(disposable.value)
  )
  if (!payments) return {}
  return Object.fromEntries(cards.value.map((a, index) => [refundKey(a), payments[index]]))
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get('/api/pending-balances')
    summary.value = data.data
  } catch (err) {
    error.value = err.response?.data?.message || 'Could not load balances.'
  } finally {
    loading.value = false
  }
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

function formatUploaded(value) {
  return new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

onMounted(load)
</script>

<template>
  <!-- pb-28 leaves room so the floating job buttons never cover the last row -->
  <div class="space-y-6 pb-28">
    <div
      v-if="error"
      class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
    >
      {{ error }}
    </div>
    <div
      v-if="jobMessage"
      class="rounded-lg border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 dark:border-success-800 dark:bg-success-900/30 dark:text-success-200"
    >
      {{ jobMessage }}
    </div>
    <div
      v-if="tempMsg"
      class="rounded-lg border border-info-200 bg-info-50 px-4 py-3 text-sm text-info-700 dark:border-info-800 dark:bg-info-900/30 dark:text-info-200"
    >
      {{ tempMsg }}
    </div>

    <div class="flex flex-col items-start justify-between gap-x-6 gap-y-3 sm:flex-row">
      <div class="min-w-0">
        <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">Pending Balances</h1>
        <p v-if="summary?.uploaded_at" class="mt-1 text-sm text-gray-500 dark:text-gray-400">
          From the Rocket Money file uploaded {{ formatUploaded(summary.uploaded_at) }}. Showing
          {{ formatDate(firstDay) }} – {{ formatDate(summary.week_end) }}. Negative amounts are
          money in.
        </p>
        <div v-if="summary?.uploaded_at" class="mt-3 flex items-center gap-2">
          <label for="days-shown" class="text-sm text-gray-600 dark:text-gray-400">Show last</label>
          <div class="w-28">
            <select id="days-shown" v-model="days" class="form-input w-full">
              <option v-for="option in DAY_OPTIONS" :key="option" :value="option">{{ option }} days</option>
            </select>
          </div>
        </div>
      </div>
      <div class="shrink-0 space-y-3">
        <div v-if="summary?.uploaded_at" class="card p-4 sm:text-right">
          <div v-if="hasAllBalances" class="flex flex-wrap gap-x-6 gap-y-2 sm:justify-end">
            <div>
              <p class="text-sm text-gray-500 dark:text-gray-400">Current Funds</p>
              <p class="text-2xl font-semibold text-gray-900 dark:text-white">{{ formatMoney(funds) }}</p>
            </div>
            <div v-if="hasRefunds">
              <p class="text-sm text-gray-500 dark:text-gray-400">After adjustments</p>
              <p class="text-2xl font-semibold text-green-600 dark:text-green-400">
                {{ formatMoney(fundsAfterRefunds) }}
              </p>
            </div>
          </div>
          <template v-else>
            <p class="text-sm text-gray-500 dark:text-gray-400">Current Funds</p>
            <p class="text-sm text-red-600 dark:text-red-400">Unavailable: a balance is missing.</p>
          </template>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Chase Debit plus card credits</p>
        </div>
        <div v-if="summary?.uploaded_at" class="card p-4 sm:text-right">
          <div v-if="hasCardBalances" class="flex flex-wrap gap-x-6 gap-y-2 sm:justify-end">
            <div>
              <p class="text-sm text-gray-500 dark:text-gray-400">Total Pending Owed</p>
              <p class="text-2xl font-semibold text-gray-900 dark:text-white">{{ formatMoney(owed) }}</p>
            </div>
            <div v-if="hasCardRefunds">
              <p class="text-sm text-gray-500 dark:text-gray-400">After adjustments</p>
              <p class="text-2xl font-semibold text-green-600 dark:text-green-400">
                {{ formatMoney(owedAfterRefunds) }}
              </p>
            </div>
          </div>
          <template v-else>
            <p class="text-sm text-gray-500 dark:text-gray-400">Total Pending Owed</p>
            <p class="text-sm text-red-600 dark:text-red-400">Unavailable: a balance is missing.</p>
          </template>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">All cards, minus any credits</p>
        </div>
        <div class="card p-4 sm:text-right">
          <label for="current-disposable" class="text-sm text-gray-500 dark:text-gray-400">
            Current Disposable
          </label>
          <div class="mt-1 flex items-center gap-2 sm:justify-end">
            <button
              type="button"
              class="h-10 w-10 shrink-0 rounded-lg border border-neutral-300 bg-white text-lg leading-none text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-neutral-600 dark:bg-dark-2 dark:text-gray-200 dark:hover:bg-dark-3"
              :aria-label="`Subtract ${DISPOSABLE_STEP}`"
              :disabled="disposableInvalid"
              @click="changeDisposable(-DISPOSABLE_STEP)"
            >
              −
            </button>
            <div class="w-28">
              <input
                id="current-disposable"
                v-model.trim="disposable"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                placeholder="0.00"
                class="form-input h-10 w-full text-center"
                :aria-invalid="disposableInvalid"
                @keydown.up.prevent="changeDisposable(DISPOSABLE_STEP)"
                @keydown.down.prevent="changeDisposable(-DISPOSABLE_STEP)"
              />
            </div>
            <button
              type="button"
              class="h-10 w-10 shrink-0 rounded-lg border border-neutral-300 bg-white text-lg leading-none text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-neutral-600 dark:bg-dark-2 dark:text-gray-200 dark:hover:bg-dark-3"
              :aria-label="`Add ${DISPOSABLE_STEP}`"
              :disabled="disposableInvalid"
              @click="changeDisposable(DISPOSABLE_STEP)"
            >
              +
            </button>
          </div>
          <p v-if="disposableInvalid" class="mt-1 text-sm text-red-600 dark:text-red-400">
            Enter an amount like 25.50.
          </p>
          <div v-if="disposableAfterOwed !== null" class="mt-3">
            <p class="text-sm text-gray-500 dark:text-gray-400">After pending owed</p>
            <p
              class="text-2xl font-semibold"
              :class="
                disposableAfterOwed < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-gray-900 dark:text-white'
              "
            >
              {{ formatMoney(disposableAfterOwed) }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <p v-if="loading" class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>

    <p
      v-else-if="summary && !summary.uploaded_at"
      class="text-sm text-gray-500 dark:text-gray-400"
    >
      No Rocket Money file has been uploaded yet. Upload one on
      <RouterLink to="/disposable-tracker" class="underline">Disposable Tracker</RouterLink>.
    </p>

    <template v-else-if="summary">
      <section v-for="account in accounts" :key="account.name" class="space-y-3">
        <div class="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="text-lg font-semibold text-gray-900 dark:text-white">{{ account.name }}</h2>
              <button
                v-if="isHeb(account)"
                type="button"
                class="rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700"
                @click="openAddExpense"
              >
                Create Expense
              </button>
              <p
                v-if="paymentByCard[refundKey(account)] !== undefined"
                class="text-sm text-gray-600 dark:text-gray-400"
              >
                Recommended Payment
                <span class="text-base font-semibold text-primary-600 dark:text-primary-300">
                  {{ formatMoney(paymentByCard[refundKey(account)]) }}
                </span>
              </p>
            </div>
            <p class="text-sm text-gray-500 dark:text-gray-400">
              {{ account.account_numbers.join(' / ') }}
            </p>
          </div>
          <div class="flex flex-wrap gap-x-6 gap-y-2 sm:text-right">
            <div>
              <p class="text-sm text-gray-500 dark:text-gray-400">
                Current balance
                <template v-if="account.balance !== null">({{ balanceKind(account, account.balance) }})</template>
              </p>
              <p
                v-if="account.balance !== null"
                class="text-2xl font-semibold text-gray-900 dark:text-white"
              >
                {{ formatBalance(account, account.balance) }}
              </p>
              <p v-else class="text-sm text-red-600 dark:text-red-400">
                Unavailable: older transactions are missing. Upload your full history once.
              </p>
            </div>
            <div v-if="account.balance !== null && refundFor(account)">
              <p class="text-sm text-gray-500 dark:text-gray-400">
                After adjustments ({{ balanceKind(account, balanceAfterRefund(account, refundFor(account))) }})
              </p>
              <p class="text-2xl font-semibold text-green-600 dark:text-green-400">
                {{ formatBalance(account, balanceAfterRefund(account, refundFor(account))) }}
              </p>
            </div>
          </div>
        </div>

        <p
          v-if="isHeb(account) && expenseMessage"
          role="status"
          class="text-sm text-green-600 dark:text-green-400"
        >
          {{ expenseMessage }}
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <label
            :for="`refund-${refundKey(account)}`"
            class="text-sm text-gray-600 dark:text-gray-400"
          >
            Adjust Balance
          </label>
          <div class="relative w-40">
            <!-- Not inputmode="decimal": the iPhone decimal keypad has no minus key -->
            <input
              :id="`refund-${refundKey(account)}`"
              v-model.trim="refunds[refundKey(account)]"
              type="text"
              inputmode="text"
              autocomplete="off"
              placeholder="0.00"
              class="form-input w-full pr-9"
              :aria-invalid="refundFor(account) === null"
            />
            <button
              v-if="refunds[refundKey(account)]"
              type="button"
              class="absolute inset-y-0 right-0 px-3 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
              :aria-label="`Clear balance adjustment for ${account.name}`"
              @click="refunds[refundKey(account)] = ''"
            >
              ×
            </button>
          </div>
          <p v-if="refundFor(account) === null" class="text-sm text-red-600 dark:text-red-400">
            Enter an amount like 25.50 or -25.50.
          </p>
        </div>

        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead class="bg-gray-50 dark:bg-gray-800">
                <tr>
                  <th class="px-3 sm:w-32 py-2 text-left text-xs font-medium uppercase text-gray-500">Date</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Name</th>
                  <th class="hidden px-3 py-2 text-left text-xs font-medium uppercase text-gray-500 sm:table-cell">Category</th>
                  <th
                    v-if="account.account_numbers.length > 1"
                    class="hidden px-3 py-2 text-left text-xs font-medium uppercase text-gray-500 sm:table-cell"
                  >
                    Account
                  </th>
                  <th class="px-3 py-2 text-right text-xs font-medium uppercase text-gray-500">Amount</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                <tr v-if="!recentTransactions(account).length">
                  <td colspan="5" class="px-3 py-6 text-center text-sm italic text-gray-500">
                    No transactions in these {{ days }} days.
                  </td>
                </tr>
                <tr v-for="(t, index) in recentTransactions(account)" :key="index">
                  <td class="whitespace-nowrap px-3 py-2 text-sm text-gray-700 dark:text-gray-300">
                    {{ formatDate(t.date) }}
                    <span
                      v-if="account.account_numbers.length > 1"
                      class="block text-xs text-gray-500 dark:text-gray-400 sm:hidden"
                    >
                      {{ t.account_number }}
                    </span>
                  </td>
                  <td class="px-3 py-2 text-sm text-gray-900 [overflow-wrap:anywhere] dark:text-white" :title="t.description">
                    {{ t.name }}
                  </td>
                  <td class="hidden px-3 py-2 text-sm text-gray-500 dark:text-gray-400 sm:table-cell">
                    {{ t.category }}
                  </td>
                  <td
                    v-if="account.account_numbers.length > 1"
                    class="hidden px-3 py-2 text-sm text-gray-500 dark:text-gray-400 sm:table-cell"
                  >
                    {{ t.account_number }}
                  </td>
                  <td
                    class="whitespace-nowrap px-3 py-2 text-right text-sm font-medium"
                    :class="t.amount < 0 ? 'text-green-600 dark:text-green-400' : 'text-gray-900 dark:text-white'"
                  >
                    {{ formatMoney(t.amount) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </template>

    <FloatingJobButtons :disabled="didQueue" @run="queueDateJob" />

    <AddExpenseModal
      v-model:open="showAddExpense"
      default-description="HEB payment comes through"
      :default-date="expenseDate"
      @created="expenseMessage = $event"
    />
  </div>
</template>
