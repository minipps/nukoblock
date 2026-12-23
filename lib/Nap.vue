<script setup lang="ts">
import { computed } from "vue";
import { addDays, day, dayDate, napping, type Settings } from "./model";
const settings = defineModel<Settings>({ required: true });
const emit = defineEmits<{ save: [] }>();
const asleep = computed(() => napping(settings.value));
const planned = computed(() => !!settings.value.nap && settings.value.nap.from > day());
// Naps start tomorrow at the earliest: today's rules stay as they are.
const choices = computed(() => {
  const saturday = (6 - dayDate().getDay() + 7) % 7;
  return {
    tomorrow: { from: addDays(1), to: addDays(1) },
    // On a Saturday, what is left of this weekend is Sunday.
    "the weekend": { from: addDays(saturday || 1), to: addDays(saturday + 1) },
    "a week": { from: addDays(1), to: addDays(7) },
  };
});
function name(key: string) {
  const [y = 0, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}
function nap(choice?: { from: string; to: string }) {
  settings.value.nap = choice;
  emit("save");
}
</script>
<template>
  <div v-if="settings.nap && (asleep || planned)" class="row">
    <span class="grow">
      {{ asleep ? "zZz… napping" : `nap planned from ${name(settings.nap.from)}` }}
      until the end of {{ name(settings.nap.to) }}.
    </span>
    <button @click="nap()">{{ asleep ? "wake up now" : "cancel" }}</button>
  </div>
  <template v-else>
    <p class="dim">
      need a break from the rules? nothing is paused, blocked or hidden during a nap, and time still
      counts. the cat wakes up by itself. naps start tomorrow at the earliest.
    </p>
    <div class="row buttons">
      <button v-for="(choice, label) in choices" :key="label" @click="nap(choice)">
        nap {{ label === "a week" ? "for a week" : label }}
      </button>
    </div>
  </template>
</template>
