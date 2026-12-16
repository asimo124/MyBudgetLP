<script setup>
import { onBeforeUnmount, onMounted } from 'vue'

defineProps({
  title: { type: String, required: true },
  /** Fills the screen on phones and most of it on larger screens. */
  large: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])

function onKeydown(event) {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  document.body.style.overflow = 'hidden'
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <Teleport to="body">
    <!-- Above the sidebar (1045) and its toggle (1050) -->
    <div
      class="fixed inset-0 z-[1060] flex items-center justify-center bg-black/50"
      :class="large ? 'sm:p-4' : 'p-4'"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      @mousedown.self="emit('close')"
    >
      <div
        class="flex w-full flex-col bg-white shadow-xl dark:bg-dark-2"
        :class="
          large
            ? 'h-[100dvh] sm:h-[90vh] sm:max-w-5xl sm:rounded-lg'
            : 'max-h-[90vh] max-w-md rounded-lg'
        "
      >
        <div
          class="flex items-start justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5 dark:border-neutral-600"
        >
          <h3
            class="line-clamp-2 min-w-0 break-words text-lg font-semibold text-neutral-900 dark:text-white"
          >
            {{ title }}
          </h3>
          <button
            type="button"
            class="-m-1 shrink-0 p-1 text-2xl leading-none text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            aria-label="Close"
            @click="emit('close')"
          >
            ×
          </button>
        </div>
        <slot />
      </div>
    </div>
  </Teleport>
</template>
