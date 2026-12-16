<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ToggleSwitch from '@/components/ToggleSwitch.vue'
import { scrollToElement, waitForLayout } from '@/utils/scrollToElement'
import {
  DAYS_BACK_STEP,
  WEEKDAY_SHORT,
  badgeStyle,
  formatLongDate,
  relativeDays,
  todayYmd,
} from '@/utils/lastTime'
import {
  ITEM_COLORS,
  WHEN_SHOULD_STORAGE_KEY,
  buildWhenShouldWeeks,
  clearWhenShould,
  createId,
  exportWhenShould,
  loadWhenShould,
  nextColor,
  parseWhenShouldImport,
  placeEntry,
  placeItem,
  saveWhenShould,
  whenShouldRange,
} from '@/utils/whenShould'

const saved = loadWhenShould()
const items = ref(saved.items)
const entries = ref(saved.entries)
const daysBack = ref(0) // negative = later than the default window
const today = ref(todayYmd())
const error = ref('')
const calendarEl = ref(null)

const itemsById = computed(() => new Map(items.value.map((item) => [item.id, item])))
const range = computed(() => whenShouldRange(daysBack.value, today.value))
const weeks = computed(() =>
  buildWhenShouldWeeks(range.value, items.value, entries.value, today.value)
)
const rangeLabel = computed(
  () => `${formatLongDate(range.value.start)} – ${formatLongDate(range.value.end)}`
)

/* ---------- data ---------- */

function persist() {
  error.value = saveWhenShould({ items: items.value, entries: entries.value })
    ? ''
    : "Could not save to this browser's storage. Changes will be lost when you leave this page."
}

/** Pick up changes made in another tab so this one doesn't overwrite them. */
function onStorage(event) {
  if (event.key !== null && event.key !== WHEN_SHOULD_STORAGE_KEY) return
  const latest = loadWhenShould()
  items.value = latest.items
  entries.value = latest.entries
  if (itemForm.value.id && !itemsById.value.has(itemForm.value.id)) resetItemForm()
}

