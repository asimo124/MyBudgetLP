<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '@/api/client'
import GmailModal from '@/components/gmail/GmailModal.vue'
import {
  apiError,
  buildHtmlDocument,
  buildRawEmail,
  formatDateTime,
  formatSize,
  hasRemoteContent,
} from '@/utils/gmailBackup'

const props = defineProps({
  messageId: { type: Number, required: true },
  title: { type: String, required: true },
  initialMode: { type: String, default: 'html' },
})
const emit = defineEmits(['close'])

const MODES = [
  { value: 'html', label: 'HTML' },
  { value: 'raw', label: 'Raw' },
]

const mode = ref(props.initialMode)
const message = ref(null)
const error = ref('')
const showRemote = ref(false)
const copyStatus = ref('')

const htmlDocument = computed(() =>
  message.value?.body_html ? buildHtmlDocument(message.value.body_html, showRemote.value) : ''
)
const remoteBlocked = computed(
  () => !showRemote.value && !!message.value?.body_html && hasRemoteContent(message.value.body_html)
)
const raw = computed(() => (message.value ? buildRawEmail(message.value) : ''))

async function copyRaw() {
  try {
    await navigator.clipboard.writeText(raw.value)
    copyStatus.value = 'Copied'
  } catch {
    copyStatus.value = 'Copy failed'
  }
  setTimeout(() => (copyStatus.value = ''), 1500)
}

onMounted(async () => {
  try {
    const { data } = await api.get(`/api/gmail/messages/${props.messageId}`)
    message.value = data.data
  } catch (err) {
    error.value = apiError(err, 'Failed to load the email.')
  }
})
</script>

<template>
  <GmailModal :title="title" large @close="emit('close')">
    <div
      class="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-4 py-2 sm:px-5 dark:border-neutral-600"
    >
      <div class="flex overflow-hidden rounded-lg border border-neutral-300 dark:border-neutral-600">
        <button
          v-for="option in MODES"
          :key="option.value"
          type="button"
          class="px-4 py-1.5 text-sm"
          :class="
            mode === option.value
              ? 'bg-primary-500 text-white'
              : 'bg-white text-neutral-700 dark:bg-dark-2 dark:text-neutral-200'
          "
          :aria-pressed="mode === option.value"
          @click="mode = option.value"
        >
          {{ option.label }}
        </button>
      </div>
      <button
        v-if="mode === 'html' && remoteBlocked"
        type="button"
        class="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 dark:border-neutral-600 dark:text-neutral-200"
        title="Off by default, because loading them can tell the sender you opened the email"
        @click="showRemote = true"
      >
        Load remote images
      </button>
      <button
        v-if="mode === 'raw' && message"
        type="button"
        class="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 dark:border-neutral-600 dark:text-neutral-200"
        @click="copyRaw"
      >
        {{ copyStatus || 'Copy' }}
      </button>
    </div>

    <p v-if="error" class="p-5 text-sm text-danger-700 dark:text-danger-300">{{ error }}</p>
    <p v-else-if="!message" class="p-5 text-sm text-neutral-500">Loading…</p>

    <template v-else-if="mode === 'html'">
      <div
        class="max-h-[30%] shrink-0 space-y-0.5 overflow-y-auto break-words border-b border-neutral-200 px-4 py-2 text-sm text-neutral-600 sm:px-5 dark:border-neutral-600 dark:text-neutral-300"
      >
        <div><span class="font-medium">From:</span> {{ message.from || '—' }}</div>
        <div><span class="font-medium">To:</span> {{ message.to || '—' }}</div>
        <div v-if="message.cc"><span class="font-medium">Cc:</span> {{ message.cc }}</div>
        <div><span class="font-medium">Date:</span> {{ formatDateTime(message.sent_at) }}</div>
        <div v-if="message.attachments.length">
          <span class="font-medium">Attachments:</span>
          <span v-for="(file, index) in message.attachments" :key="file.id">
            {{ index ? ', ' : ' ' }}{{ file.filename || file.content_type }} ({{
              formatSize(file.size_bytes)
            }})
          </span>
        </div>
      </div>
      <!-- No allow-scripts and no allow-same-origin: email HTML is untrusted -->
      <iframe
        v-if="message.body_html"
        :srcdoc="htmlDocument"
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        referrerpolicy="no-referrer"
        title="Email content"
        class="min-h-0 w-full flex-1 border-0 bg-white sm:rounded-b-lg"
      ></iframe>
      <div v-else class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <p class="mb-3 text-xs text-neutral-500">
          {{ message.body_text ? 'This email has no HTML version, so this is its plain text.' : 'This email has no body.' }}
        </p>
        <div class="whitespace-pre-wrap break-words text-sm text-neutral-800 dark:text-neutral-200">{{ message.body_text }}</div>
      </div>
    </template>

    <div v-else class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      <pre
        class="m-0 whitespace-pre-wrap font-mono text-xs leading-relaxed text-neutral-800 [overflow-wrap:anywhere] dark:text-neutral-200"
        >{{ raw }}</pre
      >
    </div>
  </GmailModal>
</template>
