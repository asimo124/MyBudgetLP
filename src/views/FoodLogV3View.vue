<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '@/api/client'
import GmailModal from '@/components/gmail/GmailModal.vue'
import { toDateTimeLocal } from '@/utils/gmailBackup'

const API = '/api/food-log-v3'

const TABS = [
  { id: 'logs', label: 'Meal Log' },
  { id: 'meals', label: 'Meals' },
  { id: 'types', label: 'Meal Types' },
]

const activeTab = ref('logs')
const logs = ref([])
const meals = ref([])
const types = ref([])
const currentPoints = ref(null)
const loading = ref(true)
const error = ref('')

/** Worst meals first; the API's title order breaks ties. */
const mealsByPoints = computed(() => [...meals.value].sort((a, b) => b.points - a.points))

const mealsByType = computed(() =>
  types.value
    .map((type) => ({ ...type, meals: meals.value.filter((m) => m.meal_type_id === type.id) }))
    .filter((type) => type.meals.length)
)

function errorMessage(err, fallback) {
  return err?.response?.data?.message || fallback
}

function formatPoints(points) {
  return points > 0 ? `+${points}` : String(points)
}

/** Red for points that count against you, green for points that counteract them. */
function pointsClass(points) {
  if (points > 0) return 'text-danger-700 dark:text-danger-300'
  if (points < 0) return 'text-success-700 dark:text-success-300'
  return 'text-neutral-600 dark:text-neutral-300'
}

