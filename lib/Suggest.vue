<script setup lang="ts">
import { computed } from "vue";
import { suggest, trialDue, type Settings, type Site } from "./model";
const props = defineProps<{ usage: Record<string, Record<string, number>> }>();
const settings = defineModel<Settings>({ required: true });
const emit = defineEmits<{ save: [] }>();
const due = computed(() =>
  settings.value.sites
    .filter((site) => trialDue(site))
    .map((site) => ({ site, ...suggest(props.usage, site.id) })),
);
function answer(site: Site, minutes?: number) {
  delete site.trial;
  if (minutes) Object.assign(site.policy, { mode: "limit", minutes, pause: true });
  emit("save");
}
</script>
<template>
  <div v-for="{ site, average, minutes } in due" :key="site.id" class="suggest">
    <p>
      <strong>{{ site.targets.join(", ") }}</strong>: about {{ average }} min a day so far. how
      about {{ minutes }}?
    </p>
    <div class="row">
      <button class="primary" @click="answer(site, minutes)">{{ minutes }} min/day</button>
      <button @click="answer(site)">just keep counting</button>
    </div>
  </div>
</template>
