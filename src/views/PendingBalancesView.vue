<script setup>
import { onMounted, ref, watch } from 'vue'
import api from '@/api/client'
import { formatMoney } from '@/utils/synchronyPending'
import {
  balanceAfterRefund,
  loadExpectedRefunds,
  parseRefund,
  saveExpectedRefunds,
} from '@/utils/expectedRefunds'

const summary = ref(null)
const loading = ref(true)
const error = ref('')
const refunds = ref(loadExpectedRefunds())

watch(refunds, saveExpectedRefunds, { deep: true })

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
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">Pending Balances</h1>
      <p v-if="summary?.uploaded_at" class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        From the Rocket Money file uploaded {{ formatUploaded(summary.uploaded_at) }}. Showing
        {{ formatDate(summary.week_start) }} – {{ formatDate(summary.week_end) }}. Negative amounts
        are money in.
      </p>
    </div>

    <div
      v-if="error"
      class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
    >
      {{ error }}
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
      <section v-for="account in summary.accounts" :key="account.name" class="space-y-3">
        <div class="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 class="text-lg font-semibold text-gray-900 dark:text-white">{{ account.name }}</h2>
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
                Unavailable: the last upload is missing this account's early history.
              </p>
            </div>
            <div v-if="account.balance !== null && refundFor(account)">
              <p class="text-sm text-gray-500 dark:text-gray-400">
                After refunds ({{ balanceKind(account, balanceAfterRefund(account, refundFor(account))) }})
              </p>
              <p class="text-2xl font-semibold text-green-600 dark:text-green-400">
                {{ formatBalance(account, balanceAfterRefund(account, refundFor(account))) }}
              </p>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <label
            :for="`refund-${refundKey(account)}`"
            class="text-sm text-gray-600 dark:text-gray-400"
          >
            Expected refund
          </label>
          <div class="relative w-40">
            <input
              :id="`refund-${refundKey(account)}`"
              v-model.trim="refunds[refundKey(account)]"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0.00"
              class="form-input w-full pr-9"
              :aria-invalid="refundFor(account) === null"
            />
            <button
              v-if="refunds[refundKey(account)]"
              type="button"
              class="absolute inset-y-0 right-0 px-3 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
              :aria-label="`Clear expected refund for ${account.name}`"
              @click="refunds[refundKey(account)] = ''"
            >
              ×
            </button>
          </div>
          <p v-if="refundFor(account) === null" class="text-sm text-red-600 dark:text-red-400">
            Enter an amount like 25.50.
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
                <tr v-if="!account.transactions.length">
                  <td colspan="5" class="px-3 py-6 text-center text-sm italic text-gray-500">
                    No transactions this week.
                  </td>
                </tr>
                <tr v-for="(t, index) in account.transactions" :key="index">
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
  </div>
</template>
