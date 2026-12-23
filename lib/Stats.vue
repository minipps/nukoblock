<script setup lang="ts">
import { computed, ref } from "vue";
import Meter from "./Meter.vue";
import { addDays, day, dayDate, feelings, KEEP_DAYS, type Entry, type Site } from "./model";
const props = defineProps<{
  usage: Record<string, Record<string, number>>;
  log: Entry[];
  sites: Site[];
}>();
defineEmits<{ clear: [] }>();
const period = ref(7);
const minutes = (ms: number) => Math.round(ms / 60000);
const spent = (date: string) => Object.values(props.usage[date] ?? {}).reduce((a, b) => a + b, 0);
const today = computed(() => props.usage[day()] ?? {});
const total = computed(() => spent(day()));
const history = computed(() =>
  Array.from({ length: period.value }, (_, i) => {
    const d = dayDate();
    d.setDate(d.getDate() - i);
    const date = addDays(-i);
    return {
      date,
      weekday: d.toLocaleDateString(undefined, { weekday: "short" }),
      ms: spent(date),
    };
  }),
);
const busiest = computed(() => history.value.toSorted((a, b) => b.ms - a.ms)[0]!);
const peak = computed(() => Math.max(60000, busiest.value.ms));
// The day under the pointer in the 30 and 90 day charts.
const pointed = ref<string>();
const shown = computed(() => history.value.find((h) => h.date === pointed.value));
const title = (h: { weekday: string; date: string }) => `${h.weekday} ${h.date.slice(5)}`;
// Full days only, so a morning doesn't look like a triumph.
const average = (from: number) =>
  Array.from({ length: 7 }, (_, i) => spent(addDays(-from - i))).reduce((a, b) => a + b, 0) / 7;
const weeks = computed(() => ({ last: average(1), before: average(8) }));
const recent = computed(() => {
  const from = addDays(1 - period.value);
  return props.log.filter((e) => day(new Date(e.t)) >= from);
});
const count = (kind: Entry["kind"], entries = recent.value) =>
  entries.filter((e) => e.kind === kind).length;
const felt = computed(() =>
  Object.keys(feelings)
    .map((name) => {
      const entries = recent.value.filter((e) => e.feeling === name);
      return { name, all: entries.length, left: count("leave", entries) };
    })
    .filter((f) => f.all)
    .toSorted((a, b) => b.all - a.all),
);
const most = computed(() => Math.max(...felt.value.map((f) => f.all)));
const words = computed(() =>
  recent.value
    .filter((e) => e.feeling && !Object.hasOwn(feelings, e.feeling))
    .toReversed()
    .slice(0, 8),
);
const times = (n: number) => (n === 1 ? "once" : `${n} times`);
</script>
<template>
  <section class="panel">
    <h2>statistics</h2>
    <fieldset class="field">
      <legend>period</legend>
      <div class="row">
        <label v-for="n in [7, 30, KEEP_DAYS]" :key="n" class="tick">
          <input v-model="period" type="radio" name="period" :value="n" /><span>{{ n }} days</span>
        </label>
      </div>
    </fieldset>
    <p v-if="recent.length" class="lead">
      you walked away <strong>{{ times(count("leave")) }}</strong> and went in
      {{ times(count("visit")) }}.
      <span v-if="count('more')" class="dim">extra minutes: {{ times(count("more")) }}.</span>
    </p>
    <p v-if="weeks.before" class="dim">
      last 7 full days: {{ minutes(weeks.last) }} min a day. the 7 before that:
      {{ minutes(weeks.before) }}.
    </p>

    <h3>day by day</h3>
    <ol v-if="period === 7" class="chart">
      <li v-for="h in history" :key="h.date">
        <span class="dim">{{ title(h) }}</span>
        <Meter :value="h.ms" :max="peak" />
        <span class="value">{{ minutes(h.ms) }} min</span>
      </li>
    </ol>
    <template v-else>
      <p>
        <template v-if="shown">{{ title(shown) }}: {{ minutes(shown.ms) }} min</template>
        <span v-else class="dim">busiest: {{ title(busiest) }}, {{ minutes(busiest.ms) }} min</span>
      </p>
      <ol class="columns" @pointerleave="pointed = undefined">
        <li v-for="h in history.toReversed()" :key="h.date" @pointerenter="pointed = h.date">
          <i :style="{ '--share': h.ms / peak }"></i>
          <span class="sr-only">{{ title(h) }}: {{ minutes(h.ms) }} min</span>
        </li>
      </ol>
      <p class="axis dim" aria-hidden="true">
        <span>{{ history.at(-1)!.date.slice(5) }}</span><span>today</span>
      </p>
    </template>

    <h3>today by site</h3>
    <p v-if="!sites.length" class="dim">no sites yet.</p>
    <ul class="chart">
      <li v-for="site in sites" :key="site.id">
        <span class="name" :title="site.targets.join(', ')">{{ site.targets[0] }}</span>
        <Meter :value="today[site.id] ?? 0" :max="Math.max(60000, total)" />
        <span class="value">{{ minutes(today[site.id] ?? 0) }} min</span>
      </li>
    </ul>

    <template v-if="felt.length || words.length">
      <h3>how you felt at the door</h3>
      <ul v-if="felt.length" class="chart">
        <li v-for="f in felt" :key="f.name">
          <span>{{ f.name }}</span>
          <Meter :value="f.all" :max="most" />
          <span class="value"
            >{{ times(f.all) }}<span class="dim">, walked away {{ f.left || "0" }}</span></span
          >
        </li>
      </ul>
      <ul v-if="words.length" class="list">
        <li v-for="e in words" :key="e.t">
          <span class="dim">{{ day(new Date(e.t)).slice(5) }}</span> "{{ e.feeling }}"
          <span class="dim">{{ e.kind === "leave" ? "walked away" : `${e.minutes} min` }}</span>
        </li>
      </ul>
    </template>

    <h3>your data</h3>
    <p class="dim">
      kept for {{ KEEP_DAYS }} days, only in this browser. clearing leaves today's numbers, so
      budgets still add up.
    </p>
    <button class="quiet start" @click="$emit('clear')">clear statistics</button>
  </section>
</template>
