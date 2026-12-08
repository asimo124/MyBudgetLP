<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import api from '@/api/client'
import { scrollToElement, waitForLayout } from '@/utils/scrollToElement'
import { DAYS_BACK_STEP, WEEKDAY_SHORT, badgeStyle, formatLongDate, relativeDays, todayYmd } from '@/utils/lastTime'
import {
  buildWeeks,
  calendarRange,
  colorForId,
  dateOnly,
  daysBackFor,
  reminderDate,
} from '@/utils/pushNotificationCalendar'
import { toDatetimeLocalValue } from '@/utils/pushNotificationSchedule'

const props = defineProps({
  reminders: { type: Array, default: () => [] },
  schedules: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  /** Reloads reminders after a save; awaited so the calendar redraws with fresh data. */
  reload: { type: Function, required: true },
})

const daysBack = ref(0)
const today = ref(todayYmd())
const saving = ref(false)
const calendarEl = ref(null)

const remindersById = computed(() => new Map(props.reminders.map((r) => [r.id, r])))
const range = computed(() => calendarRange(daysBack.value, today.value))
const weeks = computed(() => buildWeeks(range.value.start, range.value.end, props.reminders, today.value))
const rangeLabel = computed(() => `${formatLongDate(range.value.start)} – ${formatLongDate(range.value.end)}`)

function errorMessage(err, fallback) {
  return err?.response?.data?.message || err?.response?.data?.error || fallback
}

async function scrollTo(selector) {
  await nextTick()
  await waitForLayout()
  scrollToElement(calendarEl.value?.querySelector(selector))
}

/** update.php rewrites every column, so always send the whole reminder. */
async function saveReminder(reminder, changes) {
  const merged = { ...reminder, ...changes }
  await api.post('/api/push_notifications/update.php', {
    id: merged.id,
    task_name: merged.task_name,
    task_description: merged.task_description || '',
    frequency_days: merged.frequency_days,
    schedule_id: merged.schedule_id ?? null,
    created_at: merged.created_at || '',
    last_confirmed: merged.last_confirmed || '',
  })
  await props.reload()
}

/* ---------- navigation ---------- */

function goEarlier() {
  daysBack.value += DAYS_BACK_STEP
}

function goLater() {
  daysBack.value = Math.max(0, daysBack.value - DAYS_BACK_STEP)
  if (daysBack.value === 0) scrollTo('[data-today="true"]')
}

function goToday() {
  daysBack.value = 0
  closeSearch()
  scrollTo('[data-today="true"]')
}

/* ---------- move a reminder to a day ---------- */

const showMoveModal = ref(false)
const moveForm = ref({ reminder_id: '', date: '' })
const moveError = ref('')

const selectedMoveReminder = computed(() => remindersById.value.get(Number(moveForm.value.reminder_id)))

function openMove(date = todayYmd()) {
  moveForm.value = { reminder_id: '', date }
  moveError.value = ''
  showMoveModal.value = true
}

async function saveMove() {
  const reminder = selectedMoveReminder.value
  if (!reminder || !moveForm.value.date) {
    moveError.value = 'Choose a push notification and a date.'
    return
  }
  saving.value = true
  moveError.value = ''
  try {
    await saveReminder(reminder, { last_confirmed: moveForm.value.date })
    showMoveModal.value = false
  } catch (err) {
    moveError.value = errorMessage(err, 'Could not move the push notification.')
  } finally {
    saving.value = false
  }
}

/* ---------- edit a reminder ---------- */

const editForm = ref(null)
const editError = ref('')

function openEdit(reminder) {
  editError.value = ''
  editForm.value = {
    id: reminder.id,
    task_name: reminder.task_name || '',
    task_description: reminder.task_description || '',
    frequency_days: reminder.frequency_days,
    schedule_id: reminder.schedule_id ?? '',
    last_confirmed: dateOnly(reminder.last_confirmed),
    created_at: toDatetimeLocalValue(reminder.created_at),
  }
}

async function saveEdit() {
  const form = editForm.value
  const reminder = remindersById.value.get(form.id)
  if (!reminder) return
  if (!form.task_name.trim() || !(Number(form.frequency_days) > 0)) {
    editError.value = 'Task name and a frequency of at least 1 day are required.'
    return
  }
  saving.value = true
  editError.value = ''
  try {
    await saveReminder(reminder, {
      task_name: form.task_name.trim(),
      task_description: form.task_description,
      frequency_days: Number(form.frequency_days),
      schedule_id: form.schedule_id === '' ? null : Number(form.schedule_id),
      last_confirmed: form.last_confirmed,
      created_at: form.created_at,
    })
    editForm.value = null
  } catch (err) {
    editError.value = errorMessage(err, 'Could not save the push notification.')
  } finally {
    saving.value = false
  }
}

/* ---------- legend ---------- */

