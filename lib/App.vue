<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watchEffect } from "vue";
import { browser } from "wxt/browser";
import {
  addDays,
  allowance,
  DAY_START,
  defaults,
  easesTomorrow,
  feelings,
  hold,
  inForce,
  MORE_MINUTES,
  napping,
  validateSettings,
  normalize,
  policyFor,
  siteFor,
  day,
  nudges,
  VISITS,
  WATCH_DAYS,
  trialDue,
  type Entry,
  type Nudge,
  type Settings,
  type Site,
} from "./model";
import { hides } from "./feeds";
import { address, gateWatcher, type Answer, type Kept, type Page } from "./gate";
import type { Mood } from "./faces";
import Cat from "./Cat.vue";
import Meter from "./Meter.vue";
import Nap from "./Nap.vue";
import Schedule from "./Schedule.vue";
import Stand from "./Stand.vue";
import StandTimer from "./StandTimer.vue";
import Stats from "./Stats.vue";
import Suggest from "./Suggest.vue";
import "./style.css";
const props = defineProps<{ page: string }>();
const settings = ref<Settings>(structuredClone(defaults));
const usage = ref<Record<string, Record<string, number>>>({});
const log = ref<Entry[]>([]);
const input = ref(""),
  error = ref(""),
  // The site whose shared budget the error is about, if any.
  errorAt = ref(""),
  gate = ref<"checking" | "blocked" | "open">("checking"),
  seconds = ref(10),
  saved = ref(false),
  tab = ref<keyof typeof tabs>("sites"),
  nudge = ref<Nudge>("breathe"),
  feeling = ref(""),
  words = ref(""),
  last = ref<Answer>({ blocked: false }),
  clock = ref(Date.now()),
  start = ref<"watch" | "limit">("watch"),
  shared = ref(false),
  suggestions = ref<string[]>([]),
  alternative = ref(""),
  current = ref("");
const tabs = { sites: "sites", nudges: "nudges & breaks", stats: "stats", look: "look" };
const nudgeNames: Record<Nudge, string> = {
  breathe: "breathe",
  elsewhere: "do this instead",
  feeling: "how do you feel?",
  duration: "how long?",
};
const questions: Record<Nudge, string> = {
  breathe: "What brought you here?",
  elsewhere: "Why not focus elsewhere?",
  feeling: "How are you feeling?",
  duration: "How long do you want to stay?",
};
const modes = [
  { value: "track", label: "track", hint: "count the time. never interrupts." },
  {
    value: "limit",
    label: "limit",
    hint: `daily budget. blocked once it runs out, resets at ${DAY_START}:00.`,
  },
  { value: "block", label: "block", hint: "always blocked." },
] as const;
const themes: Record<string, Settings["colors"]> = {
  mocha: { ...defaults.colors },
  latte: { background: "#eff1f5", surface: "#ccd0da", text: "#4c4f69", accent: "#8839ef" },
  phosphor: { background: "#070d07", surface: "#132013", text: "#8dff9a", accent: "#33ff66" },
  amber: { background: "#120c02", surface: "#271c07", text: "#ffd27a", accent: "#ffb000" },
  sakura: { background: "#24192a", surface: "#3b2a42", text: "#f6e3ef", accent: "#ff8fbf" },
};
const contrast = computed(() => {
  const a = luminance(settings.value.colors.text ?? "#cdd6f4"),
    b = luminance(settings.value.colors.background ?? "#1e1e2e");
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
});
const permissions = ref<Record<string, boolean>>({});
const originsOf = (targets: string[]) =>
  targets.flatMap((t) => [`https://*.${t.split("/")[0]}/*`, `http://*.${t.split("/")[0]}/*`]);
async function refreshPermissions() {
  for (const site of settings.value.sites)
    permissions.value[site.id] = await browser.permissions.contains({
      origins: originsOf(site.targets),
    });
}
async function grant(site: Site) {
  await browser.permissions.request({ origins: originsOf([...site.targets]) });
  await refreshPermissions();
}
const split = (text: string) => text.split(separators).filter(Boolean);
const preview = computed(() => {
  try {
    return split(input.value).map(normalize).join("  ");
  } catch {
    return "";
  }
});
const destination = location.hash.slice(1);
const host = URL.canParse(destination) ? new URL(destination).hostname.replace(www, "") : "";
const shown = ref<Page>();
const pageTitle = computed(() => shown.value?.title || address(destination));
if (props.page === "gate")
  // The page's name comes first, since that's all a narrow tab has room for.
  watchEffect(() => {
    document.title = pageTitle.value ? `${pageTitle.value} · nukoblock` : "nukoblock";
  });
