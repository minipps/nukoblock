<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { browser } from "wxt/browser";
import { STAND_MAX, STAND_MIN, type Settings } from "./model";
import type { Sitting } from "./stand";
defineProps<{ popup?: boolean }>();
const settings = defineModel<Settings>({ required: true });
const emit = defineEmits<{ save: [] }>();
const permission = { permissions: ["notifications" as const] };
const notifies = ref(true);
const sitting = ref<Sitting>();
const now = ref(Date.now());
const status = computed(() => {
  const s = sitting.value;
  if (s?.tab !== undefined) return "time to stand up. the page is waiting in its tab.";
  if (s?.held) return "time to stand up, once your call or video is over.";
  const sat = s ? s.sat + now.value - s.seen : 0;
  const left = Math.ceil(settings.value.stand.minutes - sat / 60000);
  return `next break in about ${Math.max(1, left)} min.`;
});
async function refresh() {
  now.value = Date.now();
  sitting.value = (await browser.storage.session.get("stand")).stand as Sitting | undefined;
}
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(async () => {
  timer = setInterval(refresh, 5000);
  await refresh();
  notifies.value = await browser.permissions.contains(permission);
});
onUnmounted(() => clearInterval(timer));
// Asked straight from the click, as browsers insist. The timer works without it too.
async function allow() {
  notifies.value = await browser.permissions.request(permission).catch(() => false);
}
function turnOn() {
  // Not awaited: an ignored prompt must not keep the timer off.
  void allow();
  settings.value.stand.on = true;
  emit("save");
}
function turnOff() {
  settings.value.stand.on = false;
  emit("save");
}
function setMinutes(minutes: number) {
  settings.value.stand.minutes = Math.min(
    STAND_MAX,
    Math.max(STAND_MIN, Math.round(minutes) || 45),
  );
  emit("save");
}
// The permission prompt would be covered by the popup, so turning it on happens in the settings.
function open() {
  void browser.tabs.create({ url: browser.runtime.getURL("/options.html") + "#stand" });
  window.close();
}
</script>
<template>
  <div v-if="popup" class="row">
    <template v-if="settings.stand.on">
      <span class="grow">{{ status }}</span>
      <button @click="turnOff">turn off</button>
    </template>
    <template v-else>
      <span class="grow dim">a reminder to get up and move.</span>
      <button @click="open">turn on…</button>
    </template>
  </div>
  <template v-else>
    <p class="dim">
      after a while at the computer, in any app, a tab asks you to get up, with a stretch and a
      reason. the timer pauses when you leave and starts over after 5 minutes away. it waits for
      calls and full-screen videos in the browser.
    </p>
    <div v-if="!settings.stand.on" class="row buttons">
      <button class="primary" @click="turnOn">turn on</button>
    </div>
    <template v-else>
      <div class="row">
        <span class="grow">{{ status }}</span>
        <button @click="turnOff">turn off</button>
      </div>
      <div class="field">
        <span class="label">every</span>
        <div class="row">
          <label
            ><input
              :value="settings.stand.minutes"
              type="number"
              :min="STAND_MIN"
              :max="STAND_MAX"
              @change="setMinutes(($event.target as HTMLInputElement).valueAsNumber)"
            />
            min</label
          >
          <button
            v-for="n in [30, 45, 60]"
            :key="n"
            :aria-pressed="settings.stand.minutes === n"
            @click="setMinutes(n)"
          >
            {{ n }}
          </button>
        </div>
        <p class="dim">30 has the best evidence. longer interrupts you less.</p>
      </div>
      <fieldset class="field">
        <legend>other apps</legend>
        <div class="stack">
          <p v-if="notifies" class="dim">you get a notification when the browser isn't in front.</p>
          <p v-else class="row">
            <span class="warn">! notifications are off, so you'd only see the tab.</span>
            <button @click="allow">allow them</button>
          </p>
          <label class="tick"
            ><input v-model="settings.stand.forward" type="checkbox" @change="emit('save')" /><span
              >also try to bring the browser to the front (not every system allows it)</span
            ></label
          >
        </div>
      </fieldset>
    </template>
  </template>
</template>