const showLegend = ref(false)

const legendRows = computed(() =>
  [...props.reminders].sort(
    (a, b) =>
      Number(a.frequency_days) - Number(b.frequency_days) ||
      String(a.task_name).localeCompare(String(b.task_name), undefined, { sensitivity: 'base' })
  )
)

/* ---------- jump to a reminder's day ---------- */

const FLASH_MS = 4000
const flash = ref(null) // { date, id }
let flashTimer = null

async function jumpTo(reminder) {
  const date = reminderDate(reminder)
  if (!date) return
  daysBack.value = daysBackFor(date, today.value)
  // Clear first so clicking the same one again restarts the animation.
  flash.value = null
  clearTimeout(flashTimer)
  await nextTick()
  flash.value = { date, id: reminder.id }
  flashTimer = setTimeout(() => (flash.value = null), FLASH_MS)
  scrollTo(`[data-date="${date}"]`)
}

function jumpFromLegend(reminder) {
  showLegend.value = false
  jumpTo(reminder)
}

onBeforeUnmount(() => clearTimeout(flashTimer))

function daysLabel(n) {
  return `${n} ${Number(n) === 1 ? 'day' : 'days'}`
}

/* ---------- search ---------- */

const showSearchModal = ref(false)
const searchId = ref('')
const searchResultId = ref(null)

const searchResult = computed(() => remindersById.value.get(searchResultId.value) || null)
const searchDate = computed(() => (searchResult.value ? reminderDate(searchResult.value) : ''))

function openSearch() {
  searchId.value = searchResultId.value ?? ''
  showSearchModal.value = true
}

function submitSearch() {
  if (!searchId.value) return
  showSearchModal.value = false
  searchResultId.value = Number(searchId.value)
  if (searchDate.value) {
    daysBack.value = daysBackFor(searchDate.value, today.value)
    scrollTo(`[data-date="${searchDate.value}"]`)
  }
}

function closeSearch() {
  searchResultId.value = null
  searchId.value = ''
}

onMounted(() => scrollTo('[data-today="true"]'))
</script>