/** log_datetime has no time zone, so the browser reads it as local time. */
function formatLogged(value) {
  return new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

async function loadAll() {
  try {
    const [logRes, mealRes, typeRes] = await Promise.all([
      api.get(`${API}/meal-logs`),
      api.get(`${API}/meals`),
      api.get(`${API}/meal-types`),
    ])
    logs.value = logRes.data.data
    currentPoints.value = logRes.data.current_points
    meals.value = mealRes.data.data
    types.value = typeRes.data.data
    error.value = ''
  } catch (err) {
    error.value = errorMessage(err, 'Failed to load the food log.')
  } finally {
    loading.value = false
  }
}

/* ---------- dialogs: one open at a time ---------- */

// { kind: 'log' | 'meal' | 'type' | 'points' | 'zero' | 'delete', ...fields }
const dialog = ref(null)
const dialogError = ref('')
const saving = ref(false)

const dialogTitle = computed(() => {
  const { kind, id } = dialog.value
  if (kind === 'points') return 'Edit Current Points'
  if (kind === 'zero') return 'Set points to zero?'
  if (kind === 'delete') return `Delete ${dialog.value.label}?`
  if (kind === 'log') return id ? 'Edit Logged Meal' : 'Log a Meal'
  return `${id ? 'Edit' : 'Add'} ${kind === 'meal' ? 'Meal' : 'Meal Type'}`
})

function openDialog(fields) {
  dialogError.value = ''
  dialog.value = fields
}

function closeDialog() {
  if (!saving.value) dialog.value = null
}

function openLog(row) {
  openDialog({
    kind: 'log',
    id: row?.id ?? null,
    meal_id: row?.meal_id ?? '',
    log_datetime: row?.log_datetime ?? toDateTimeLocal(),
    oldPoints: row?.points ?? 0,
    adjust: true,
  })
}

function openMeal(row) {
  openDialog({
    kind: 'meal',
    id: row?.id ?? null,
    title: row?.title ?? '',
    points: row?.points ?? '',
    meal_type_id: row?.meal_type_id ?? '',
  })
}

function openType(row) {
  openDialog({ kind: 'type', id: row?.id ?? null, title: row?.title ?? '' })
}

function openDelete(path, row, label, points = 0) {
  openDialog({ kind: 'delete', url: `${API}/${path}/${row.id}`, label, points, adjust: true })
}

/** How far the total would move if a logged meal were swapped for the chosen one. */
const pointsDifference = computed(() => {
  if (dialog.value?.kind !== 'log' || !dialog.value.id) return 0
  const meal = meals.value.find((m) => m.id === dialog.value.meal_id)
  return meal ? meal.points - dialog.value.oldPoints : 0
})

function sendDialog() {
  const d = dialog.value
  const save = (path, payload) =>
    d.id ? api.put(`${API}/${path}/${d.id}`, payload) : api.post(`${API}/${path}`, payload)

  switch (d.kind) {
    case 'log':
      return save('meal-logs', {
        meal_id: d.meal_id,
        log_datetime: d.log_datetime,
        ...(d.id ? { adjust_points: d.adjust } : {}),
      })
    case 'meal':
      return save('meals', { title: d.title, points: d.points, meal_type_id: d.meal_type_id })
    case 'type':
      return save('meal-types', { title: d.title })
    case 'points':
      return api.put(`${API}/points`, { points: d.points })
    case 'zero':
      return api.put(`${API}/points`, { points: 0 })
    default:
      return api.delete(d.url, { data: { adjust_points: d.points !== 0 && d.adjust } })
  }
}

async function submitDialog() {
  if (saving.value) return
  saving.value = true
  dialogError.value = ''
  try {
    await sendDialog()
    dialog.value = null
    await loadAll()
  } catch (err) {
    dialogError.value = errorMessage(err, 'Something went wrong. Please try again.')
  } finally {
    saving.value = false
  }
}

onMounted(loadAll)
</script>

<template>
  <div class="space-y-4">
    <h2 class="text-xl font-semibold text-neutral-900 sm:text-2xl dark:text-white">Food Log V3</h2>

    <div
      v-if="error"
      class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
    >
      {{ error }}
    </div>

    <div class="border-b border-gray-200 dark:border-gray-700">
      <nav class="-mb-px flex gap-4">
        <button
          v-for="tab in TABS"
          :key="tab.id"
          type="button"
          class="border-b-2 px-1 py-3 text-sm font-medium"
          :class="
            activeTab === tab.id
              ? 'border-primary-500 text-primary-600 dark:text-primary-400'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400'
          "
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </nav>
    </div>

    <p v-if="loading" class="text-sm text-neutral-500">Loading…</p>

    <!-- Meal Log -->
    <section v-else-if="activeTab === 'logs'" class="space-y-4">
      <div class="flex flex-col-reverse gap-4 sm:flex-row sm:items-end sm:justify-between">
        <button
          type="button"
          class="btn bg-primary-500 text-white hover:bg-primary-600"
          @click="openLog()"
        >
          Log a Meal
        </button>
        <div
          v-if="currentPoints !== null"
          class="flex items-center justify-between gap-5 rounded-2xl border border-neutral-200 bg-white px-5 py-3 shadow-sm dark:border-neutral-600 dark:bg-dark-2"
        >
          <div>
            <p class="text-xs text-neutral-500 dark:text-neutral-400">Current points</p>
            <p
              class="text-3xl font-semibold tabular-nums text-neutral-900 dark:text-white"
              data-testid="current-points"
            >
              {{ currentPoints }}
            </p>
          </div>
          <div class="flex flex-col items-center gap-1">
            <button
              type="button"
              class="btn btn-sm bg-primary-500 text-white hover:bg-primary-600"
              @click="openDialog({ kind: 'zero' })"
            >
              Set to Zero
            </button>
            <button
              type="button"
              class="px-2 py-1 text-xs text-neutral-500 hover:underline dark:text-neutral-400"
              aria-label="Edit current points"
              @click="openDialog({ kind: 'points', points: currentPoints })"
            >
              Edit
            </button>
          </div>
        </div>
      </div>

      <p v-if="!logs.length && !error" class="text-sm text-neutral-500">No meals logged yet.</p>
      <div v-else-if="logs.length" class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr>
              <th>Meal</th>
              <th>Meal Type</th>
              <th>Points</th>
              <th>Logged</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in logs" :key="row.id">
              <td class="text-neutral-900 dark:text-white">{{ row.meal }}</td>
              <td>{{ row.meal_type }}</td>
              <td class="font-medium" :class="pointsClass(row.points)">
                {{ formatPoints(row.points) }}
              </td>
              <td class="whitespace-nowrap">{{ formatLogged(row.log_datetime) }}</td>
              <td class="fl-actions">
                <button type="button" class="fl-edit" @click="openLog(row)">Edit</button>
                <button
                  type="button"
                  class="fl-delete"
                  @click="openDelete('meal-logs', row, 'logged meal', row.points)"
                >
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Meals -->
    <section v-else-if="activeTab === 'meals'" class="space-y-4">
      <button
        type="button"
        class="btn w-full bg-primary-500 text-white hover:bg-primary-600 sm:w-auto"
        @click="openMeal()"
      >
        Add Meal
      </button>
      <p v-if="!meals.length && !error" class="text-sm text-neutral-500">No meals yet.</p>
      <div v-else-if="meals.length" class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Meal Type</th>
              <th>Points</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in mealsByPoints" :key="row.id">
              <td class="text-neutral-900 dark:text-white">{{ row.title }}</td>
              <td>{{ row.meal_type }}</td>
              <td class="font-medium" :class="pointsClass(row.points)">
                {{ formatPoints(row.points) }}
              </td>
              <td class="fl-actions">
                <button type="button" class="fl-edit" @click="openMeal(row)">Edit</button>
                <button
                  type="button"
                  class="fl-delete"
                  @click="openDelete('meals', row, `“${row.title}”`)"
                >
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Meal Types -->
    <section v-else class="space-y-4">
      <button
        type="button"
        class="btn w-full bg-primary-500 text-white hover:bg-primary-600 sm:w-auto"
        @click="openType()"
      >
        Add Meal Type
      </button>
      <p v-if="!types.length && !error" class="text-sm text-neutral-500">No meal types yet.</p>
      <div v-else-if="types.length" class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Slug</th>
              <th>Meals</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in types" :key="row.id">
              <td class="text-neutral-900 dark:text-white">{{ row.title }}</td>
              <td>{{ row.slug }}</td>
              <td>{{ row.meals_count }}</td>
              <td class="fl-actions">
                <button type="button" class="fl-edit" @click="openType(row)">Edit</button>
                <button
                  type="button"
                  class="fl-delete"
                  @click="openDelete('meal-types', row, `“${row.title}”`)"
                >
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <GmailModal v-if="dialog" :title="dialogTitle" @close="closeDialog">
      <form class="flex min-h-0 flex-col" @submit.prevent="submitDialog">
        <div class="space-y-4 overflow-y-auto px-4 py-4 text-sm sm:px-5 dark:text-neutral-200">
          <p
            v-if="dialogError"
            role="alert"
            class="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ dialogError }}
          </p>

          <template v-if="dialog.kind === 'log'">
            <div>
              <label class="mb-1 block" for="fl-meal">Meal</label>
              <select id="fl-meal" v-model="dialog.meal_id" class="form-input" required>
                <option value="" disabled>Choose a meal</option>
                <optgroup v-for="type in mealsByType" :key="type.id" :label="type.title">
                  <option v-for="meal in type.meals" :key="meal.id" :value="meal.id">
                    {{ meal.title }} ({{ formatPoints(meal.points) }})
                  </option>
                </optgroup>
              </select>
            </div>
            <div>
              <label class="mb-1 block" for="fl-when">Date and time</label>
              <input
                id="fl-when"
                v-model="dialog.log_datetime"
                type="datetime-local"
                class="form-input"
                required
              />
            </div>
            <label v-if="pointsDifference" class="flex items-start gap-2">
              <input v-model="dialog.adjust" type="checkbox" class="mt-0.5" />
              Also change current points by {{ formatPoints(pointsDifference) }} (from
              {{ currentPoints }} to {{ currentPoints + pointsDifference }})
            </label>
          </template>

          <template v-else-if="dialog.kind === 'meal'">
            <div>
              <label class="mb-1 block" for="fl-title">Title</label>
              <input
                id="fl-title"
                v-model="dialog.title"
                class="form-input"
                maxlength="255"
                required
              />
            </div>
            <div>
              <label class="mb-1 block" for="fl-type">Meal type</label>
              <select id="fl-type" v-model="dialog.meal_type_id" class="form-input" required>
                <option value="" disabled>Choose a meal type</option>
                <option v-for="type in types" :key="type.id" :value="type.id">
                  {{ type.title }}
                </option>
              </select>
            </div>
            <div>
              <label class="mb-1 block" for="fl-points">Points</label>
              <input
                id="fl-points"
                v-model="dialog.points"
                type="number"
                step="1"
                class="form-input"
                required
              />
              <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Use a negative number for a meal that counteracts bad ones.
              </p>
            </div>
          </template>

          <div v-else-if="dialog.kind === 'type'">
            <label class="mb-1 block" for="fl-title">Title</label>
            <input
              id="fl-title"
              v-model="dialog.title"
              class="form-input"
              maxlength="255"
              required
            />
          </div>

          <div v-else-if="dialog.kind === 'points'">
            <label class="mb-1 block" for="fl-points">Current points</label>
            <input
              id="fl-points"
              v-model="dialog.points"
              type="number"
              step="1"
              class="form-input"
              required
            />
          </div>

          <p v-else-if="dialog.kind === 'zero'">
            Current points go from {{ currentPoints }} to 0. The Meal Log stays as it is.
          </p>

          <template v-else>
            <p>This can't be undone.</p>
            <label v-if="dialog.points" class="flex items-start gap-2">
              <input v-model="dialog.adjust" type="checkbox" class="mt-0.5" />
              Also change current points by {{ formatPoints(-dialog.points) }} (from
              {{ currentPoints }} to {{ currentPoints - dialog.points }})
            </label>
          </template>
        </div>

        <div
          class="flex justify-end gap-2 border-t border-neutral-200 px-4 py-3 sm:px-5 dark:border-neutral-600"
        >
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="closeDialog"
          >
            Cancel
          </button>
          <button
            type="submit"
            class="btn text-white disabled:opacity-60"
            :class="
              dialog.kind === 'delete'
                ? 'bg-red-500 hover:bg-red-600'
                : 'bg-primary-500 hover:bg-primary-600'
            "
            :disabled="saving"
          >
            {{ { delete: 'Delete', zero: 'Set to Zero' }[dialog.kind] || 'Save' }}
          </button>
        </div>
      </form>
    </GmailModal>
  </div>
</template>

<style scoped>
.fl-table-wrap {
  @apply overflow-x-auto rounded-xl border border-neutral-200 bg-white dark:border-neutral-600 dark:bg-dark-2;
}
.fl-table {
  @apply min-w-full text-left text-sm text-neutral-600 dark:text-neutral-300;
}
.fl-table thead {
  @apply bg-neutral-50 dark:bg-dark-3;
}
.fl-table th {
  @apply px-3 py-2 font-medium;
}
.fl-table td {
  @apply border-t border-neutral-100 px-3 py-2 dark:border-neutral-700;
}
.fl-actions {
  @apply whitespace-nowrap text-right;
}
.fl-edit {
  @apply rounded-lg border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-600;
}
.fl-delete {
  @apply ml-2 rounded-lg border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20;
}
</style>
