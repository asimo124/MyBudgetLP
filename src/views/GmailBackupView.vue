<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import api from '@/api/client'
import GmailMessageForm from '@/components/gmail/GmailMessageForm.vue'
import GmailMessageViewer from '@/components/gmail/GmailMessageViewer.vue'
import GmailModal from '@/components/gmail/GmailModal.vue'
import {
  PER_PAGE_OPTIONS,
  SORT_OPTIONS,
  apiError,
  defaultFilters,
  filterParams,
  formatDateTime,
  formatSize,
} from '@/utils/gmailBackup'

const STORAGE_KEY = 'gmail_backup_list'

const COLUMNS = [
  { sort: 'from', label: 'From' },
  { sort: 'subject', label: 'Subject' },
  { sort: 'sent_at', label: 'Date' },
  { sort: 'size', label: 'Size' },
]

const TEXT_FILTERS = [
  { key: 'subject', label: 'Subject', placeholder: 'Subject contains…' },
  { key: 'from', label: 'From', placeholder: 'Name or email' },
  { key: 'to', label: 'To / Cc', placeholder: 'Name or email' },
  { key: 'body', label: 'Body', placeholder: 'Whole words in the email' },
]

/* ---------- list settings (remembered between visits) ---------- */

const filters = reactive(defaultFilters())
const list = reactive({ sort: 'sent_at', dir: 'desc', per_page: 25 })
// What the list is showing now; typing in a filter does nothing until Search.
const applied = ref(defaultFilters())

function restoreSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
    for (const key of Object.keys(filters)) {
      if (['string', 'number'].includes(typeof stored.filters?.[key])) filters[key] = stored.filters[key]
    }
    if (SORT_OPTIONS.some((option) => option.value === stored.list?.sort)) list.sort = stored.list.sort
    if (['asc', 'desc'].includes(stored.list?.dir)) list.dir = stored.list.dir
    if (PER_PAGE_OPTIONS.includes(stored.list?.per_page)) list.per_page = stored.list.per_page
  } catch {
    /* ignore */
  }
  applied.value = { ...filters }
}

watch([applied, list], () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ filters: applied.value, list }))
  } catch {
    /* ignore */
  }
})

const activeFilterCount = computed(
  () => Object.values(applied.value).filter((value) => value !== '').length
)
const filtersOpen = ref(false)

/* ---------- loading ---------- */

const messages = ref([])
const labels = ref([])
const meta = ref({ page: 1, last_page: 1, total: 0 })
const loading = ref(false)
const error = ref('')
const notice = ref('')
const selectedIds = ref([])
let latestRequest = 0