<template>
  <div class="space-y-6">
    <p class="text-sm text-gray-500 dark:text-gray-400">
      Each push notification sits on its last confirmed day (or the day it was created). Click a day
      to move one there. Click a push notification to edit it.
    </p>

    <!-- Toolbar -->
    <div
      class="sticky top-0 z-30 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur dark:border-gray-700 dark:bg-gray-900/95"
    >
      <button type="button" class="btn bg-primary-500 text-white hover:bg-primary-600" @click="openMove()">
        Set Date
      </button>
      <button
        type="button"
        class="btn bg-gray-200 text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200"
        @click="openSearch"
      >
        Search
      </button>
      <span class="mx-1 hidden h-6 w-px bg-gray-200 sm:block dark:bg-gray-700"></span>
      <button
        type="button"
        class="btn bg-gray-200 text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200"
        @click="goEarlier"
      >
        ‹ Earlier
      </button>
      <button
        v-if="daysBack > 0"
        type="button"
        class="btn bg-gray-200 text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200"
        @click="goLater"
      >
        Later ›
      </button>
      <button
        type="button"
        class="btn border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
        @click="goToday"
      >
        Today
      </button>
      <button
        type="button"
        class="btn bg-gray-200 text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200"
        @click="showLegend = true"
      >
        Legend
      </button>
      <span class="ml-auto text-xs text-gray-500 dark:text-gray-400">{{ rangeLabel }}</span>
    </div>

    <!-- Search result -->
    <div v-if="searchResult" class="card flex flex-wrap items-center gap-3 p-4">
      <button
        type="button"
        class="rounded px-2 py-1 text-sm font-bold hover:opacity-80"
        :style="badgeStyle(colorForId(searchResult.id))"
        @click="openEdit(searchResult)"
      >
        {{ searchResult.task_name }}
      </button>
      <span v-if="searchDate" class="text-sm text-gray-700 dark:text-gray-300">
        {{ searchResult.last_confirmed ? 'Last confirmed' : 'Created' }}:
        <strong>{{ formatLongDate(searchDate) }}</strong>
        ({{ relativeDays(searchDate, today) }})
      </span>
      <span v-else class="text-sm italic text-gray-500">No date yet.</span>
      <button
        type="button"
        class="btn ml-auto bg-gray-200 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200"
        @click="closeSearch"
      >
        Close search
      </button>
    </div>

    <p v-if="loading && !reminders.length" class="text-sm text-gray-500">Loading…</p>

    <!-- Calendar: 7 columns on desktop; on phones each week wraps Sun–Wed / Thu–Sat -->
    <div ref="calendarEl" class="space-y-2" :class="{ 'opacity-60': loading || saving }">
      <div class="hidden grid-cols-7 gap-1 md:grid">
        <div
          v-for="label in WEEKDAY_SHORT"
          :key="label"
          class="text-center text-xs font-semibold uppercase text-gray-500 dark:text-gray-400"
        >
          {{ label }}
        </div>
      </div>

      <div v-for="(week, w) in weeks" :key="w" class="grid grid-cols-4 gap-1 md:grid-cols-7">
        <template v-for="day in week.days" :key="day.date">
          <div
            role="button"
            tabindex="0"
            :data-today="day.is_today"
            :data-date="day.date"
            class="min-h-[8.5rem] cursor-pointer rounded-md border p-1.5 text-left text-xs transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
            :class="[
              day.is_today
                ? 'border-primary-500 ring-2 ring-primary-500/40'
                : searchDate === day.date
                  ? 'border-amber-500 ring-2 ring-amber-500/40'
                  : 'border-gray-200 dark:border-gray-700',
              day.day_of_week <= 3
                ? 'bg-orange-50 md:bg-white dark:bg-gray-900 md:dark:bg-gray-900'
                : 'bg-yellow-50 md:bg-white dark:bg-gray-900 md:dark:bg-gray-900',
              { 'pnc-flash-day': flash?.date === day.date },
            ]"
            :aria-label="`Set a push notification on ${formatLongDate(day.date)}`"
            @click="openMove(day.date)"
            @keydown.enter.prevent="openMove(day.date)"
          >
            <div class="mb-1 flex items-baseline gap-1">
              <span v-if="day.month_label" class="font-bold text-primary-600 dark:text-primary-400">
                {{ day.month_label }}
              </span>
              <span class="font-semibold text-gray-600 dark:text-gray-300">
                {{ WEEKDAY_SHORT[day.day_of_week] }} {{ day.day_of_month }}
              </span>
            </div>
            <div v-for="reminder in day.items" :key="reminder.id" class="group relative mb-1">
              <button
                type="button"
                class="block w-full break-words rounded px-1.5 py-0.5 text-left text-[0.7rem] font-bold leading-tight hover:opacity-80 [overflow-wrap:anywhere]"
                :class="{ 'pnc-flash-badge': flash?.date === day.date && flash?.id === reminder.id }"
                :style="badgeStyle(colorForId(reminder.id))"
                :aria-label="`Edit ${reminder.task_name}, every ${reminder.frequency_days} days`"
                @click.stop="openEdit(reminder)"
              >
                {{ reminder.task_name }}
              </button>
              <!-- Hover popover: how often this reminder repeats -->
              <div
                role="tooltip"
                class="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-900 px-2 py-1 text-xs font-medium text-white shadow-lg group-hover:block group-focus-within:block dark:bg-gray-700"
              >
                Every {{ reminder.frequency_days }} {{ reminder.frequency_days === 1 ? 'day' : 'days' }}
                <span
                  class="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-gray-900 dark:border-t-gray-700"
                  aria-hidden="true"
                ></span>
              </div>
            </div>
          </div>
          <!-- Phone layout: blank cell after Saturday keeps Sun–Wed / Thu–Sat rows aligned -->
          <div v-if="day.day_of_week === 6" class="md:hidden" aria-hidden="true"></div>
        </template>
      </div>
    </div>

    <!-- Move modal -->
    <div
      v-if="showMoveModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="showMoveModal = false"
    >
      <div class="w-full max-w-lg rounded-lg bg-white shadow-xl dark:bg-gray-800">
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Set Push Notification Date</h3>
        </div>
        <div class="space-y-4 px-6 py-4">
          <p
            v-if="moveError"
            class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ moveError }}
          </p>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-reminder">
              Push notification
            </label>
            <select id="pnc-reminder" v-model="moveForm.reminder_id" class="form-input w-full">
              <option value="" disabled>Select a push notification…</option>
              <option v-for="r in reminders" :key="r.id" :value="r.id">{{ r.task_name }}</option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-date">Date</label>
            <input id="pnc-date" v-model="moveForm.date" type="date" class="form-input w-full" />
          </div>
          <p
            v-if="selectedMoveReminder && reminderDate(selectedMoveReminder)"
            class="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300"
          >
            This moves {{ selectedMoveReminder.task_name }} off
            {{ formatLongDate(reminderDate(selectedMoveReminder)) }} and sets its last confirmed date
            to the date above.
          </p>
        </div>
        <div class="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="showMoveModal = false"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-primary-500 text-white hover:bg-primary-600 disabled:opacity-60"
            :disabled="saving"
            @click="saveMove"
          >
            Save
          </button>
        </div>
      </div>
    </div>

    <!-- Edit modal -->
    <div
      v-if="editForm"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="editForm = null"
    >
      <div class="max-h-full w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-gray-800">
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Edit Push Notification</h3>
        </div>
        <div class="space-y-4 px-6 py-4">
          <p
            v-if="editError"
            class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ editError }}
          </p>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-name">Task name</label>
            <input id="pnc-name" v-model="editForm.task_name" type="text" maxlength="120" class="form-input w-full" />
          </div>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-desc">Description</label>
            <textarea id="pnc-desc" v-model="editForm.task_description" rows="3" class="form-input w-full"></textarea>
          </div>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-freq">
                Frequency (days)
              </label>
              <input
                id="pnc-freq"
                v-model="editForm.frequency_days"
                type="number"
                min="1"
                class="form-input w-full"
              />
            </div>
            <div>
              <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-schedule">
                Schedule
              </label>
              <select id="pnc-schedule" v-model="editForm.schedule_id" class="form-input w-full">
                <option value="">— None —</option>
                <option v-for="s in schedules" :key="s.id" :value="s.id">{{ s.title }}</option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-last">
                Last confirmed
              </label>
              <input id="pnc-last" v-model="editForm.last_confirmed" type="date" class="form-input w-full" />
            </div>
            <div>
              <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-created">
                Created at
              </label>
              <input
                id="pnc-created"
                v-model="editForm.created_at"
                type="datetime-local"
                step="1"
                class="form-input w-full"
              />
            </div>
          </div>
        </div>
        <div class="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="editForm = null"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-primary-500 text-white hover:bg-primary-600 disabled:opacity-60"
            :disabled="saving"
            @click="saveEdit"
          >
            Save
          </button>
        </div>
      </div>
    </div>

    <!-- Legend modal -->
    <div
      v-if="showLegend"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="showLegend = false"
    >
      <div class="flex max-h-full w-full max-w-md flex-col rounded-lg bg-white shadow-xl dark:bg-gray-800">
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Legend</h3>
        </div>
        <div class="overflow-y-auto px-6 py-4">
          <p v-if="!legendRows.length" class="text-sm italic text-gray-500">No push notifications yet.</p>
          <table v-else class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                <th class="pb-2 font-medium">Push notification</th>
                <th class="pb-2 text-right font-medium">Every</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-700">
              <tr
                v-for="reminder in legendRows"
                :key="reminder.id"
                class="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50"
                :title="reminderDate(reminder) ? `Show on ${formatLongDate(reminderDate(reminder))}` : 'No date yet'"
                @click="jumpFromLegend(reminder)"
              >
                <td class="py-2 pr-3">
                  <button
                    type="button"
                    class="inline-block rounded px-1.5 py-0.5 text-left text-xs font-bold hover:opacity-80"
                    :style="badgeStyle(colorForId(reminder.id))"
                    @click.stop="jumpFromLegend(reminder)"
                  >
                    {{ reminder.task_name }}
                  </button>
                </td>
                <td class="whitespace-nowrap py-2 text-right text-gray-700 dark:text-gray-300">
                  {{ daysLabel(reminder.frequency_days) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="flex justify-end border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="showLegend = false"
          >
            Close
          </button>
        </div>
      </div>
    </div>

    <!-- Search modal -->
    <div
      v-if="showSearchModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="showSearchModal = false"
    >
      <div class="w-full max-w-md rounded-lg bg-white shadow-xl dark:bg-gray-800">
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">When did I last…</h3>
        </div>
        <div class="px-6 py-4">
          <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="pnc-search">
            Push notification
          </label>
          <select id="pnc-search" v-model="searchId" class="form-input w-full">
            <option value="" disabled>Select a push notification…</option>
            <option v-for="r in reminders" :key="r.id" :value="r.id">{{ r.task_name }}</option>
          </select>
        </div>
        <div class="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="showSearchModal = false"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-primary-500 text-white hover:bg-primary-600 disabled:opacity-60"
            :disabled="!searchId"
            @click="submitSearch"
          >
            Search
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Day jumped to from the Legend: pulsing amber ring that fades out. */
.pnc-flash-day {
  position: relative;
  z-index: 10;
  animation: pnc-flash-day 1s ease-in-out 4;
}

@keyframes pnc-flash-day {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(245, 158, 11, 0);
    border-color: rgb(245, 158, 11);
    background-color: rgba(254, 243, 199, 0.6);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.55);
    border-color: rgb(217, 119, 6);
    background-color: rgba(253, 230, 138, 0.9);
  }
}

/* The push notification itself bounces so it stands out within the day. */
.pnc-flash-badge {
  animation: pnc-flash-badge 1s ease-in-out 4;
}

@keyframes pnc-flash-badge {
  0%,
  100% {
    transform: scale(1);
    box-shadow: none;
  }
  50% {
    transform: scale(1.08);
    box-shadow: 0 0 0 2px #fff, 0 0 0 4px rgb(245, 158, 11);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pnc-flash-day,
  .pnc-flash-badge {
    animation: none;
    box-shadow: 0 0 0 3px rgb(245, 158, 11);
  }
}
</style>
