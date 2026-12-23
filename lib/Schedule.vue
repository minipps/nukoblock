<script setup lang="ts">
import { computed, ref } from "vue";
import { policyFor, type Site, type Policy } from "./model";
import { hides } from "./feeds";
const props = defineProps<{ site: Site }>();
const emit = defineEmits<{ save: [] }>();
const days = ref([1, 2, 3, 4, 5]),
  start = ref("09:00"),
  end = ref("17:00"),
  mode = ref<Policy["mode"]>("block"),
  minutes = ref(60),
  grey = ref(false),
  hide = ref(false),
  error = ref(""),
  editing = ref<number | null>(null);
const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const quick = { weekdays: [1, 2, 3, 4, 5], weekend: [0, 6], "every day": [0, 1, 2, 3, 4, 5, 6] };
type Window = Site["windows"][number];
// One row per weekday, one cell per hour; 2024-01-07 is a Sunday.
const timeline = computed(() =>
  names.map((name, d) => ({
    name,
    hours: Array.from({ length: 24 }, (_, h) => {
      const p = policyFor(props.site, new Date(2024, 0, 7 + d, h));
      return p === props.site.policy ? "" : p.mode;
    }),
  })),
);
function label(w: Window) {
  const key = Object.entries(quick).find(([, v]) => v.join() === w.days.toSorted().join())?.[0];
  return key ?? w.days.map((d) => names[d]).join(" ");
}
function slots(w: Window) {
  const result = new Set<number>();
  const a = Number(w.start.slice(0, 2)) * 60 + Number(w.start.slice(3)),
    b = Number(w.end.slice(0, 2)) * 60 + Number(w.end.slice(3));
  for (const d of w.days)
    for (let m = a; m < (b > a ? b : b + 1440); m++) result.add((d * 1440 + m) % 10080);
  return result;
}
function add() {
  if (
    !days.value.length ||
    !start.value ||
    !end.value ||
    start.value === end.value ||
    !Number.isFinite(minutes.value) ||
    minutes.value < 1
  ) {
    error.value = "Choose days, distinct times and a positive allowance.";
    return;
  }
  const i = editing.value;
  const w: Window = {
    days: [...days.value],
    start: start.value,
    end: end.value,
    policy: {
      mode: mode.value,
      minutes: minutes.value,
      pause: (i === null ? props.site : props.site.windows[i]!).policy.pause,
      grey: grey.value,
      hide: hide.value,
    },
  };
  const occupied = slots(w);
  if (props.site.windows.some((x, j) => j !== i && [...slots(x)].some((m) => occupied.has(m)))) {
    error.value = "This window overlaps another schedule.";
    return;
  }
  if (i === null) props.site.windows.push(w);
  else props.site.windows[i] = w;
  emit("save");
  editing.value = null;
  error.value = "";
}
function edit(i: number) {
  const w = props.site.windows[i]!;
  days.value = [...w.days];
  start.value = w.start;
  end.value = w.end;
  mode.value = w.policy.mode;
  minutes.value = w.policy.minutes;
  grey.value = !!w.policy.grey;
  hide.value = !!w.policy.hide;
  editing.value = i;
  error.value = "";
}
function remove(i: number) {
  props.site.windows.splice(i, 1);
  emit("save");
  editing.value = null;
}
</script>
<template>
  <details>
    <summary>weekly schedule ({{ site.windows.length }})</summary>
    <div class="inside">
      <!-- The list below says the same in words. -->
      <div class="week" aria-hidden="true">
        <span></span><span v-for="h in [0, 6, 12, 18]" :key="h" class="hour">{{ h }}:00</span>
        <template v-for="{ name, hours } in timeline" :key="name">
          <span>{{ name }}</span
          ><i v-for="(mode, h) in hours" :key="h" class="cell" :class="mode"></i>
        </template>
      </div>
      <p class="row legend" aria-hidden="true">
        <span><i class="cell"></i>as usual</span>
        <span v-for="m in ['block', 'limit', 'track']" :key="m"
          ><i class="cell" :class="m"></i>{{ m }}</span
        >
      </p>
      <ul v-if="site.windows.length" class="list">
        <li v-for="(w, i) in site.windows" :key="i">
          <span class="grow"
            >{{ label(w) }} {{ w.start }}–{{ w.end }} → {{ w.policy.mode }}
            {{ w.policy.mode === "limit" ? w.policy.minutes + " min" : "" }}
            {{ w.policy.grey ? "· grey" : "" }} {{ w.policy.hide ? "· no feed" : "" }}</span
          ><button :aria-pressed="editing === i" @click="edit(i)">edit</button
          ><button class="quiet" @click="remove(i)">remove</button>
        </li>
      </ul>
      <fieldset class="field">
        <legend>days</legend>
        <div class="row">
          <label v-for="(name, i) in names" :key="name" class="tick"
            ><input v-model="days" type="checkbox" :value="i" /><span>{{ name }}</span></label
          >
        </div>
        <div class="row buttons">
          <button v-for="(v, k) in quick" :key="k" @click="days = [...v]">{{ k }}</button>
        </div>
      </fieldset>
      <div class="field">
        <span class="label">time</span>
        <div class="row">
          <label>from <input v-model="start" type="time" /></label>
          <label>to <input v-model="end" type="time" /></label>
          <button @click="((start = '00:00'), (end = '23:59'))">full day</button>
        </div>
      </div>
      <fieldset class="field">
        <legend>policy</legend>
        <div class="row">
          <label v-for="m in ['block', 'limit', 'track'] as const" :key="m" class="tick"
            ><input v-model="mode" type="radio" :name="`window-${site.id}`" :value="m" /><span>{{
              m
            }}</span></label
          >
          <label v-if="mode === 'limit'">
            <input v-model.number="minutes" type="number" min="1" aria-label="Daily minutes" /> min
          </label>
        </div>
      </fieldset>
      <fieldset class="field">
        <legend>extras</legend>
        <div class="row">
          <label class="tick"><input v-model="grey" type="checkbox" /><span>grey</span></label>
          <label v-if="hides(site.targets).length" class="tick"
            ><input v-model="hide" type="checkbox" /><span>no feed</span></label
          >
        </div>
      </fieldset>
      <div class="field">
        <div class="row buttons">
          <button @click="add">{{ editing === null ? "+ add window" : "save window" }}</button>
          <button v-if="editing !== null" class="quiet" @click="editing = null">cancel</button>
        </div>
        <p v-if="error" role="alert" class="warn">! {{ error }}</p>
      </div>
    </div>
  </details>
</template>
