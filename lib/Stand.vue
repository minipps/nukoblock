<script setup lang="ts">
import { computed, ref } from "vue";
import { browser } from "wxt/browser";
import Cat from "./Cat.vue";
import { greetings, moves, reasons, SNOOZE_MINUTES, turn, walks } from "./stand";
defineProps<{ minutes: number }>();
// Counts the times this page was shown, so each one differs from the last.
const shown = Number(localStorage.getItem("stood")) || 0;
localStorage.setItem("stood", String(shown + 1));
const extra = ref(shown);
const move = computed(() => turn(moves, extra.value));
const why = {
  posture: turn(reasons.posture, shown),
  health: turn(reasons.health, shown),
};
// The background closes the page and leads back to the tab it interrupted.
async function close(type: "stood" | "snooze" | "skip") {
  await browser.runtime.sendMessage({ type }).catch(() => window.close());
}
</script>
<template>
  <main class="door stand">
    <p class="bubble" role="status">{{ turn(greetings, shown) }}</p>
    <Cat mood="happy" />
    <h1 class="sr-only">Time to stand up</h1>
    <p class="dim where">you've been at the computer for about {{ minutes }} min</p>
    <p class="ask">{{ turn(walks, shown) }}</p>
    <p class="dim">5 minutes is great. 1 still counts.</p>
    <div class="row center choices">
      <button class="primary" @click="close('stood')">i stood up</button>
      <button @click="close('snooze')">{{ SNOOZE_MINUTES }} more minutes</button>
      <button class="quiet" @click="close('skip')">skip this one</button>
    </div>
    <p class="dim">just walk off if you like. after 5 minutes away this page closes by itself.</p>
    <div class="cards">
      <section>
        <h2>then loosen up: {{ move.name }}</h2>
        <ol class="steps">
          <li v-for="step in move.steps" :key="step">{{ step }}</li>
        </ol>
        <button class="quiet start" @click="extra++">show another</button>
      </section>
      <section>
        <h2>why bother</h2>
        <p v-for="(reason, topic) in why" :key="topic">
          <span class="dim">{{ topic }}:</span> {{ reason.text }}
          <a :href="reason.source" target="_blank" rel="noreferrer">study ↗</a>
        </p>
      </section>
    </div>
    <p class="dim note">
      go easy: a stretch should never hurt. can't get up? shifting in your seat counts too. the
      research on breaks is still thin, so these are good odds, not promises.
    </p>
  </main>
</template>
