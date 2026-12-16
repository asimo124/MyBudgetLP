<script setup>
defineProps({
  modelValue: { type: Boolean, required: true },
  label: { type: String, required: true },
  disabled: { type: Boolean, default: false },
})
defineEmits(['update:modelValue'])
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    class="inline-flex items-center gap-2 text-sm text-gray-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-300"
    @click="$emit('update:modelValue', !modelValue)"
  >
    <span
      class="relative h-6 w-11 shrink-0 rounded-full transition-colors"
      :class="modelValue ? 'bg-primary-500' : 'bg-gray-300 dark:bg-gray-600'"
    >
      <span
        class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform"
        :class="{ 'translate-x-5': modelValue }"
      ></span>
    </span>
    <span class="w-6 text-left">{{ modelValue ? 'Yes' : 'No' }}</span>
  </button>
</template>
