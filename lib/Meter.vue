<script setup lang="ts">
import { computed } from "vue";
// Purely visual: the number it stands for is always written next to it.
const props = defineProps<{ value: number; max: number; blocked?: boolean }>();
const share = computed(() => Math.min(1, Math.max(0, props.value / (props.max || 1))));
</script>
<template>
  <span class="meter" :class="{ blocked }" aria-hidden="true"
    ><i v-if="!blocked" :style="{ '--share': share }"
  /></span>
</template>
