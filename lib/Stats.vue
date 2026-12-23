<script setup lang="ts">
import { computed, ref } from "vue";
import { addDays, bar, day, dayDate, feelings, KEEP_DAYS, type Entry, type Site } from "./model";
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
const peak = computed(() => Math.max(60000, ...history.value.map((h) => h.ms)));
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
    <fieldset class="row">
      <legend>period</legend>
      <label v-for="n in [7, 30, KEEP_DAYS]" :key="n" class="tick chip">
        <input v-model="period" type="radio" name="period" :value="n" /><span>{{ n }} days</span>
      </label>
    </fieldset>
    <p v-if="recent.length">
      you walked away <strong class="warn">{{ times(count("leave")) }}</strong> and went in
      {{ times(count("visit")) }}.
      <span v-if="count('more')" class="dim">extra minutes: {{ times(count("more")) }}.</span>
    </p>
    <p v-if="weeks.before" class="dim">
      last 7 full days: {{ minutes(weeks.last) }} min a day. the 7 before that:
      {{ minutes(weeks.before) }}.
    </p>
    <pre
      class="chart"
    ><template v-for="h in history" :key="h.date"><span class="dim">{{ h.weekday.padEnd(4) }}{{ h.date.slice(5) }}</span> <span class="meter">{{ bar(h.ms, peak, 32) }}</span> {{ String(minutes(h.ms)).padStart(4) }} min
</template></pre>
    <h3>today by site</h3>
    <p v-if="!sites.length" class="dim">no sites yet.</p>
    <pre
      class="chart"
    ><template v-for="site in sites" :key="site.id">{{ site.targets[0]!.slice(0, 18).padEnd(19) }}<span class="meter">{{ bar(today[site.id] ?? 0, Math.max(60000, total), 24) }}</span> {{ String(minutes(today[site.id] ?? 0)).padStart(4) }} min
</template></pre>
    <template v-if="felt.length || words.length">
      <h3>how you felt at the door</h3>
      <pre
        v-if="felt.length"
        class="chart"
      ><template v-for="f in felt" :key="f.name">{{ f.name.padEnd(12) }}<span class="meter">{{ bar(f.all, most, 12) }}</span> {{ String(f.all).padStart(4) }}<span class="dim"> · walked away {{ times(f.left) }}
</span></template></pre>
      <ul v-if="words.length" class="list">
        <li v-for="e in words" :key="e.t">
          <span class="dim">{{ day(new Date(e.t)).slice(5) }}</span> "{{ e.feeling }}"
          <span class="dim">{{ e.kind === "leave" ? "walked away" : `${e.minutes} min` }}</span>
        </li>
      </ul>
    </template>
    <button class="danger" @click="$emit('clear')">clear statistics</button>
    <p class="dim">
      kept for {{ KEEP_DAYS }} days, only in this browser. clearing leaves today's numbers, so
      budgets still add up.
    </p>
  </section>
</template>