/** An item's entries, earliest first. */
function entriesFor(itemId) {
  return entries.value
    .filter((e) => e.item_id === itemId)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/* ---------- calendar navigation ---------- */

async function scrollToToday() {
  await nextTick()
  await waitForLayout()
  scrollToElement(calendarEl.value?.querySelector('[data-today="true"]'))
}

function goEarlier() {
  daysBack.value += DAYS_BACK_STEP
}

function goLater() {
  daysBack.value -= DAYS_BACK_STEP
}

function goToday() {
  today.value = todayYmd()
  daysBack.value = 0
  closeSearch()
  scrollToToday()
}

/* ---------- todo items ---------- */

const suggestedColor = computed(() => nextColor(items.value))

function blankItem() {
  return { id: null, title: '', color: suggestedColor.value, is_recurring: false, position: '' }
}

const itemForm = ref(blankItem())
const itemError = ref('')
const colorPicked = ref(false) // the user chose a color, so stop suggesting one
const titleInput = ref(null)
const pendingItemDelete = ref(null)

watch(suggestedColor, (color) => {
  if (!itemForm.value.id && !colorPicked.value) itemForm.value.color = color
})

// Keep the form's position right when the list changes while an item is being edited.
watch(
  () => items.value.findIndex((item) => item.id === itemForm.value.id),
  (index) => {
    if (index >= 0) itemForm.value.position = index + 1
  }
)

function moveItem(item, position) {
  items.value = placeItem(items.value, item, position)
  persist()
}

function pickColor(hex) {
  itemForm.value.color = hex
  colorPicked.value = true
}

/** A recurring item on several days can't become non-recurring, which allows only one. */
function isRecurringLocked(item) {
  return Boolean(itemsById.value.get(item.id)?.is_recurring) && entriesFor(item.id).length > 1
}

function lockedReason(item) {
  return isRecurringLocked(item)
    ? 'This item is on more than one day. Remove the extra days to turn recurring off.'
    : undefined
}

function scheduledLabel(item) {
  const list = entriesFor(item.id)
  if (!list.length) return 'Not scheduled'
  return list.length === 1 ? formatLongDate(list[0].date) : `${list.length} days`
}

function resetItemForm() {
  itemForm.value = blankItem()
  colorPicked.value = false
  itemError.value = ''
}

function editItem(item) {
  itemForm.value = { ...item, position: items.value.indexOf(item) + 1 }
  itemError.value = ''
  titleInput.value?.focus()
}

function saveItem() {
  const { position, ...form } = itemForm.value
  const title = form.title.trim()
  if (!title) {
    itemError.value = 'Enter a name for the item.'
    return
  }
  const isDuplicate = items.value.some(
    (item) => item.id !== form.id && item.title.toLowerCase() === title.toLowerCase()
  )
  if (isDuplicate) {
    itemError.value = `You already have an item called ${title}.`
    return
  }
  const item = {
    ...form,
    id: form.id || createId(),
    title,
    // Days may have been added since the form was opened.
    is_recurring: form.is_recurring || isRecurringLocked(form),
  }
  items.value = placeItem(items.value, item, position)
  persist()
  resetItemForm()
}

function setRecurring(item, value) {
  if (isRecurringLocked(item)) return
  items.value = items.value.map((existing) =>
    existing.id === item.id ? { ...existing, is_recurring: value } : existing
  )
  if (itemForm.value.id === item.id) itemForm.value.is_recurring = value
  persist()
}

function confirmItemDelete() {
  const { id } = pendingItemDelete.value
  items.value = items.value.filter((item) => item.id !== id)
  entries.value = entries.value.filter((e) => e.item_id !== id)
  pendingItemDelete.value = null
  if (itemForm.value.id === id) resetItemForm()
  persist()
}

/* ---------- export / import ---------- */

const showTransferModal = ref(false)
const exportEl = ref(null)
const copied = ref(false)
const importText = ref('')
const importError = ref('')
const exportText = computed(() =>
  exportWhenShould({ items: items.value, entries: entries.value })
)

function openTransfer() {
  copied.value = false
  importText.value = ''
  importError.value = ''
  showTransferModal.value = true
}

async function copyExport() {
  try {
    await navigator.clipboard.writeText(exportText.value)
    copied.value = true
  } catch {
    // The clipboard API needs HTTPS and permission; copying the selected text doesn't.
    exportEl.value?.select()
    copied.value = document.execCommand('copy')
  }
}

function downloadExport() {
  const url = URL.createObjectURL(new Blob([exportText.value], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `when-should-i-${todayYmd()}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function runImport() {
  let imported
  try {
    imported = parseWhenShouldImport(importText.value)
  } catch (err) {
    importError.value = err.message
    return
  }
  items.value = imported.items
  entries.value = imported.entries
  showTransferModal.value = false
  closeSearch()
  resetItemForm()
  persist()
}

/* ---------- clear everything ---------- */

const confirmingClear = ref(false)

function clearAll() {
  confirmingClear.value = false
  if (!clearWhenShould()) {
    error.value = "Could not clear this browser's storage."
    return
  }
  items.value = []
  entries.value = []
  daysBack.value = 0
  error.value = ''
  closeSearch()
  resetItemForm()
}

/* ---------- add entry ---------- */

const showAddModal = ref(false)
const addForm = ref({ item_id: '', date: '' })
const addError = ref('')

function openAdd(date = todayYmd()) {
  addForm.value = { item_id: '', date }
  addError.value = ''
  showAddModal.value = true
}

function closeAdd() {
  showAddModal.value = false
}

const selectedAddItem = computed(() => itemsById.value.get(addForm.value.item_id))

/** Days a non-recurring item will leave when saved. */
const movedFrom = computed(() => {
  const item = selectedAddItem.value
  if (!item || item.is_recurring) return []
  return entriesFor(item.id).filter((e) => e.date !== addForm.value.date)
})

function saveAdd() {
  const item = selectedAddItem.value
  const { date } = addForm.value
  if (!item || !date) {
    addError.value = 'Choose an item and a date.'
    return
  }
  if (item.is_recurring && entriesFor(item.id).some((e) => e.date === date)) {
    addError.value = `${item.title} is already on ${formatLongDate(date)}.`
    return
  }
  entries.value = placeEntry(entries.value, item, date)
  showAddModal.value = false
  persist()
}

/* ---------- drag an entry to another day ---------- */

const dragged = ref(null) // the entry being dragged
const dropDate = ref('') // the day it is over

/** Not its own day, and not a day the item is already on. */
function canDrop(date) {
  return (
    Boolean(dragged.value) &&
    !entries.value.some((e) => e.item_id === dragged.value.item_id && e.date === date)
  )
}

function onDragStart(event, entry) {
  dragged.value = entry
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', entry.title) // Firefox won't drag without data
}

function onDragOver(event, date) {
  if (!canDrop(date)) {
    dropDate.value = ''
    return
  }
  event.preventDefault() // marks the day as a valid drop target
  event.dataTransfer.dropEffect = 'move'
  dropDate.value = date
}

function onDrop(date) {
  if (canDrop(date)) {
    const { id } = dragged.value
    entries.value = entries.value.map((e) => (e.id === id ? { ...e, date } : e))
    persist()
  }
  endDrag()
}

function endDrag() {
  dragged.value = null
  dropDate.value = ''
}

/* ---------- remove entry ---------- */

const pendingDelete = ref(null)

function askDelete(entry, date) {
  pendingDelete.value = { id: entry.id, title: entry.title, date }
}

function confirmDelete() {
  entries.value = entries.value.filter((e) => e.id !== pendingDelete.value.id)
  pendingDelete.value = null
  persist()
}

/* ---------- search ---------- */

const showSearchModal = ref(false)
const searchItemId = ref('')
const searchedId = ref('')

const search = computed(() => {
  const item = itemsById.value.get(searchedId.value)
  return item ? { item, history: entriesFor(item.id) } : null
})

function openSearch() {
  searchItemId.value = search.value?.item.id ?? ''
  showSearchModal.value = true
}

function submitSearch() {
  if (!searchItemId.value) return
  searchedId.value = searchItemId.value
  showSearchModal.value = false
}

function closeSearch() {
  searchedId.value = ''
}

const nextEntry = computed(
  () => search.value?.history.find((row) => row.date >= today.value) || null
)

/* ---------- init ---------- */

onMounted(() => window.addEventListener('storage', onStorage))
onBeforeUnmount(() => window.removeEventListener('storage', onStorage))
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center gap-3">
      <span
        class="flex h-11 w-11 items-center justify-center rounded-lg bg-primary-50 text-2xl text-primary-600 dark:bg-primary-900/30 dark:text-primary-300"
        aria-hidden="true"
      >
        <i class="ph ph-calendar-check"></i>
      </span>
      <div>
        <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">When Should I?</h1>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Click a day to schedule something. Drag an entry to another day to move it,
          or click it to remove it.
        </p>
      </div>
    </div>

    <div
      v-if="error"
      class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
    >
      {{ error }}
    </div>

    <!-- Todo items -->
    <div class="card space-y-4 p-4">
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-lg font-semibold text-gray-900 dark:text-white">Todo Items</h2>
        <div class="flex gap-2">
          <button
            type="button"
            class="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-600"
            @click="openTransfer"
          >
            Export / Import
          </button>
          <button
            v-if="items.length"
            type="button"
            class="rounded-lg border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
            @click="confirmingClear = true"
          >
            Clear
          </button>
        </div>
      </div>
      <form class="flex flex-wrap items-end gap-4" novalidate @submit.prevent="saveItem">
        <div class="min-w-[12rem] flex-1">
          <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ws-title">
            {{ itemForm.id ? 'Edit item' : 'New item' }}
          </label>
          <input
            id="ws-title"
            ref="titleInput"
            v-model="itemForm.title"
            type="text"
            class="form-input w-full"
            placeholder="Change the air filter"
          />
        </div>
        <div>
          <span class="mb-1 block text-sm text-gray-600 dark:text-gray-400">Color</span>
          <div class="flex h-[2.375rem] items-center gap-2" role="group" aria-label="Color">
            <button
              v-for="color in ITEM_COLORS"
              :key="color.hex"
              type="button"
              class="flex h-7 w-7 items-center justify-center rounded-full border border-black/10 dark:border-white/30"
              :class="{
                'ring-2 ring-gray-900 ring-offset-2 dark:ring-white dark:ring-offset-dark-2':
                  itemForm.color === color.hex,
              }"
              :style="badgeStyle(color.hex)"
              :title="color.name"
              :aria-label="color.name"
              :aria-pressed="itemForm.color === color.hex"
              @click="pickColor(color.hex)"
            >
              <i v-if="itemForm.color === color.hex" class="ph ph-check" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        <div>
          <span class="mb-1 block text-sm text-gray-600 dark:text-gray-400">Recurring</span>
          <div class="flex h-[2.375rem] items-center" :title="lockedReason(itemForm)">
            <ToggleSwitch
              v-model="itemForm.is_recurring"
              label="Recurring"
              :disabled="isRecurringLocked(itemForm)"
            />
          </div>
        </div>
        <div class="w-24">
          <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ws-position">
            Sort order
          </label>
          <input
            id="ws-position"
            v-model="itemForm.position"
            type="number"
            min="1"
            :max="itemForm.id ? items.length : items.length + 1"
            step="1"
            class="form-input w-full"
            placeholder="Last"
          />
        </div>
        <div class="flex gap-2">
          <button type="submit" class="btn bg-primary-500 py-2 text-white hover:bg-primary-600">
            {{ itemForm.id ? 'Save' : 'Add' }}
          </button>
          <button
            v-if="itemForm.id"
            type="button"
            class="btn bg-gray-200 py-2 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="resetItemForm"
          >
            Cancel
          </button>
        </div>
      </form>
      <p v-if="itemError" class="text-sm text-red-700 dark:text-red-300">{{ itemError }}</p>

      <p v-if="!items.length" class="text-sm text-gray-500 dark:text-gray-400">
        No todo items yet. Add one above, then click a day to schedule it.
      </p>
      <div
        v-else
        class="max-h-80 overflow-auto rounded-lg border border-gray-200 dark:border-gray-700"
      >
        <table class="min-w-full text-left text-sm">
          <thead class="bg-neutral-50 text-neutral-600 dark:bg-dark-3 dark:text-neutral-300">
            <tr>
              <th class="px-3 py-2 font-medium">Order</th>
              <th class="px-3 py-2 font-medium">Item</th>
              <th class="px-3 py-2 font-medium">Recurring</th>
              <th class="px-3 py-2 font-medium">Scheduled</th>
              <th class="px-3 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(item, index) in items"
              :key="item.id"
              class="border-t border-gray-100 dark:border-gray-700"
            >
              <td class="whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-300">
                <span class="inline-block w-6">{{ index + 1 }}</span>
                <button
                  type="button"
                  class="rounded-lg border border-neutral-300 px-2 py-1.5 text-xs disabled:opacity-30 dark:border-neutral-600"
                  :disabled="index === 0"
                  :aria-label="`Move ${item.title} up`"
                  title="Move up"
                  @click="moveItem(item, index)"
                >
                  <i class="ph ph-arrow-up" aria-hidden="true"></i>
                </button>
                <button
                  type="button"
                  class="ml-1 rounded-lg border border-neutral-300 px-2 py-1.5 text-xs disabled:opacity-30 dark:border-neutral-600"
                  :disabled="index === items.length - 1"
                  :aria-label="`Move ${item.title} down`"
                  title="Move down"
                  @click="moveItem(item, index + 2)"
                >
                  <i class="ph ph-arrow-down" aria-hidden="true"></i>
                </button>
              </td>
              <td class="min-w-[9rem] px-3 py-2">
                <span
                  class="inline-block rounded px-2 py-1 text-xs font-bold [overflow-wrap:anywhere]"
                  :style="badgeStyle(item.color)"
                >
                  {{ item.title }}
                </span>
              </td>
              <td class="px-3 py-2" :title="lockedReason(item)">
                <ToggleSwitch
                  :model-value="item.is_recurring"
                  :label="`${item.title} is recurring`"
                  :disabled="isRecurringLocked(item)"
                  @update:model-value="setRecurring(item, $event)"
                />
              </td>
              <td class="whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-300">
                {{ scheduledLabel(item) }}
              </td>
              <td class="whitespace-nowrap px-3 py-2 text-right">
                <button
                  type="button"
                  class="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-600"
                  @click="editItem(item)"
                >
                  Edit
                </button>
                <button
                  type="button"
                  class="ml-2 rounded-lg border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/20"
                  @click="pendingItemDelete = item"
                >
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Toolbar -->
    <div
      class="sticky top-0 z-30 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur dark:border-gray-700 dark:bg-gray-900/95"
    >
      <button type="button" class="btn bg-primary-500 text-white hover:bg-primary-600" @click="openAdd()">
        Add to Calendar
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
      <span class="ml-auto text-xs text-gray-500 dark:text-gray-400">{{ rangeLabel }}</span>
    </div>

    <!-- Search results -->
    <div v-if="search" class="card space-y-4 p-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="rounded px-2 py-1 text-sm font-bold" :style="badgeStyle(search.item.color)">
          {{ search.item.title }}
        </span>
        <span v-if="nextEntry" class="text-sm text-gray-700 dark:text-gray-300">
          Next time: <strong>{{ formatLongDate(nextEntry.date) }}</strong>
          ({{ relativeDays(nextEntry.date, today) }})
        </span>
        <span v-else class="text-sm italic text-gray-500">Nothing coming up.</span>
        <button
          type="button"
          class="btn ml-auto bg-gray-200 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200"
          @click="closeSearch"
        >
          Close search
        </button>
      </div>
      <ul
        v-if="search.history.length"
        class="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-700 dark:border-gray-700"
      >
        <li
          v-for="row in search.history"
          :key="row.id"
          class="flex items-center justify-between px-3 py-2 text-sm"
        >
          <span class="text-gray-900 dark:text-white">{{ formatLongDate(row.date) }}</span>
          <span class="text-gray-500 dark:text-gray-400">{{ relativeDays(row.date, today) }}</span>
        </li>
      </ul>
    </div>

    <!-- Calendar: 7 columns on desktop; on phones each week wraps Sun–Wed / Thu–Sat -->
    <div ref="calendarEl" class="space-y-2">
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
            class="min-h-[8.5rem] cursor-pointer rounded-md border p-1.5 text-left text-xs transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
            :class="[
              day.is_today
                ? 'border-primary-500 ring-2 ring-primary-500/40'
                : 'border-gray-200 dark:border-gray-700',
              day.day_of_week <= 3
                ? 'bg-orange-50 md:bg-white dark:bg-gray-900 md:dark:bg-gray-900'
                : 'bg-yellow-50 md:bg-white dark:bg-gray-900 md:dark:bg-gray-900',
              { 'outline-dashed outline-2 outline-primary-500': dropDate === day.date },
            ]"
            :aria-label="`Schedule something on ${formatLongDate(day.date)}`"
            @click="openAdd(day.date)"
            @keydown.enter.self.prevent="openAdd(day.date)"
            @dragover="onDragOver($event, day.date)"
            @drop.prevent="onDrop(day.date)"
          >
            <div class="mb-1 flex items-baseline gap-1">
              <span v-if="day.month_label" class="font-bold text-primary-600 dark:text-primary-400">
                {{ day.month_label }}
              </span>
              <span class="font-semibold text-gray-600 dark:text-gray-300">
                {{ WEEKDAY_SHORT[day.day_of_week] }} {{ day.day_of_month }}
              </span>
            </div>
            <!-- A div because Firefox doesn't drag buttons -->
            <div
              v-for="entry in day.items"
              :key="entry.id"
              role="button"
              tabindex="0"
              draggable="true"
              class="mb-1 w-full cursor-grab break-words rounded px-1.5 py-0.5 text-left text-[0.7rem] font-bold leading-tight hover:opacity-80 [overflow-wrap:anywhere]"
              :class="{ 'opacity-40': dragged?.id === entry.id }"
              :style="badgeStyle(entry.color)"
              :title="`Remove ${entry.title} on ${formatLongDate(day.date)}`"
              @click.stop="askDelete(entry, day.date)"
              @keydown.enter.prevent="askDelete(entry, day.date)"
              @keydown.space.prevent="askDelete(entry, day.date)"
              @dragstart="onDragStart($event, entry)"
              @dragend="endDrag"
            >
              {{ entry.title }}
            </div>
          </div>
          <!-- Phone layout: blank cell after Saturday keeps Sun–Wed / Thu–Sat rows aligned -->
          <div v-if="day.day_of_week === 6" class="md:hidden" aria-hidden="true"></div>
        </template>
      </div>
    </div>

    <!-- Add entry modal -->
    <div
      v-if="showAddModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="closeAdd"
    >
      <div class="w-full max-w-lg rounded-lg bg-white shadow-xl dark:bg-gray-800">
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Schedule Item</h3>
        </div>
        <div class="space-y-4 px-6 py-4">
          <p
            v-if="addError"
            class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ addError }}
          </p>
          <p v-if="!items.length" class="text-sm text-gray-600 dark:text-gray-300">
            Add a todo item at the top of the page first.
          </p>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ws-item">Item</label>
            <select id="ws-item" v-model="addForm.item_id" class="form-input w-full">
              <option value="" disabled>Select an item…</option>
              <option v-for="item in items" :key="item.id" :value="item.id">{{ item.title }}</option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ws-date">Date</label>
            <input id="ws-date" v-model="addForm.date" type="date" class="form-input w-full" />
          </div>
          <p
            v-if="movedFrom.length"
            class="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300"
          >
            {{ selectedAddItem.title }} isn't recurring, so this moves it from
            {{ movedFrom.map((e) => formatLongDate(e.date)).join('; ') }}.
          </p>
        </div>
        <div class="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="closeAdd"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-primary-500 text-white hover:bg-primary-600"
            @click="saveAdd"
          >
            Save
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
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">When should I…</h3>
        </div>
        <div class="px-6 py-4">
          <label class="mb-1 block text-sm text-gray-600 dark:text-gray-400" for="ws-search">Item</label>
          <select id="ws-search" v-model="searchItemId" class="form-input w-full">
            <option value="" disabled>Select an item…</option>
            <option v-for="item in items" :key="item.id" :value="item.id">{{ item.title }}</option>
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
            :disabled="!searchItemId"
            @click="submitSearch"
          >
            Search
          </button>
        </div>
      </div>
    </div>

    <!-- Confirm remove modal -->
    <div
      v-if="pendingDelete"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="pendingDelete = null"
    >
      <div class="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Remove entry?</h3>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Remove {{ pendingDelete.title }} on {{ formatLongDate(pendingDelete.date) }}?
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
            class="btn bg-red-500 text-white hover:bg-red-600"
            @click="confirmDelete"
          >
            Remove
          </button>
        </div>
      </div>
    </div>

    <!-- Export / import modal -->
    <div
      v-if="showTransferModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="showTransferModal = false"
    >
      <div
        class="max-h-full w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-gray-800"
      >
        <div class="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Export / Import</h3>
        </div>
        <div class="space-y-6 px-6 py-4">
          <div v-if="items.length" class="space-y-2">
            <label class="block text-sm text-gray-600 dark:text-gray-400" for="ws-export">
              Export: your todo items and calendar
            </label>
            <textarea
              id="ws-export"
              ref="exportEl"
              :value="exportText"
              readonly
              rows="6"
              class="form-input w-full font-mono text-xs"
            ></textarea>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                class="btn bg-primary-500 py-2 text-white hover:bg-primary-600"
                @click="copyExport"
              >
                {{ copied ? 'Copied' : 'Copy to clipboard' }}
              </button>
              <button
                type="button"
                class="btn bg-gray-200 py-2 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
                @click="downloadExport"
              >
                Download JSON file
              </button>
            </div>
          </div>
          <form class="space-y-2" novalidate @submit.prevent="runImport">
            <label class="block text-sm text-gray-600 dark:text-gray-400" for="ws-import">
              Import: paste an export from another browser
            </label>
            <textarea
              id="ws-import"
              v-model="importText"
              rows="6"
              class="form-input w-full font-mono text-xs"
              spellcheck="false"
              @input="importError = ''"
            ></textarea>
            <p v-if="importError" class="text-sm text-red-700 dark:text-red-300">
              {{ importError }}
            </p>
            <p v-if="items.length" class="text-sm text-amber-800 dark:text-amber-300">
              Importing replaces every todo item and calendar entry in this browser.
            </p>
            <button
              type="submit"
              class="btn py-2 text-white disabled:opacity-60"
              :class="
                items.length ? 'bg-red-500 hover:bg-red-600' : 'bg-primary-500 hover:bg-primary-600'
              "
              :disabled="!importText.trim()"
            >
              {{ items.length ? 'Replace with import' : 'Import' }}
            </button>
          </form>
        </div>
        <div class="flex justify-end border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="showTransferModal = false"
          >
            Close
          </button>
        </div>
      </div>
    </div>

    <!-- Confirm clear modal -->
    <div
      v-if="confirmingClear"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="confirmingClear = false"
    >
      <div class="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Clear everything?</h3>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          This deletes every todo item and everything on this calendar. It can't be undone.
        </p>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="confirmingClear = false"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-red-500 text-white hover:bg-red-600"
            @click="clearAll"
          >
            Clear everything
          </button>
        </div>
      </div>
    </div>

    <!-- Confirm delete item modal -->
    <div
      v-if="pendingItemDelete"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="pendingItemDelete = null"
    >
      <div class="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Delete todo item?</h3>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Delete {{ pendingItemDelete.title }}?
          <template v-if="entriesFor(pendingItemDelete.id).length">
            This also removes it from every day on the calendar.
          </template>
        </p>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
            @click="pendingItemDelete = null"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn bg-red-500 text-white hover:bg-red-600"
            @click="confirmItemDelete"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