// Knows the page from this session, from disk after a restart, or by name from the tab's own storage.
async function recall() {
  const id = (await browser.tabs.getCurrent())?.id ?? -1;
  const { pages } = await browser.storage.session.get("pages");
  const { kept } = await browser.storage.local.get("kept");
  const saved = (kept as Kept | undefined)?.[destination];
  const page = [
    (pages as Record<number, Page> | undefined)?.[id],
    saved,
    JSON.parse(sessionStorage.getItem("page") ?? "null") as Page | null,
  ].find((p) => p?.url === destination);
  if (!page) return;
  const { url, title, image = saved?.image } = page;
  shown.value = { url, title, image };
  // Without the picture: Firefox only restores a tab's storage while it is small.
  sessionStorage.setItem("page", JSON.stringify({ url, title }));
}
const active = computed(() => inForce(settings.value));
const elsewhere = (site: Site) =>
  site.targets.some((t) => settings.value.sites.some((s) => s.targets.includes(t)));
// Removed or moved to a shared budget today, so they count on their own until tomorrow.
const leaving = computed(() =>
  active.value.filter((a) => !settings.value.sites.some((s) => s.id === a.id)),
);
const watching = computed(() => !!siteFor(current.value, active.value));
// Whole domain, not the page path, minus "www." so subdomains like m. match too.
const currentHost = computed(() =>
  URL.canParse(current.value) && web.test(current.value)
    ? new URL(current.value).hostname.replace(www, "")
    : "",
);
const addBox = useTemplateRef<HTMLInputElement>("addBox");
// Site access is requested from the options tab: a prompt raised from the popup gets
// covered by it in Firefox, and the popup may close before the answer arrives.
function addFromPopup() {
  void browser.tabs.create({
    url: browser.runtime.getURL("/options.html") + "#add=" + encodeURIComponent(currentHost.value),
  });
  window.close();
}
const visit = computed(() => {
  const site = siteFor(destination, active.value);
  if (!site) return { today: 0, left: Infinity };
  const used = today.value[site.id] ?? 0;
  return { today: minutes(used), left: minutes(allowance(policyFor(site), used)) };
});
const felt = computed(() => words.value.trim() || feeling.value);
const ready = computed(() =>
  nudge.value === "breathe" ? !seconds.value : nudge.value !== "feeling" || !!felt.value,
);
const waiting = computed(() =>
  Math.max(0, Math.ceil(((last.value.ready ?? 0) - clock.value) / 1000)),
);
const bubble = computed(() => {
  if (gate.value === "checking") return "One moment…";
  if (gate.value === "blocked") return "Time for a little space.";
  if (nudge.value === "feeling" && words.value.trim()) return "Thanks for telling me.";
  if (nudge.value === "feeling" && feeling.value) return feelings[feeling.value];
  return questions[nudge.value];
});
const mood = computed<Mood>(() => {
  if (gate.value === "blocked")
    return waiting.value ? "waiting" : last.value.ready ? "calm" : "blocked";
  if (gate.value === "checking") return "calm";
  if (nudge.value === "breathe" && seconds.value) return inhaling.value ? "calm" : "resting";
  if (nudge.value === "feeling" && words.value.trim()) return "happy";
  if (nudge.value === "feeling" && feeling.value) return feeling.value as Mood;
  return last.value.ended ? "surprised" : "calm";
});
// The 10 seconds are one slow breath: 4 in, 6 out.
const inhaling = computed(() => seconds.value > 6);
const breath = computed(() =>
  inhaling.value ? (11 - seconds.value) / 4 : Math.max(0, seconds.value - 1) / 6,
);
const href = (a: string) => (linkish.test(a) ? (a.includes("://") ? a : `https://${a}`) : "");
const watcher = gateWatcher(
  (type) => browser.runtime.sendMessage({ type, url: destination }),
  (answer) => {
    last.value = answer;
    if (answer.blocked) gate.value = "blocked";
    // Without a nudge the background is already sending this tab on.
    else if (answer.nudge && (gate.value !== "open" || nudge.value !== answer.nudge)) {
      nudge.value = answer.nudge;
      gate.value = "open";
      // Starts with the answer, so it never finishes before the background's own 10 seconds.
      seconds.value = 10;
      clearInterval(countdown);
      countdown = setInterval(() => {
        if (document.visibilityState === "visible") seconds.value = Math.max(0, seconds.value - 1);
      }, 1000);
    }
  },
);
async function proceed(type: "continue" | "more", minutes?: number) {
  try {
    const answer: Answer | undefined = await browser.runtime.sendMessage({
      type,
      url: destination,
      minutes,
      ...(nudge.value === "feeling" && { feeling: felt.value }),
    });
    if (!answer?.blocked) return;
    clock.value = Date.now();
    last.value = answer;
    gate.value = "blocked";
  } catch {
    watcher.recheck();
  }
}
function addAlternative() {
  const text = alternative.value.trim();
  if (!text) return;
  settings.value.alternatives.push(text.slice(0, 200));
  alternative.value = "";
  void save();
}
const presets = [
  { name: "YouTube", targets: ["youtube.com", "youtu.be"] },
  { name: "Reddit", targets: ["reddit.com"] },
  { name: "Instagram", targets: ["instagram.com"] },
  { name: "Twitter / X", targets: ["x.com", "twitter.com"] },
  { name: "TikTok", targets: ["tiktok.com"] },
];
// On the root element, so the page around the app and its scrollbars follow the theme too.
watchEffect(() => {
  const { style } = document.documentElement;
  for (const [name, color] of Object.entries(settings.value.colors))
    style.setProperty(`--${name}`, color);
  style.colorScheme =
    luminance(settings.value.colors.background ?? "#000000") > 0.4 ? "light" : "dark";
});
const themed = (colors: Settings["colors"]) =>
  Object.entries(colors).every(([name, color]) => settings.value.colors[name] === color);
