<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/api/client'
import PushNotificationCalendar from '@/components/PushNotificationCalendar.vue'
import { reminderDate } from '@/utils/pushNotificationCalendar'

const route = useRoute()
const router = useRouter()

const activeView = ref(route.query.view === 'calendar' ? 'calendar' : 'config')
const activeTab = ref(route.query.tab === 'schedules' ? 'schedules' : 'notifications')
const loading = ref(false)
const mainMsg = ref('')
const mainError = ref('')
const reminders = ref([])

/* ---------- sorting (Push Notifications sub-tab) ---------- */

const SORT_OPTIONS = [
  { value: 'name', label: 'Name' },
  { value: 'duration', label: 'Duration' },
  { value: 'last_confirmed', label: 'Last Confirmed' },
]
const SORT_STORAGE_KEY = 'mybudget_push_notifications_sort'

function loadSavedSort() {
  try {
    const saved = JSON.parse(localStorage.getItem(SORT_STORAGE_KEY) || '{}')
    return {
      by: SORT_OPTIONS.some((o) => o.value === saved.by) ? saved.by : 'name',
      dir: saved.dir === 'desc' ? 'desc' : 'asc',
    }
  } catch {
    return { by: 'name', dir: 'asc' }
  }
}

const savedSort = loadSavedSort()
const sortBy = ref(savedSort.by)
const sortDir = ref(savedSort.dir)

watch([sortBy, sortDir], ([by, dir]) => {
  try {
    localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify({ by, dir }))
  } catch {
    // iOS private browsing can throw
  }
})

const byName = (a, b) =>
  String(a.task_name).localeCompare(String(b.task_name), undefined, { sensitivity: 'base' })

const sortedReminders = computed(() => {
  const dir = sortDir.value === 'desc' ? -1 : 1
  return [...reminders.value].sort((a, b) => {
    if (sortBy.value === 'duration') {
      return dir * (Number(a.frequency_days) - Number(b.frequency_days)) || byName(a, b)
    }
    if (sortBy.value === 'last_confirmed') {
      // Falls back to created_at when last_confirmed is empty; undated rows always go last.
      const da = reminderDate(a)
      const db = reminderDate(b)
      if (!da || !db) return (!da) - (!db) || byName(a, b)
      return dir * da.localeCompare(db) || byName(a, b)
    }
    return dir * byName(a, b)
  })
})
const schedules = ref([])

const showDeleteReminder = ref(false)
const showDeleteSchedule = ref(false)
const deleteReminderId = ref(null)
const deleteScheduleId = ref(null)
const deleting = ref(false)

watch(
  () => route.query.tab,
  (tab) => {
    activeTab.value = tab === 'schedules' ? 'schedules' : 'notifications'
  }
)

watch(
  () => route.query.view,
  (view) => {
    activeView.value = view === 'calendar' ? 'calendar' : 'config'
  }
)

watch(
  () => [route.query.Message, route.query.error],
  ([msg, errFlag]) => {
    if (!msg) return
    if (errFlag) {
      mainError.value = String(msg)
      mainMsg.value = ''
    } else {
      mainMsg.value = String(msg)
      mainError.value = ''
    }
  },
  { immediate: true }
)

function syncQuery() {
  router.replace({
    name: 'push-notifications',
    query: {
      ...(activeView.value === 'calendar' ? { view: 'calendar' } : {}),
      ...(activeTab.value === 'schedules' ? { tab: 'schedules' } : {}),
      ...(mainMsg.value && !mainError.value ? { Message: mainMsg.value } : {}),
    },
  })
}

function setView(view) {
  activeView.value = view
  syncQuery()
}

function setTab(tab) {
  activeTab.value = tab
  syncQuery()
}

async function loadData() {
  loading.value = true
  mainError.value = mainError.value && route.query.error ? mainError.value : ''
  try {
    const { data } = await api.get('/api/push_notifications/list.php')
    reminders.value = data.reminders || []
    schedules.value = data.schedules || []
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to load push notifications.'
  } finally {
    loading.value = false
  }
}

