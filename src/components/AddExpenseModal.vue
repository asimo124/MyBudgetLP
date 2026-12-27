<script setup>
import { reactive, ref, watch } from 'vue'
import api from '@/api/client'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  /** Filled in each time the modal opens; leave out to keep the field blank. */
  defaultDescription: { type: String, default: '' },
  /** Same, as YYYY-MM-DD. */
  defaultDate: { type: String, default: '' },
})
const emit = defineEmits(['created'])

const adding = ref(false)
const addError = ref('')

const newExpense = reactive({
  vnd_bill: '',
  vnd_frequency_value: '',
  amount: '',
})

watch(open, (isOpen) => {
  if (!isOpen) return
  addError.value = ''
  if (props.defaultDescription) newExpense.vnd_bill = props.defaultDescription
  if (props.defaultDate) newExpense.vnd_frequency_value = props.defaultDate
})

function close() {
  if (adding.value) return
  open.value = false
}

async function addExpense() {
  adding.value = true
  addError.value = ''
  try {
    const { data } = await api.post('/api/expenses/create.php', {
      vnd_bill: newExpense.vnd_bill.trim(),
      vnd_frequency_value: newExpense.vnd_frequency_value,
      amount: Number(newExpense.amount) || 0,
    })
    newExpense.vnd_bill = ''
    newExpense.vnd_frequency_value = ''
    newExpense.amount = ''
    open.value = false
    emit('created', data.message || 'You have added a future expense.')
  } catch (err) {
    addError.value = err.response?.data?.message || 'Failed to add expense.'
  } finally {
    adding.value = false
  }
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 !mt-0 flex items-end justify-center bg-black/50 p-4 sm:items-center"
    @click.self="close"
    @keydown.esc="close"
  >
    <div
      class="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-dark-2"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-expense-title"
    >
      <h3
        id="add-expense-title"
        class="mb-4 text-lg font-semibold text-neutral-900 dark:text-white"
      >
        Add Future Expense
      </h3>
      <div
        v-if="addError"
        class="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
      >
        {{ addError }}
      </div>
      <form class="space-y-6" @submit.prevent="addExpense">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="sm:col-span-2">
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
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            class="rounded-xl border border-neutral-300 px-4 py-2.5 text-sm dark:border-neutral-600"
            :disabled="adding"
            @click="close"
          >
            Cancel
          </button>
          <button
            type="submit"
            class="rounded-xl bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
            :disabled="adding"
          >
            {{ adding ? 'Adding…' : 'Add' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