const today = computed(() => usage.value[day()] ?? {});
const total = computed(() => Object.values(today.value).reduce((a, b) => a + b, 0));
let timer: ReturnType<typeof setInterval> | undefined;
let countdown: ReturnType<typeof setInterval> | undefined;
onMounted(async () => {
  // Not awaited, and allowed to fail: the gate works without knowing the page.
  if (props.page === "gate") void recall().catch(console.error);
  const stored = await browser.storage.local.get(["settings", "usage", "log"]);
  settings.value = validateSettings(stored.settings ?? structuredClone(defaults));
  usage.value = (stored.usage as typeof usage.value) ?? {};
  log.value = (stored.log as Entry[]) ?? [];
  await refreshPermissions();
  if (props.page === "popup")
    current.value = (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.url ?? "";
  if (props.page === "options" && location.hash.startsWith("#add=")) {
    input.value = decodeURIComponent(location.hash.slice(5));
    window.history.replaceState(null, "", location.pathname);
    addBox.value?.focus();
  }
  if (props.page === "options" && location.hash === "#stand") {
    tab.value = "nudges";
    window.history.replaceState(null, "", location.pathname);
  }
  if (props.page === "gate") {
    suggestions.value = settings.value.alternatives.toSorted(() => Math.random() - 0.5).slice(0, 3);
    browser.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.settings) watcher.recheck();
    });
    const tick = () => {
      clock.value = Date.now();
      void watcher.tick(document.visibilityState === "visible");
    };
    timer = setInterval(tick, 1000);
    tick();
  }
});
onUnmounted(() => {
  clearInterval(timer);
  clearInterval(countdown);
});
async function save() {
  const before = await browser.storage.local.get("settings");
  settings.value.held = hold(before.settings as Settings | undefined);
  await browser.storage.local.set({
    settings: validateSettings(JSON.parse(JSON.stringify(settings.value))),
  });
  await refreshPermissions();
  saved.value = true;
  setTimeout(() => (saved.value = false), 1500);
}
async function request(text: string) {
  const targets = [...new Set(split(text).map(normalize))];
  if (!targets.length) throw Error("Enter at least one domain or URL.");
  if (!(await browser.permissions.request({ origins: originsOf(targets) })))
    throw Error("Site access is required.");
  return targets;
}
async function add(text: string, group = false) {
  errorAt.value = "";
  try {
    const targets = await request(text);
    // A site removed earlier today comes back as it was, since its rules still count anyway.
    for (const site of leaving.value)
      if (!elsewhere(site) && site.targets.some((t) => targets.includes(t))) keep(site);
    const fresh = targets.filter((t) => !settings.value.sites.some((s) => s.targets.includes(t)));
    const groups = group ? [fresh] : fresh.map((t) => [t]);
    for (const list of groups)
      if (list.length)
        settings.value.sites.push({
          id: crypto.randomUUID(),
          targets: list,
          policy:
            start.value === "watch"
              ? { mode: "track", minutes: 30, pause: false }
              : { mode: "limit", minutes: 30, pause: true },
          windows: [],
          ...(start.value === "watch" && { trial: addDays(WATCH_DAYS) }),
        });
    await save();
    input.value = "";
    error.value = "";
  } catch (e) {
    error.value = String(e);
  }
}
const added = (targets: string[]) =>
  targets.every((t) => settings.value.sites.some((s) => s.targets.includes(t)));