async function load(page = meta.value.page) {
  const request = ++latestRequest
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get('/api/gmail/messages', {
      params: { ...filterParams(applied.value), ...list, page },
    })
    if (request !== latestRequest) return
    // Deleting the last rows of the last page leaves it empty.
    if (!data.data.length && page > data.meta.last_page) return load(data.meta.last_page)
    messages.value = data.data
    meta.value = data.meta
    selectedIds.value = []
  } catch (err) {
    if (request === latestRequest) error.value = apiError(err, 'Failed to load emails.')
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

async function loadLabels() {
  try {
    const { data } = await api.get('/api/gmail/labels')
    labels.value = data.data
  } catch (err) {
    error.value = apiError(err, 'Failed to load labels.')
  }
}

function applyFilters() {
  notice.value = ''
  applied.value = { ...filters }
  load(1)
}

function clearFilters() {
  Object.assign(filters, defaultFilters())
  applyFilters()
}

function sortBy(column) {
  if (list.sort === column) {
    list.dir = list.dir === 'asc' ? 'desc' : 'asc'
  } else {
    list.sort = column
    // Newest and biggest first, but names from A to Z.
    list.dir = ['sent_at', 'size'].includes(column) ? 'desc' : 'asc'
  }
  load(1)
}

function ariaSort(column) {
  if (list.sort !== column) return 'none'
  return list.dir === 'asc' ? 'ascending' : 'descending'
}

const rangeLabel = computed(() => {
  if (!meta.value.total) return 'No emails'
  const first = (meta.value.page - 1) * meta.value.per_page + 1
  const last = first + messages.value.length - 1
  return `${first.toLocaleString()}–${last.toLocaleString()} of ${meta.value.total.toLocaleString()}`
})

function jumpToPage(event) {
  const page = Math.min(Math.max(parseInt(event.target.value, 10) || 1, 1), meta.value.last_page)
  event.target.value = page
  if (page !== meta.value.page) load(page)
}

/* ---------- selection ---------- */

const allSelected = computed(
  () => messages.value.length > 0 && selectedIds.value.length === messages.value.length
)

function toggleAll(event) {
  selectedIds.value = event.target.checked ? messages.value.map((message) => message.id) : []
}

/* ---------- view, add, edit, delete ---------- */

const viewing = ref(null) // { message, mode }
const editing = ref(null) // { id }, with id null for a new email
const pendingDelete = ref(null) // { ids, subject }
const deleting = ref(false)
const deleteError = ref('')

const subjectOf = (message) => message.subject || '(no subject)'
const senderOf = (message) => message.from_name || message.from_email || 'Unknown sender'

function onSaved() {
  notice.value = editing.value.id === null ? 'Email added.' : 'Email saved.'
  editing.value = null
  load()
  loadLabels()
}

function askDelete(ids, subject = '') {
  deleteError.value = ''
  pendingDelete.value = { ids: [...ids], subject }
}

async function confirmDelete() {
  deleting.value = true
  deleteError.value = ''
  try {
    const { data } = await api.post('/api/gmail/messages/bulk-delete', {
      ids: pendingDelete.value.ids,
    })
    notice.value = data.deleted === 1 ? 'Email deleted.' : `${data.deleted} emails deleted.`
    pendingDelete.value = null
    load()
  } catch (err) {
    deleteError.value = apiError(err, 'Failed to delete.')
  } finally {
    deleting.value = false
  }
}

onMounted(() => {
  restoreSettings()
  load(1)
  loadLabels()
})
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h2 class="text-xl font-semibold text-neutral-900 sm:text-2xl dark:text-white">
          Gmail Backup
        </h2>
        <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Changes here only affect this backup, never your Gmail account.
        </p>
      </div>
      <button
        type="button"
        class="btn shrink-0 bg-primary-500 text-white hover:bg-primary-600"
        @click="editing = { id: null }"
      >
        Add Email
      </button>
    </div>

    <div
      v-if="notice"
      class="rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 dark:border-success-800 dark:bg-success-900/30 dark:text-success-200"
      role="status"
    >
      {{ notice }}
    </div>
    <div
      v-if="error"
      class="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
      role="alert"
    >
      {{ error }}
    </div>

    <!-- Filters: always open on large screens, behind a button on small ones -->
    <form class="card p-4" @submit.prevent="applyFilters">
      <button
        type="button"
        class="flex w-full items-center justify-between text-sm font-medium lg:hidden"
        :aria-expanded="filtersOpen"
        @click="filtersOpen = !filtersOpen"
      >
        <span>Filters{{ activeFilterCount ? ` (${activeFilterCount} on)` : '' }}</span>
        <i class="ph" :class="filtersOpen ? 'ph-caret-up' : 'ph-caret-down'"></i>
      </button>
      <div :class="filtersOpen ? 'mt-4 lg:mt-0' : 'hidden lg:block'">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div v-for="field in TEXT_FILTERS" :key="field.key">
            <label class="filter-label" :for="`gf-${field.key}`">{{ field.label }}</label>
            <input
              :id="`gf-${field.key}`"
              v-model="filters[field.key]"
              type="search"
              maxlength="200"
              class="form-input"
              :placeholder="field.placeholder"
            />
          </div>
          <div>
            <label class="filter-label" for="gf-start">Sent from</label>
            <input id="gf-start" v-model="filters.date_start" type="date" class="form-input" />
          </div>
          <div>
            <label class="filter-label" for="gf-end">Sent through</label>
            <input id="gf-end" v-model="filters.date_end" type="date" class="form-input" />
          </div>
          <div>
            <label class="filter-label" for="gf-label">Label</label>
            <select id="gf-label" v-model="filters.label_id" class="form-input">
              <option value="">Any label</option>
              <option v-for="label in labels" :key="label.id" :value="label.id">
                {{ label.name }}
              </option>
            </select>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="filter-label" for="gf-unread">Status</label>
              <select id="gf-unread" v-model="filters.unread" class="form-input">
                <option value="">Any</option>
                <option value="1">Unread</option>
                <option value="0">Read</option>
              </select>
            </div>
            <div>
              <label class="filter-label" for="gf-files">Attachments</label>
              <select id="gf-files" v-model="filters.has_attachments" class="form-input">
                <option value="">Any</option>
                <option value="1">With</option>
                <option value="0">Without</option>
              </select>
            </div>
          </div>
        </div>
        <div class="mt-4 flex gap-2">
          <button type="submit" class="btn bg-primary-500 text-white hover:bg-primary-600">
            Search
          </button>
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="clearFilters"
          >
            Clear
          </button>
        </div>
      </div>
    </form>

    <!-- Toolbar -->
    <div class="card sticky top-0 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <label class="flex items-center gap-2">
        <input
          type="checkbox"
          class="h-4 w-4"
          :checked="allSelected"
          :indeterminate="selectedIds.length > 0 && !allSelected"
          :disabled="!messages.length"
          @change="toggleAll"
        />
        Select page
      </label>
      <button
        v-if="selectedIds.length"
        type="button"
        class="rounded-lg bg-red-500 px-3 py-1.5 text-white hover:bg-red-600"
        @click="askDelete(selectedIds)"
      >
        Delete {{ selectedIds.length }}
      </button>
      <span class="text-neutral-500 dark:text-neutral-400" role="status">
        {{ loading ? 'Loading…' : rangeLabel }}
      </span>
      <div class="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
        <div class="flex min-w-0 flex-1 gap-2 lg:hidden">
          <select
            v-model="list.sort"
            class="form-input min-w-0"
            aria-label="Sort by"
            @change="load(1)"
          >
            <option v-for="option in SORT_OPTIONS" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
          <button
            type="button"
            class="shrink-0 rounded-lg border border-neutral-300 px-3 dark:border-neutral-600"
            :aria-label="list.dir === 'asc' ? 'Sorted ascending' : 'Sorted descending'"
            @click="sortBy(list.sort)"
          >
            <i class="ph" :class="list.dir === 'asc' ? 'ph-sort-ascending' : 'ph-sort-descending'"></i>
          </button>
        </div>
        <select
          v-model.number="list.per_page"
          class="form-input !w-auto shrink-0 pr-8"
          aria-label="Emails per page"
          @change="load(1)"
        >
          <option v-for="size in PER_PAGE_OPTIONS" :key="size" :value="size">{{ size }} / page</option>
        </select>
      </div>
    </div>

    <p
      v-if="!loading && !messages.length && !error"
      class="card px-4 py-8 text-center text-sm text-neutral-500"
    >
      No emails match.
    </p>

    <!-- Cards, for phones and tablets -->
    <ul
      v-if="messages.length"
      class="space-y-3 lg:hidden"
      :class="{ 'opacity-60': loading }"
    >
      <li v-for="message in messages" :key="message.id" class="card p-4">
        <div class="flex gap-3">
          <input
            v-model="selectedIds"
            type="checkbox"
            class="mt-1 h-4 w-4 shrink-0"
            :value="message.id"
            :aria-label="`Select ${subjectOf(message)}`"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <span class="truncate text-sm" :class="{ 'font-semibold': message.is_unread }">
                {{ senderOf(message) }}
              </span>
              <span class="shrink-0 text-xs text-neutral-500">{{ formatDateTime(message.sent_at) }}</span>
            </div>
            <button
              type="button"
              class="mt-1 block w-full break-words text-left text-sm text-neutral-900 dark:text-white"
              :class="message.is_unread ? 'font-semibold' : 'font-medium'"
              @click="viewing = { message, mode: 'html' }"
            >
              {{ subjectOf(message) }}
            </button>
            <p class="mt-1 line-clamp-2 break-words text-xs text-neutral-500">{{ message.snippet }}</p>
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              <span v-for="name in message.labels" :key="name" class="label-chip">{{ name }}</span>
              <span class="text-xs text-neutral-500">
                <i v-if="message.has_attachments" class="ph ph-paperclip" title="Has attachments"></i>
                {{ formatSize(message.size_bytes) }}
              </span>
            </div>
          </div>
        </div>
        <div class="mt-3 grid grid-cols-4 gap-2">
          <button type="button" class="row-btn" @click="viewing = { message, mode: 'html' }">HTML</button>
          <button type="button" class="row-btn" @click="viewing = { message, mode: 'raw' }">Raw</button>
          <button type="button" class="row-btn" @click="editing = { id: message.id }">Edit</button>
          <button
            type="button"
            class="row-btn row-btn-danger"
            @click="askDelete([message.id], subjectOf(message))"
          >
            Delete
          </button>
        </div>
      </li>
    </ul>

    <!-- Table, for larger screens -->
    <div v-if="messages.length" class="card hidden overflow-hidden lg:block">
      <table class="w-full table-fixed text-left text-sm" :class="{ 'opacity-60': loading }">
        <colgroup>
          <col class="w-10" />
          <col class="w-[18%]" />
          <col />
          <col class="w-32 2xl:w-44" />
          <col class="w-20" />
          <col class="w-36 2xl:w-60" />
        </colgroup>
        <thead class="bg-neutral-50 text-neutral-600 dark:bg-dark-3 dark:text-neutral-300">
          <tr>
            <th class="px-3 py-2"><span class="sr-only">Select</span></th>
            <th
              v-for="column in COLUMNS"
              :key="column.sort"
              class="px-3 py-2 font-medium"
              :aria-sort="ariaSort(column.sort)"
            >
              <button type="button" class="flex items-center gap-1" @click="sortBy(column.sort)">
                {{ column.label }}
                <i
                  v-if="list.sort === column.sort"
                  class="ph"
                  :class="list.dir === 'asc' ? 'ph-arrow-up' : 'ph-arrow-down'"
                ></i>
              </button>
            </th>
            <th class="px-3 py-2 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="message in messages"
            :key="message.id"
            class="border-t border-neutral-100 align-top dark:border-neutral-700"
          >
            <td class="px-3 py-3">
              <input
                v-model="selectedIds"
                type="checkbox"
                class="h-4 w-4"
                :value="message.id"
                :aria-label="`Select ${subjectOf(message)}`"
              />
            </td>
            <td class="px-3 py-3" :title="message.from_email">
              <div class="truncate" :class="{ 'font-semibold': message.is_unread }">
                {{ senderOf(message) }}
              </div>
              <div v-if="message.from_name" class="truncate text-xs text-neutral-500">
                {{ message.from_email }}
              </div>
            </td>
            <td class="px-3 py-3">
              <button
                type="button"
                class="line-clamp-2 w-full break-words text-left text-neutral-900 hover:underline dark:text-white"
                :class="{ 'font-semibold': message.is_unread }"
                @click="viewing = { message, mode: 'html' }"
              >
                {{ subjectOf(message) }}
              </button>
              <div class="truncate text-xs text-neutral-500">{{ message.snippet }}</div>
              <div class="mt-1 flex flex-wrap gap-1">
                <span v-for="name in message.labels" :key="name" class="label-chip">{{ name }}</span>
              </div>
            </td>
            <td class="px-3 py-3 text-neutral-600 dark:text-neutral-300">
              {{ formatDateTime(message.sent_at) }}
            </td>
            <td class="whitespace-nowrap px-3 py-3 text-neutral-600 dark:text-neutral-300">
              {{ formatSize(message.size_bytes) }}
              <i v-if="message.has_attachments" class="ph ph-paperclip" title="Has attachments"></i>
            </td>
            <td class="px-3 py-3">
              <div class="grid grid-cols-2 gap-1.5 2xl:flex 2xl:justify-end">
                <button type="button" class="row-btn" @click="viewing = { message, mode: 'html' }">
                  HTML
                </button>
                <button type="button" class="row-btn" @click="viewing = { message, mode: 'raw' }">
                  Raw
                </button>
                <button type="button" class="row-btn" @click="editing = { id: message.id }">Edit</button>
                <button
                  type="button"
                  class="row-btn row-btn-danger"
                  @click="askDelete([message.id], subjectOf(message))"
                >
                  Delete
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Pagination -->
    <nav
      v-if="meta.last_page > 1"
      class="flex items-center justify-center gap-2 text-sm"
      aria-label="Pages"
    >
      <button
        type="button"
        class="page-btn"
        aria-label="First page"
        :disabled="loading || meta.page <= 1"
        @click="load(1)"
      >
        <i class="ph ph-caret-double-left"></i>
      </button>
      <button
        type="button"
        class="page-btn"
        aria-label="Previous page"
        :disabled="loading || meta.page <= 1"
        @click="load(meta.page - 1)"
      >
        <i class="ph ph-caret-left"></i>
      </button>
      <label class="flex items-center gap-2 whitespace-nowrap">
        Page
        <input
          type="number"
          min="1"
          :max="meta.last_page"
          :value="meta.page"
          class="form-input !w-20 text-center"
          @change="jumpToPage"
        />
        of {{ meta.last_page.toLocaleString() }}
      </label>
      <button
        type="button"
        class="page-btn"
        aria-label="Next page"
        :disabled="loading || meta.page >= meta.last_page"
        @click="load(meta.page + 1)"
      >
        <i class="ph ph-caret-right"></i>
      </button>
      <button
        type="button"
        class="page-btn"
        aria-label="Last page"
        :disabled="loading || meta.page >= meta.last_page"
        @click="load(meta.last_page)"
      >
        <i class="ph ph-caret-double-right"></i>
      </button>
    </nav>

    <GmailMessageViewer
      v-if="viewing"
      :message-id="viewing.message.id"
      :title="subjectOf(viewing.message)"
      :initial-mode="viewing.mode"
      @close="viewing = null"
    />

    <GmailMessageForm
      v-if="editing"
      :message-id="editing.id"
      :label-names="labels.map((label) => label.name)"
      @close="editing = null"
      @saved="onSaved"
    />

    <GmailModal
      v-if="pendingDelete"
      :title="pendingDelete.ids.length === 1 ? 'Delete this email?' : `Delete ${pendingDelete.ids.length} emails?`"
      @close="pendingDelete = null"
    >
      <div class="space-y-3 px-5 py-4 text-sm text-neutral-600 dark:text-neutral-300">
        <p v-if="pendingDelete.subject" class="line-clamp-3 break-words font-medium">
          {{ pendingDelete.subject }}
        </p>
        <p>This permanently removes {{ pendingDelete.ids.length === 1 ? 'it' : 'them' }} from the backup and can't be undone.</p>
        <p v-if="deleteError" class="text-danger-700 dark:text-danger-300" role="alert">
          {{ deleteError }}
        </p>
      </div>
      <div class="flex justify-end gap-2 px-5 pb-5">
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
          :disabled="deleting"
          @click="confirmDelete"
        >
          {{ deleting ? 'Deleting…' : 'Delete' }}
        </button>
      </div>
    </GmailModal>
  </div>
</template>

<style scoped>
.filter-label {
  @apply mb-1 block text-sm text-neutral-600 dark:text-neutral-400;
}
.label-chip {
  @apply rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600 dark:bg-dark-3 dark:text-neutral-300;
}
.row-btn {
  @apply rounded-lg border border-neutral-300 px-2 py-1.5 text-xs hover:bg-neutral-50 dark:border-neutral-600 dark:hover:bg-dark-3;
}
.row-btn-danger {
  @apply border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20;
}
.page-btn {
  @apply inline-flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-300 bg-white disabled:opacity-40 dark:border-neutral-600 dark:bg-dark-2;
}
</style>
