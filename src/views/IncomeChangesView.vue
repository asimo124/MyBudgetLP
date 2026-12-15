<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '@/api/client'
import { todayYmd } from '@/utils/lastTime'
import {
  INCOME_CHANGES_API,
  fetchIncomeChanges,
  formatChange,
  formatPaycheckDate,
  paycheckDateOptions,
  runningIncomeChange,
} from '@/utils/incomeChanges'

const items = ref([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')

const rows = computed(() =>
  items.value.map((item) => ({
    ...item,
    slot: item.paycheck_date.endsWith('-15') ? '15th' : '1st',
    runningChange: runningIncomeChange(items.value, item.paycheck_date),
  }))
)

function errorMessage(err, fallback) {
  return err?.response?.data?.error || err?.response?.data?.message || fallback
}

async function loadItems() {
  loading.value = true
  error.value = ''
  try {
    items.value = await fetchIncomeChanges()
  } catch (err) {
    error.value = errorMessage(err, 'Failed to load income changes.')
  } finally {
    loading.value = false
  }
}

/* ---------- add / edit ---------- */

const form = ref(null) // { id, paycheck_date, income_change } while the modal is open
const formError = ref('')

const dateOptions = computed(() => {
  const options = paycheckDateOptions()
  const current = form.value?.paycheck_date
  // Keep an older record's own date selectable.
  if (current && !options.includes(current)) options.push(current)
  return options.sort()
})

function openCreate() {
  const today = todayYmd()
  form.value = {
    id: null,
    paycheck_date: paycheckDateOptions().find((key) => key > today) || '',
    income_change: '',
  }
  formError.value = ''
}

function openEdit(row) {
  form.value = {
    id: row.id,
    paycheck_date: row.paycheck_date,
    income_change: row.income_change,
  }
  formError.value = ''
}

async function saveForm() {
  if (saving.value) return
  const amount = parseFloat(form.value.income_change)
  if (!form.value.paycheck_date) {
    formError.value = 'Choose a paycheck date.'
    return
  }
  if (!amount) {
    formError.value = 'Enter an amount other than 0. Use a minus sign for a decrease.'
    return
  }

  saving.value = true
  formError.value = ''
  try {
    const payload = { paycheck_date: form.value.paycheck_date, income_change: amount }
    if (form.value.id) {
      await api.post(INCOME_CHANGES_API.update, { id: form.value.id, ...payload })
    } else {
      await api.post(INCOME_CHANGES_API.create, payload)
    }
    form.value = null
    await loadItems()
  } catch (err) {
    formError.value = errorMessage(err, 'Failed to save the income change.')
  } finally {
    saving.value = false
  }
}

/* ---------- delete ---------- */

const pendingDelete = ref(null)

async function confirmDelete() {
  saving.value = true
  try {
    await api.post(INCOME_CHANGES_API.delete, { id: pendingDelete.value.id })
    await loadItems()
  } catch (err) {
    error.value = errorMessage(err, 'Failed to delete the income change.')
  } finally {
    pendingDelete.value = null
    saving.value = false
  }
}

onMounted(loadItems)
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h2 class="text-xl font-semibold text-neutral-900 sm:text-2xl dark:text-white">
          Income Changes
        </h2>
        <p class="mt-1 max-w-2xl text-sm text-neutral-500 dark:text-neutral-400">
          Raises or cuts to a paycheck. Each one applies from its date forward, and the 1st and 15th
          add up separately.
          <RouterLink
            to="/budget-progress"
            class="text-primary-600 hover:underline dark:text-primary-400"
            >Budget Progress</RouterLink
          >
          adds them to its starting balances.
        </p>
      </div>
      <button
        type="button"
        class="btn shrink-0 bg-primary-500 text-white hover:bg-primary-600"
        @click="openCreate"
      >
        Add Income Change
      </button>
    </div>

    <div
      v-if="error"
      class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
    >
      {{ error }}
    </div>

    <div
      class="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-600 dark:bg-dark-2"
    >
      <p v-if="loading && !rows.length" class="text-sm text-neutral-500">Loading…</p>
      <p v-else-if="!rows.length && !error" class="text-sm text-neutral-500">
        No income changes yet. Budget Progress is using its starting balances as they are.
      </p>
      <div
        v-else-if="rows.length"
        class="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-600"
      >
        <table class="min-w-full text-left text-sm">
          <thead class="bg-neutral-50 text-neutral-600 dark:bg-dark-3 dark:text-neutral-300">
            <tr>
              <th class="px-3 py-2 font-medium">Paycheck Date</th>
              <th class="px-3 py-2 font-medium">Income Change</th>
              <th class="px-3 py-2 font-medium">Running Total</th>
              <th class="px-3 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="row.id"
              class="border-t border-neutral-100 dark:border-neutral-700"
            >
              <td class="whitespace-nowrap px-3 py-2 text-neutral-900 dark:text-white">
                {{ formatPaycheckDate(row.paycheck_date) }}
              </td>
              <td
                class="whitespace-nowrap px-3 py-2 font-medium"
                :class="
                  row.income_change < 0
                    ? 'text-danger-700 dark:text-danger-300'
                    : 'text-success-700 dark:text-success-300'
                "
              >
                {{ formatChange(row.income_change) }}
              </td>
              <td class="whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300">
                {{ formatChange(row.runningChange) }} on the {{ row.slot }}
              </td>
              <td class="whitespace-nowrap px-3 py-2 text-right">
                <button
                  type="button"
                  class="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-600"
                  @click="openEdit(row)"
                >
                  Edit
                </button>
                <button
                  type="button"
                  class="ml-2 rounded-lg border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
                  @click="pendingDelete = row"
                >
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Add / edit modal -->
    <div
      v-if="form"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="form = null"
    >
      <form
        class="w-full max-w-md rounded-lg bg-white shadow-xl dark:bg-gray-800"
        novalidate
        @submit.prevent="saveForm"
      >
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">
            {{ form.id ? 'Edit Income Change' : 'Add Income Change' }}
          </h3>
        </div>
        <div class="space-y-4 px-6 py-4">
          <p
            v-if="formError"
            class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ formError }}
          </p>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ic-date">
              Paycheck date
            </label>
            <select id="ic-date" v-model="form.paycheck_date" class="form-input w-full">
              <option v-for="key in dateOptions" :key="key" :value="key">
                {{ formatPaycheckDate(key) }}
              </option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ic-change">
              Income change
            </label>
            <input
              id="ic-change"
              v-model="form.income_change"
              type="number"
              step="0.01"
              class="form-input w-full"
              placeholder="200 or -200"
            />
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              How much the paycheck goes up or down, not the new paycheck total.
            </p>
          </div>
        </div>
        <div class="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="form = null"
          >
            Cancel
          </button>
          <button
            type="submit"
            class="btn bg-primary-500 text-white hover:bg-primary-600 disabled:opacity-60"
            :disabled="saving"
          >
            Save
          </button>
        </div>
      </form>
    </div>

    <!-- Confirm delete modal -->
    <div
      v-if="pendingDelete"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="pendingDelete = null"
    >
      <div class="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Delete income change?</h3>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Delete {{ formatChange(pendingDelete.income_change) }} on
          {{ formatPaycheckDate(pendingDelete.paycheck_date) }}? This can't be undone.
        </p>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="pendingDelete = null"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-red-500 text-white hover:bg-red-600 disabled:opacity-60"
            :disabled="saving"
            @click="confirmDelete"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