function keep(site: Site) {
  settings.value.sites.push(
    JSON.parse(JSON.stringify(settings.value.held!.sites.find((s) => s.id === site.id))),
  );
}
const opened = ref<Record<string, boolean>>({});
const joining = ref<Record<string, string>>({});
// Moves targets into a site's budget, out of any other they had.
async function join(site: Site) {
  errorAt.value = site.id;
  try {
    const targets = await request(joining.value[site.id] ?? "");
    for (const other of settings.value.sites)
      if (other !== site) other.targets = other.targets.filter((t) => !targets.includes(t));
    settings.value.sites = settings.value.sites.filter((s) => s.targets.length);
    const into = settings.value.sites.find((s) => s.id === site.id)!;
    into.targets = [...new Set([...into.targets, ...targets])];
    await save();
    joining.value[site.id] = "";
    error.value = "";
  } catch (e) {
    error.value = String(e);
  }
}
function splitOff(site: Site, target: string) {
  site.targets = site.targets.filter((t) => t !== target);
  void save();
}
function remove(site: Site) {
  if (!confirm(`Stop watching ${site.targets.join(", ")}?`)) return;
  settings.value.sites = settings.value.sites.filter((s) => s.id !== site.id);
  void save();
}
async function leave() {
  // Counted as walking away even if this fails, just without the feeling.
  await browser.runtime
    .sendMessage({
      type: "leave",
      url: destination,
      ...(nudge.value === "feeling" && { feeling: felt.value }),
    })
    .catch(() => {});
  const tab = await browser.tabs.getCurrent();
  if (tab?.id !== undefined) await browser.tabs.remove(tab.id);
}
async function clearStats() {
  if (!confirm("Clear all statistics before today?")) return;
  usage.value = { [day()]: today.value };
  log.value = log.value.filter((e) => day(new Date(e.t)) === day());
  await browser.storage.local.set(
    JSON.parse(JSON.stringify({ usage: usage.value, log: log.value })),
  );
}
function minutes(ms: number) {
  return Math.round(ms / 60000);
}
function updatePolicy(site: Site) {
  if (!Number.isFinite(site.policy.minutes) || site.policy.minutes < 1) site.policy.minutes = 1;
  void save();
}
function status(site: Site) {
  const { mode, minutes: max } = policyFor(active.value.find((a) => a.id === site.id) ?? site),
    used = minutes(today.value[site.id] ?? 0);
  const text = { block: "blocked", track: `${used} min`, limit: `${used}/${max} min` }[mode];
  return { mode, used, max, text };
}
// What else applies to a site, for the rows where its settings are folded away.
function tags(site: Site) {
  if (napping(settings.value)) return "napping";
  const { pause, hide, grey } = policyFor(site);
  return [
    policyFor(site) !== site.policy && "on schedule",
    pause && "pause",
    hide && "no feed",
    grey && "grey",
  ]
    .filter(Boolean)
    .join(" · ");
}
</script>
<template>
  <div class="app" :class="page">
    <!-- ───────────── gate ───────────── -->
    <main v-if="page === 'gate'" class="door">
      <p class="bubble" role="status">{{ bubble }}</p>
      <Cat :mood="mood" />
      <h1 class="sr-only">Nukoblock</h1>
      <figure v-if="pageTitle && pageTitle !== host" class="was">
        <img v-if="shown?.image" :src="shown.image" alt="" />
        <figcaption :title="pageTitle">{{ pageTitle }}</figcaption>
      </figure>
      <p class="dim where">
        <template v-if="host"
          ><strong>{{ host }}</strong> · {{ visit.today }} min today ·
        </template>
        <template v-if="gate === 'checking'">checking…</template>
        <template v-else-if="gate === 'blocked'">{{
          last.mode === "block" ? "blocked right now" : "today's budget is used up"
        }}</template>
        <template v-else-if="last.ended">your {{ last.ended }} minutes are up</template>
        <template v-else-if="visit.left < Infinity">{{ visit.left }} min left</template>
        <template v-else>take a moment before you decide</template>
      </p>
      <template v-if="gate === 'open'">
        <div v-if="nudge === 'breathe'" class="breath" aria-live="off">
          <Meter :value="breath" :max="1" />
          <span>{{ seconds ? (inhaling ? "breathe in…" : "…and out") : "ready" }}</span>
        </div>
        <template v-else-if="nudge === 'elsewhere'">
          <ul class="list suggestions">
            <li v-for="a in suggestions" :key="a">
              <a v-if="href(a)" :href="href(a)">{{ a }} ↗</a><span v-else>{{ a }}</span>
            </li>
          </ul>
          <p class="dim">pick your own in settings → nudges.</p>
        </template>
        <template v-else-if="nudge === 'feeling'">
          <p class="ask">
            i'm opening <strong>{{ host || "this" }}</strong
            >{{ words.trim() ? ". right now:" : " because i feel" }}
            <span class="blank">{{ felt || "&nbsp;" }}</span>
          </p>
          <div class="row center feelings">
            <button
              v-for="(_, f) in feelings"
              :key="f"
              :aria-pressed="felt === f"
              @click="
                feeling = f;
                words = '';
              "
            >
              {{ f }}
            </button>
          </div>
          <input
            v-model="words"
            class="words"
            maxlength="200"
            aria-label="How you feel, in your own words"
            placeholder="or in your own words…"
          />
        </template>
        <div class="row center choices">
          <button class="primary" @click="leave">leave</button>
          <span class="dim">or stay for</span>
          <button v-for="m in VISITS" :key="m" :disabled="!ready" @click="proceed('continue', m)">
            {{ m }} min
          </button>
        </div>
        <p class="dim note">
          the cat comes back when your time is up.
          <template v-if="settings.nudges.length > 1"
            >it keeps changing its question so you keep noticing it.</template
          >
        </p>
        <button class="quiet" @click="browser.runtime.openOptionsPage()">settings</button>
      </template>
      <template v-else>
        <div v-if="waiting && last.wait" class="wait">
          <Meter :value="last.wait * 60 - waiting" :max="last.wait * 60" />
        </div>
        <div class="row center choices">
          <button class="primary" @click="leave">leave</button>
          <template v-if="gate === 'blocked' && last.wait">
            <button v-if="!last.ready" @click="proceed('more')">
              {{ MORE_MINUTES }} more minutes, after a {{ last.wait }} min wait
            </button>
            <button v-else :disabled="waiting > 0" @click="proceed('more')">
              {{
                waiting
                  ? `opens in ${Math.floor(waiting / 60)}:${String(waiting % 60).padStart(2, "0")}`
                  : `go in for ${MORE_MINUTES} min`
              }}
            </button>
          </template>
        </div>
        <p v-if="last.ready" class="dim note">
          you can do something else meanwhile. the next wait today is twice as long.
        </p>
        <p v-if="last.eases" class="dim note">your easier rules start at {{ DAY_START }}:00.</p>
      </template>
    </main>

    <!-- ───────────── time to stand up ───────────── -->
    <Stand v-else-if="page === 'stand'" :minutes="settings.stand.minutes" />

    <!-- ───────────── popup ───────────── -->
    <main v-else-if="page === 'popup'">
      <header class="hero">
        <Cat small :mood="napping(settings) ? 'asleep' : 'calm'" />
        <div>
          <h1>nukoblock</h1>
          <p class="dim">
            {{ minutes(total) }} min today{{ napping(settings) ? " · napping" : "" }}
          </p>
        </div>
      </header>
      <Suggest v-model="settings" :usage="usage" @save="save" />
      <p v-if="!active.length" class="dim">no sites watched yet. purr.</p>
      <ul v-else class="today">
        <li v-for="site in active" :key="site.id">
          <span class="name" :title="site.targets.join(', ')">{{ site.targets.join(", ") }}</span>
          <span class="dim">{{ status(site).text }}</span>
          <Meter
            v-if="status(site).mode !== 'track'"
            :value="status(site).used"
            :max="status(site).max"
            :blocked="status(site).mode === 'block'"
          />
        </li>
      </ul>
      <p v-if="error" role="alert" class="warn">! {{ error }}</p>
      <div class="row">
        <button class="primary" :disabled="watching || !currentHost" @click="addFromPopup">
          {{ watching ? "✓ watching" : "+ this site" }}
        </button>
        <button @click="browser.runtime.openOptionsPage()">settings</button>
      </div>
      <details>
        <summary>nap</summary>
        <Nap v-model="settings" @save="save" />
      </details>
      <details>
        <summary>stand-up timer</summary>
        <StandTimer v-model="settings" popup @save="save" />
      </details>
    </main>

    <!-- ───────────── options ───────────── -->
    <main v-else>
      <header class="hero">
        <Cat
          small
          :mood="napping(settings) ? 'asleep' : settings.sites.length ? 'calm' : 'bored'"
        />
        <div>
          <h1>nukoblock</h1>
          <p class="dim">your time, intentionally.</p>
        </div>
        <p class="total">
          <strong>{{ minutes(total) }} min</strong><br /><span class="dim">today</span>
        </p>
      </header>

      <nav class="tabs" role="tablist">
        <button
          v-for="(label, t) in tabs"
          :key="t"
          role="tab"
          :aria-selected="tab === t"
          @click="tab = t"
        >
          {{ label }}
        </button>
        <span class="saved" role="status">{{ saved ? "✓ saved" : "" }}</span>
      </nav>

      <template v-if="tab === 'sites'">
        <section v-if="!settings.sites.length" class="panel">
          <h2>hello</h2>
          <ol class="steps">
            <li>pick the sites that eat more of your time than you meant to give them.</li>
            <li>
              for {{ WATCH_DAYS }} days the cat only counts. then the toolbar shows a ? and the
              popup suggests a budget from what you really use.
            </li>
            <li>after that it asks before you go in, and again when your time is up.</li>
          </ol>
          <p class="dim">
            you can make a rule stricter any time. making it easier takes until {{ DAY_START }}:00,
            when the next day begins.
          </p>
        </section>
        <section v-if="settings.sites.some((s) => trialDue(s))" class="panel">
          <h2>suggested budgets</h2>
          <Suggest v-model="settings" :usage="usage" @save="save" />
        </section>

        <section v-if="settings.sites.length || leaving.length" class="panel">
          <h2>watched sites ({{ settings.sites.length }})</h2>
          <p v-for="site in leaving" :key="site.id" class="row">
            <span class="grow dim"
              >{{ site.targets.join(", ") }} ·
              {{ elsewhere(site) ? "joins its new budget" : "leaves" }} at {{ DAY_START }}:00</span
            >
            <button
              v-if="!elsewhere(site)"
              @click="
                keep(site);
                save();
              "
            >
              keep
            </button>
          </p>
          <article v-for="site in settings.sites" :key="site.id" class="site">
            <h3>
              <button
                :aria-expanded="!!opened[site.id]"
                :aria-controls="`rules-${site.id}`"
                @click="opened[site.id] = !opened[site.id]"
              >
                <span class="name" :title="site.targets.join(', ')">{{
                  site.targets.join(", ")
                }}</span>
                <span class="tags">{{ tags(site) }}</span>
                <Meter
                  v-if="status(site).mode !== 'track'"
                  :value="status(site).used"
                  :max="status(site).max"
                  :blocked="status(site).mode === 'block'"
                />
                <span class="value">{{ status(site).text }}</span>
              </button>
            </h3>
            <p v-if="permissions[site.id] === false" role="alert" class="warn alert">
              ! site access missing. <button @click="grant(site)">grant it</button>
            </p>
            <p v-if="site.trial && !trialDue(site)" class="dim alert">
              just counting for now. a suggested budget comes on {{ site.trial.slice(5) }}.
            </p>
            <p v-if="easesTomorrow(settings, site.id)" role="status" class="warn alert">
              saved. the easier parts start at {{ DAY_START }}:00; until then today's rules count.
            </p>
            <div v-if="opened[site.id]" :id="`rules-${site.id}`" class="rules">
              <fieldset class="field">
                <legend>policy</legend>
                <div class="row">
                  <label v-for="m in modes" :key="m.value" class="tick">
                    <input
                      v-model="site.policy.mode"
                      type="radio"
                      :name="`mode-${site.id}`"
                      :value="m.value"
                      @change="updatePolicy(site)"
                    /><span>{{ m.label }}</span>
                  </label>
                </div>
                <p class="dim">{{ modes.find((m) => m.value === site.policy.mode)?.hint }}</p>
              </fieldset>
              <div v-if="site.policy.mode === 'limit'" class="field">
                <span class="label">budget</span>
                <div class="row">
                  <label
                    ><input
                      v-model.number="site.policy.minutes"
                      type="number"
                      min="1"
                      @change="updatePolicy(site)"
                    />
                    min/day</label
                  >
                  <button
                    v-for="n in [15, 30, 60, 120]"
                    :key="n"
                    :aria-pressed="site.policy.minutes === n"
                    @click="
                      site.policy.minutes = n;
                      updatePolicy(site);
                    "
                  >
                    {{ n }}
                  </button>
                </div>
              </div>
              <fieldset class="field">
                <legend>extras</legend>
                <div class="stack">
                  <label class="tick">
                    <input v-model="site.policy.pause" type="checkbox" @change="save" /><span
                      >pause with a nudge before entering</span
                    >
                  </label>
                  <label class="tick">
                    <input v-model="site.policy.grey" type="checkbox" @change="save" /><span
                      >grey out the page, so it's less tempting</span
                    >
                  </label>
                  <label v-if="hides(site.targets).length" class="tick">
                    <input v-model="site.policy.hide" type="checkbox" @change="save" /><span
                      >hide the feed ({{ hides(site.targets).join("; ") }}), keep the rest</span
                    >
                  </label>
                </div>
              </fieldset>
              <Schedule :site="site" @save="save" />
              <details>
                <summary>shared budget ({{ site.targets.length }})</summary>
                <div class="inside">
                  <p class="dim">
                    everything listed here draws on the same budget. adding a site you already watch
                    moves it here.
                  </p>
                  <ul v-if="site.targets.length > 1" class="list">
                    <li v-for="t in site.targets" :key="t">
                      <span class="grow">{{ t }}</span>
                      <button class="quiet" @click="splitOff(site, t)">remove</button>
                    </li>
                  </ul>
                  <form class="row" @submit.prevent="join(site)">
                    <input
                      v-model="joining[site.id]"
                      class="grow"
                      :aria-label="`Share the budget of ${site.targets[0]} with`"
                      placeholder="reddit.com, x.com"
                    />
                    <button type="submit">share</button>
                  </form>
                  <p v-if="error && errorAt === site.id" role="alert" class="warn">! {{ error }}</p>
                </div>
              </details>
              <button class="quiet start" @click="remove(site)">stop watching</button>
            </div>
          </article>
        </section>

        <section class="panel">
          <h2>add a site</h2>
          <form class="row" @submit.prevent="add(input, shared)">
            <input
              ref="addBox"
              v-model="input"
              class="grow"
              aria-label="Domains or URL paths"
              placeholder="youtube.com/shorts, news.site.com"
            />
            <button class="primary" type="submit">add</button>
          </form>
          <p v-if="input" class="dim">
            → {{ preview || "enter HTTP(S) domains or paths, separated by spaces or commas" }}
          </p>
          <p v-if="error && !errorAt" role="alert" class="warn">! {{ error }}</p>
          <label v-if="split(input).length > 1" class="tick"
            ><input v-model="shared" type="checkbox" /><span
              >one shared budget for all of them</span
            ></label
          >
          <div class="field">
            <span class="label">one click</span>
            <div class="row buttons">
              <button
                v-for="preset in presets"
                :key="preset.name"
                :disabled="added(preset.targets)"
                @click="add(preset.targets.join(' '), true)"
              >
                {{ added(preset.targets) ? "✓" : "+" }} {{ preset.name }}
              </button>
              <button
                :disabled="added(presets.flatMap((p) => p.targets))"
                @click="add(presets.flatMap((p) => p.targets).join(' '), true)"
              >
                + {{ presets.some((p) => added(p.targets)) ? "the rest" : "all of these" }}, one
                shared budget
              </button>
            </div>
          </div>
          <fieldset class="field">
            <legend>start by</legend>
            <div class="stack">
              <label class="tick"
                ><input v-model="start" type="radio" name="start" value="watch" /><span
                  >counting for {{ WATCH_DAYS }} days, then suggesting a budget</span
                ></label
              >
              <label class="tick"
                ><input v-model="start" type="radio" name="start" value="limit" /><span
                  >30 min/day and a nudge, right away</span
                ></label
              >
            </div>
          </fieldset>
        </section>
      </template>

      <template v-else-if="tab === 'nudges'">
        <section class="panel">
          <h2>nudges</h2>
          <p class="dim">before a site with a pause opens, the cat picks one of these:</p>
          <fieldset class="stack">
            <legend class="sr-only">nudges</legend>
            <label v-for="n in nudges" :key="n" class="tick">
              <input v-model="settings.nudges" type="checkbox" :value="n" @change="save" /><span>{{
                nudgeNames[n]
              }}</span>
            </label>
          </fieldset>
          <p v-if="!settings.nudges.length" class="dim">
            none picked, so the cat will just breathe.
          </p>
          <h3>opening more tabs</h3>
          <label class="tick"
            ><input v-model="settings.inherit" type="checkbox" @change="save" /><span
              >skip the nudge for tabs opened from a site you already passed</span
            ></label
          >
          <h3>things to do instead</h3>
          <ul class="list">
            <li v-for="(a, i) in settings.alternatives" :key="a + i">
              <span class="grow">{{ a }}</span>
              <button
                class="quiet"
                @click="
                  settings.alternatives.splice(i, 1);
                  save();
                "
              >
                remove
              </button>
            </li>
          </ul>
          <form class="row" @submit.prevent="addAlternative">
            <input
              v-model="alternative"
              class="grow"
              maxlength="200"
              aria-label="Something to do instead"
              placeholder="call a friend, duolingo.com, …"
            />
            <button type="submit">add</button>
          </form>
        </section>
        <section class="panel">
          <h2>stand-up timer</h2>
          <StandTimer v-model="settings" @save="save" />
        </section>
        <section class="panel">
          <h2>nap</h2>
          <Nap v-model="settings" @save="save" />
        </section>
      </template>

      <Stats
        v-else-if="tab === 'stats'"
        :usage="usage"
        :log="log"
        :sites="settings.sites"
        @clear="clearStats"
      />

      <section v-else class="panel">
        <h2>appearance</h2>
        <div class="field">
          <span class="label">theme</span>
          <div class="row">
            <button
              v-for="(colors, name) in themes"
              :key="name"
              class="theme"
              :aria-pressed="themed(colors)"
              :style="Object.fromEntries(Object.entries(colors).map(([k, v]) => [`--${k}`, v]))"
              @click="
                settings.colors = { ...colors };
                save();
              "
            >
              <b aria-hidden="true">=^.^=</b> {{ name }}
            </button>
          </div>
        </div>
        <div class="field">
          <span class="label">your own</span>
          <div class="row">
            <label v-for="(value, key) in settings.colors" :key="key" class="swatch"
              ><input v-model="settings.colors[key]" type="color" @change="save" />{{ key }}</label
            >
          </div>
          <p v-if="contrast < 4.5" role="status" class="warn">
            ! text contrast is low ({{ contrast.toFixed(1) }}:1). pick a lighter text or darker
            background.
          </p>
        </div>
        <fieldset class="field">
          <legend>show time</legend>
          <div class="stack">
            <label class="tick"
              ><input v-model="settings.show.badge" type="checkbox" @change="save" /><span
                >on the toolbar badge</span
              ></label
            >
            <label class="tick"
              ><input v-model="settings.show.page" type="checkbox" @change="save" /><span
                >at the top right of the page</span
              ></label
            >
          </div>
        </fieldset>
      </section>
    </main>
    <footer v-if="page !== 'popup'">-- local to this browser. your time belongs to you. --</footer>
  </div>
</template>
<script lang="ts">
const separators = /[\s,]+/;
const web = /^https?:/;
const www = /^www\./;
const linkish = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/;
function luminance(hex: string) {
  const channels = hex
    .slice(1)
    .match(/../g)
    ?.map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) ?? [0, 0, 0];
  const [red = 0, green = 0, blue = 0] = channels;
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}
</script>