async function onAssignSchedule(reminder, event) {
  const scheduleId = event.target.value
  mainMsg.value = ''
  mainError.value = ''
  try {
    const { data } = await api.post('/api/push_notifications/assign_schedule.php', {
      id: reminder.id,
      schedule_id: scheduleId === '' ? null : Number(scheduleId),
    })
    mainMsg.value = data.message || 'Schedule has been updated.'
    await loadData()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to update schedule.'
    await loadData()
  }
}

// Lines that would expand to more times than this show the raw cron line instead.
const MAX_TIMES_PER_LINE = 12

/** Expand one cron field (e.g. "30", "0,30", "8-10", "*\/2", "*") into its values. */
function expandCronField(field, min, max) {
  const values = new Set()
  for (const part of String(field).split(',')) {
    const step = part.match(/^\*\/(\d+)$/)
    const range = part.match(/^(\d+)-(\d+)$/)
    if (part === '*') {
      for (let v = min; v <= max; v++) values.add(v)
    } else if (step) {
      const n = Number(step[1])
      if (n <= 0) return null
      for (let v = min; v <= max; v += n) values.add(v)
    } else if (range) {
      const from = Number(range[1])
      const to = Number(range[2])
      if (from > to) return null
      for (let v = from; v <= to; v++) values.add(v)
    } else if (/^\d+$/.test(part)) {
      values.add(Number(part))
    } else {
      return null
    }
  }
  const list = [...values].filter((v) => v >= min && v <= max)
  return list.length ? list : null
}

function formatTime(hour, minute) {
  const suffix = hour < 12 ? 'AM' : 'PM'
  const h = hour % 12 === 0 ? 12 : hour % 12
  return `${h}:${String(minute).padStart(2, '0')} ${suffix}`
}

