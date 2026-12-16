<script setup>
import { onMounted, reactive, ref } from 'vue'
import api from '@/api/client'
import GmailModal from '@/components/gmail/GmailModal.vue'
import { apiError, toDateTimeLocal } from '@/utils/gmailBackup'

const props = defineProps({
  /** Null when adding a new email. */
  messageId: { type: Number, default: null },
  labelNames: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'saved'])

const form = reactive({
  subject: '',
  from: '',
  to: '',
  cc: '',
  sent_at: toDateTimeLocal(),
  labels: [],
  body_text: '',
  body_html: '',
})
const newLabel = ref('')
const loading = ref(props.messageId !== null)
const loadFailed = ref(false)
const saving = ref(false)
const error = ref('')
let original = null

onMounted(async () => {
  if (props.messageId === null) return
  try {
    const { data } = await api.get(`/api/gmail/messages/${props.messageId}`)
    for (const key of Object.keys(form)) form[key] = data.data[key] ?? ''
    form.labels = [...data.data.labels]
    form.sent_at = data.data.sent_at ? toDateTimeLocal(data.data.sent_at) : ''
    original = JSON.parse(JSON.stringify(form))
  } catch (err) {
    loadFailed.value = true
    error.value = apiError(err, 'Failed to load the email.')
  } finally {
    loading.value = false
  }
})

function addLabel() {
  const name = newLabel.value.trim()
  if (name && !form.labels.includes(name)) form.labels.push(name)
  newLabel.value = ''
}

async function save() {
  addLabel()
  // Send only what changed, so untouched parts of the backup stay exactly as imported.
  const payload = Object.fromEntries(
    Object.entries(form).filter(
      ([key, value]) => !original || JSON.stringify(value) !== JSON.stringify(original[key])
    )
  )
  if (!Object.keys(payload).length) {
    emit('close')
    return
  }
  if (payload.sent_at) payload.sent_at = new Date(payload.sent_at).toISOString()

  saving.value = true
  error.value = ''
  try {
    if (props.messageId === null) await api.post('/api/gmail/messages', payload)
    else await api.put(`/api/gmail/messages/${props.messageId}`, payload)
    emit('saved')
  } catch (err) {
    error.value = apiError(err, 'Failed to save the email.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <GmailModal :title="messageId === null ? 'Add Email' : 'Edit Email'" large @close="emit('close')">
    <form class="flex min-h-0 flex-1 flex-col" novalidate @submit.prevent="save">
      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        <p
          v-if="error"
          class="rounded border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700 dark:border-danger-800 dark:bg-danger-900/30 dark:text-danger-200"
          role="alert"
        >
          {{ error }}
        </p>
        <p v-if="loading" class="text-sm text-neutral-500">Loading…</p>
        <template v-else-if="!loadFailed">
          <div>
            <label class="field-label" for="gm-subject">Subject</label>
            <input id="gm-subject" v-model="form.subject" type="text" class="form-input" />
          </div>
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label class="field-label" for="gm-from">From</label>
              <input
                id="gm-from"
                v-model="form.from"
                type="text"
                class="form-input"
                placeholder="Jane Doe <jane@example.com>"
              />
            </div>
            <div>
              <label class="field-label" for="gm-date">Date</label>
              <input id="gm-date" v-model="form.sent_at" type="datetime-local" class="form-input" />
            </div>
            <div>
              <label class="field-label" for="gm-to">To (separate with commas)</label>
              <input id="gm-to" v-model="form.to" type="text" class="form-input" />
            </div>
            <div>
              <label class="field-label" for="gm-cc">Cc (separate with commas)</label>
              <input id="gm-cc" v-model="form.cc" type="text" class="form-input" />
            </div>
          </div>
          <div>
            <label class="field-label" for="gm-label">Labels</label>
            <div v-if="form.labels.length" class="mb-2 flex flex-wrap gap-2">
              <span
                v-for="name in form.labels"
                :key="name"
                class="inline-flex items-center gap-1 rounded-full bg-primary-50 px-3 py-1 text-xs text-primary-800 dark:bg-dark-3 dark:text-primary-200"
              >
                {{ name }}
                <button
                  type="button"
                  class="px-1 text-base leading-none"
                  :aria-label="`Remove label ${name}`"
                  @click="form.labels = form.labels.filter((label) => label !== name)"
                >
                  ×
                </button>
              </span>
            </div>
            <div class="flex gap-2">
              <input
                id="gm-label"
                v-model="newLabel"
                type="text"
                list="gm-label-options"
                class="form-input"
                placeholder="Add a label"
                @keydown.enter.prevent="addLabel"
              />
              <button
                type="button"
                class="shrink-0 rounded-lg border border-neutral-300 px-4 text-sm dark:border-neutral-600"
                @click="addLabel"
              >
                Add
              </button>
            </div>
            <datalist id="gm-label-options">
              <option v-for="name in labelNames" :key="name" :value="name"></option>
            </datalist>
          </div>
          <div>
            <label class="field-label" for="gm-html">HTML body</label>
            <textarea
              id="gm-html"
              v-model="form.body_html"
              rows="8"
              class="form-input font-mono"
              spellcheck="false"
            ></textarea>
          </div>
          <div>
            <label class="field-label" for="gm-text">Plain text body</label>
            <textarea id="gm-text" v-model="form.body_text" rows="6" class="form-input"></textarea>
          </div>
        </template>
      </div>
      <div
        class="flex justify-end gap-2 border-t border-neutral-200 px-4 py-3 sm:px-5 dark:border-neutral-600"
      >
        <button
          type="button"
          class="btn bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          class="btn bg-primary-500 text-white hover:bg-primary-600 disabled:opacity-60"
          :disabled="saving || loading || loadFailed"
        >
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </form>
  </GmailModal>
</template>

<style scoped>
.field-label {
  @apply mb-1 block text-sm text-neutral-600 dark:text-neutral-300;
}
</style>
