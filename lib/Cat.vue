<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { faces, type Mood } from "./faces";
const props = defineProps<{ mood?: Mood; small?: boolean }>();
// Both cats share their face: the @@@ placeholders are the eyes, the w is the mouth.
// Lines 10 and 11 of the sitting one end with the swaying tail tip.
const sitting = [
  "          .-.           .-.",
  "         /   \\         /   \\",
  "        |  .  '-------'  .  |",
  "       /                     \\",
  "      |                       |",
  "      |     @@@       @@@     |",
  "    --|-          w          -|--",
  "    --|-  ///           ///  -|--",
  "       \\                     /",
  "        '-._             _.-'",
  "           /'-----------'\\",
  "          |               |",
  "          |   _       _   |     /  /",
  "           \\ ( )     ( ) /_____/  /",
  "            '-'-------'-'-------'",
];
const head = [
  "  .-.       .-.",
  " /   '-----'   \\",
  "-|  @@@   @@@  |-",
  "-| //   w   // |-",
  "  '-._______.-'",
];
const tails = [
  ["        __", "      /  )"],
  ["       _", "     (  \\"],
];
const tick = ref(1);
const art = computed(() => {
  const mood = props.mood ?? "calm";
  const [left, right, mouth] = faces[mood];
  const [a, b] = tails[Math.floor(tick.value / 6) % 2]!;
  const blinks = mood === "calm" && tick.value % 20 === 0;
  let lines = props.small
    ? head
    : sitting.map((line, i) => (i === 10 ? line + a : i === 11 ? line + b : line));
  // Someone who waits looks around.
  if (mood === "waiting")
    lines = lines.map((line) =>
      Math.floor(tick.value / 8) % 2
        ? line.replaceAll(" @@@", "@@@ ")
        : line.replaceAll("@@@ ", " @@@"),
    );
  if (mood === "asleep")
    lines = lines.map((line, i) => line + (["   z", " Z"][i - (props.small ? 0 : 1)] ?? ""));
  return lines
    .join("\n")
    .replace("w", mouth)
    .replace("@@@", blinks ? " ^ " : left)
    .replace("@@@", blinks ? " ^ " : right);
});
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    timer = setInterval(() => tick.value++, 250);
});
onUnmounted(() => clearInterval(timer));
</script>
<template>
  <pre class="cat" :class="{ small }" aria-hidden="true">{{ art }}</pre>
</template>