/** Turn a multi-line crontab schedule into readable times, e.g. ["7:30 PM", "8:30 PM"]. */
function cronTimes(cronSchedule) {
  const times = []
  const raw = []
  for (const line of String(cronSchedule || '').split(/\r\n|\r|\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const [minuteField, hourField] = trimmed.split(/\s+/)
    const minutes = expandCronField(minuteField, 0, 59)
    const hours = expandCronField(hourField, 0, 23)
    if (!minutes || !hours || minutes.length * hours.length > MAX_TIMES_PER_LINE) {
      raw.push(trimmed)
      continue
    }
    hours.forEach((h) => minutes.forEach((m) => times.push(h * 60 + m)))
  }
  const sorted = [...new Set(times)]
    .sort((a, b) => a - b)
    .map((t) => formatTime(Math.floor(t / 60), t % 60))
  return [...sorted, ...raw]
}

/** Native <input type="date"> only accepts YYYY-MM-DD. */
function dateOnly(value) {
  if (!value) return ''
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

async function onLastConfirmedChange(reminder, event) {
  const value = event.target.value
  if (value === dateOnly(reminder.last_confirmed)) return
  mainMsg.value = ''
  mainError.value = ''
  try {
    // update.php rewrites every column, so send the rest of the reminder unchanged.
    const { data } = await api.post('/api/push_notifications/update.php', {
      id: reminder.id,
      task_name: reminder.task_name,
      task_description: reminder.task_description || '',
      frequency_days: reminder.frequency_days,
      schedule_id: reminder.schedule_id ?? null,
      created_at: reminder.created_at || '',
      last_confirmed: value,
    })
    mainMsg.value = data.message || 'Last confirmed has been updated.'
    await loadData()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to update last confirmed.'
    await loadData()
  }
}

function openDeleteReminder(id) {
  deleteReminderId.value = id
  showDeleteReminder.value = true
}

function openDeleteSchedule(id) {
  deleteScheduleId.value = id
  showDeleteSchedule.value = true
}

async function confirmDeleteReminder() {
  if (!deleteReminderId.value) return
  deleting.value = true
  mainError.value = ''
  try {
    const { data } = await api.post('/api/push_notifications/delete.php', {
      id: deleteReminderId.value,
    })
    showDeleteReminder.value = false
    deleteReminderId.value = null
    mainMsg.value = data.message || 'You have deleted a reminder.'
    await loadData()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to delete reminder.'
  } finally {
    deleting.value = false
  }
}

async function confirmDeleteSchedule() {
  if (!deleteScheduleId.value) return
  deleting.value = true
  mainError.value = ''
  try {
    const { data } = await api.post('/api/push_notifications/schedule_delete.php', {
      id: deleteScheduleId.value,
    })
    showDeleteSchedule.value = false
    deleteScheduleId.value = null
    mainMsg.value = data.message || 'You have deleted a schedule.'
    activeTab.value = 'schedules'
    await loadData()
  } catch (err) {
    mainError.value = err.response?.data?.message || 'Failed to delete schedule.'
  } finally {
    deleting.value = false
  }
}

onMounted(() => {
  loadData()
})
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">Push Notifications</h1>
      <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Manage reminder tasks and cron schedules.
      </p>
    </div>

    <div
      v-if="mainMsg"
      class="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300"
    >
      {{ mainMsg }}
    </div>
    <div
      v-if="mainError"
      class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
    >
      {{ mainError }}
    </div>

    <div class="border-b border-gray-200 dark:border-gray-700">
      <nav class="-mb-px flex gap-4">
        <button
          v-for="view in [
            { id: 'config', label: 'Config' },
            { id: 'calendar', label: 'Calendar' },
          ]"
          :key="view.id"
          type="button"
          class="border-b-2 px-1 py-3 text-base font-semibold"
          :class="
            activeView === view.id
              ? 'border-primary-500 text-primary-600 dark:text-primary-400'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400'
          "
          @click="setView(view.id)"
        >
          {{ view.label }}
        </button>
      </nav>
    </div>

    <!-- Calendar tab -->
    <PushNotificationCalendar
      v-if="activeView === 'calendar'"
      :reminders="reminders"
      :schedules="schedules"
      :loading="loading"
      :reload="loadData"
    />

    <!-- Config tab -->
    <div v-show="activeView === 'config'" class="space-y-6">
      <div class="border-b border-gray-200 dark:border-gray-700">
        <nav class="-mb-px flex gap-4">
          <button
            type="button"
            class="border-b-2 px-1 py-3 text-sm font-medium"
            :class="
              activeTab === 'notifications'
                ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400'
            "
            @click="setTab('notifications')"
          >
            Push Notifications
          </button>
          <button
            type="button"
            class="border-b-2 px-1 py-3 text-sm font-medium"
            :class="
              activeTab === 'schedules'
                ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400'
            "
            @click="setTab('schedules')"
          >
            Schedules
          </button>
        </nav>
      </div>

      <!-- Notifications tab -->
      <div v-show="activeTab === 'notifications'" class="space-y-4">
        <div class="flex flex-wrap items-end gap-3">
          <button
            type="button"
            class="btn bg-primary-500 text-white hover:bg-primary-600"
            @click="router.push({ name: 'push-notifications-create' })"
          >
            Create Reminder
          </button>
          <div class="ml-auto flex flex-wrap items-end gap-3">
            <div>
              <label class="mb-1 block text-xs text-gray-600 dark:text-gray-400" for="pn-sort-by">Sort by</label>
              <select id="pn-sort-by" v-model="sortBy" class="form-input min-w-[10rem]">
                <option v-for="opt in SORT_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs text-gray-600 dark:text-gray-400" for="pn-sort-dir">Direction</label>
              <select id="pn-sort-dir" v-model="sortDir" class="form-input min-w-[9rem]">
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </div>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead class="bg-gray-50 dark:bg-gray-800">
                <tr>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Task Name</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Frequency</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Schedule</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Last Confirmed</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                <tr v-if="!loading && !reminders.length">
                  <td colspan="5" class="px-3 py-6 text-center text-sm text-gray-500">No reminders yet.</td>
                </tr>
                <tr v-for="reminder in sortedReminders" :key="reminder.id">
                  <td class="px-3 py-2 text-sm font-medium text-gray-900 dark:text-white">
                    {{ reminder.task_name }}
                  </td>
                  <td class="px-3 py-2 text-sm">{{ reminder.frequency_days }}</td>
                  <td class="px-3 py-2 text-sm">
                    <select
                      class="form-input min-w-[9rem]"
                      :value="reminder.schedule_id ?? ''"
                      @change="onAssignSchedule(reminder, $event)"
                    >
                      <option value="">— None —</option>
                      <option v-for="s in schedules" :key="s.id" :value="s.id">{{ s.title }}</option>
                    </select>
                  </td>
                  <td class="whitespace-nowrap px-3 py-2 text-sm">
                    <input
                      type="date"
                      class="form-input min-w-[10rem]"
                      :value="dateOnly(reminder.last_confirmed)"
                      @change="onLastConfirmedChange(reminder, $event)"
                    />
                  </td>
                  <td class="whitespace-nowrap px-3 py-2 text-sm">
                    <button
                      type="button"
                      class="btn mr-1 bg-gray-200 px-2 py-1 text-xs text-gray-800 dark:bg-gray-700 dark:text-gray-200"
                      @click="router.push({ name: 'push-notifications-edit', params: { id: reminder.id } })"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="btn bg-red-500 px-2 py-1 text-xs text-white hover:bg-red-600"
                      @click="openDeleteReminder(reminder.id)"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Schedules tab -->
      <div v-show="activeTab === 'schedules'" class="space-y-4">
        <button
          type="button"
          class="btn bg-primary-500 text-white hover:bg-primary-600"
          @click="router.push({ name: 'push-schedules-create' })"
        >
          Create Schedule
        </button>

        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead class="bg-gray-50 dark:bg-gray-800">
                <tr>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Title</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Times</th>
                  <th class="px-3 py-2 text-left text-xs font-medium uppercase text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                <tr v-if="!loading && !schedules.length">
                  <td colspan="3" class="px-3 py-6 text-center text-sm text-gray-500">No schedules yet.</td>
                </tr>
                <tr v-for="schedule in schedules" :key="schedule.id">
                  <td class="px-3 py-2 text-sm font-medium text-gray-900 dark:text-white">
                    {{ schedule.title }}
                  </td>
                  <td class="px-3 py-2 text-sm">
                    <div :title="schedule.cron_schedule">
                      <div
                        v-for="(time, idx) in cronTimes(schedule.cron_schedule)"
                        :key="idx"
                        class="whitespace-nowrap"
                      >
                        {{ time }}
                      </div>
                    </div>
                  </td>
                  <td class="whitespace-nowrap px-3 py-2 text-sm">
                    <button
                      type="button"
                      class="btn mr-1 bg-gray-200 px-2 py-1 text-xs text-gray-800 dark:bg-gray-700 dark:text-gray-200"
                      @click="router.push({ name: 'push-schedules-edit', params: { id: schedule.id } })"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="btn bg-red-500 px-2 py-1 text-xs text-white hover:bg-red-600"
                      @click="openDeleteSchedule(schedule.id)"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

    </div>

    <!-- Delete reminder modal -->
    <div
      v-if="showDeleteReminder"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="showDeleteReminder = false"
    >
      <div class="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Delete Reminder</h3>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Are you sure you wish to delete this reminder?
        </p>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="showDeleteReminder = false"
          >
            Close
          </button>
          <button
            type="button"
            class="btn bg-red-500 text-white hover:bg-red-600 disabled:opacity-50"
            :disabled="deleting"
            @click="confirmDeleteReminder"
          >
            Delete
          </button>
        </div>
      </div>
    </div>

    <!-- Delete schedule modal -->
    <div
      v-if="showDeleteSchedule"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="showDeleteSchedule = false"
    >
      <div class="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Delete Schedule</h3>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Are you sure you wish to delete this schedule?
        </p>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="showDeleteSchedule = false"
          >
            Close
          </button>
          <button
            type="button"
            class="btn bg-red-500 text-white hover:bg-red-600 disabled:opacity-50"
            :disabled="deleting"
            @click="confirmDeleteSchedule"
          >
            Delete
          </button>
        </div>
      </div>
    </div>

    <div v-if="loading && activeView === 'config'" class="fixed inset-0 z-40 flex items-center justify-center bg-black/20">
      <div class="rounded-lg bg-white px-6 py-4 shadow-lg dark:bg-gray-800">Loading…</div>
    </div>
  </div>
</template>
