const trailingSlash = /\/$/;
const hexColor = /^#[0-9a-f]{6}$/i;
const clockTime = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const dayKey = /^\d{4}-\d{2}-\d{2}$/;

export const DAY_START = 4;
export const KEEP_DAYS = 90;
export const WATCH_DAYS = 3;
export const VISITS = [5, 15, 30];
export const MORE_MINUTES = 5;
export const STAND_MIN = 10;
export const STAND_MAX = 240;

export type Policy = {
  mode: "track" | "limit" | "block";
  minutes: number;
  pause: boolean;
  grey?: boolean;
  // Hides the site's feed, for the sites listed in feeds.ts.
  hide?: boolean;
};
export type Site = {
  id: string;
  targets: string[];
  policy: Policy;
  windows: { days: number[]; start: string; end: string; policy: Policy }[];
  // The day a budget gets suggested, for sites that are only being counted at first.
  trial?: string;
};
// A site with the rules it had when the day began, which still count until the day ends.
export type ActiveSite = Site & { was?: Site };
export type Entry = {
  t: number;
  site: string;
  kind: "visit" | "leave" | "more";
  nudge?: Nudge;
  minutes?: number;
  feeling?: string;
};
export const nudges = ["breathe", "elsewhere", "feeling", "duration"] as const;
export type Nudge = (typeof nudges)[number];
export type Stand = {
  on: boolean;
  minutes: number;
  // Tries to raise the browser over other apps when it is time.
  forward: boolean;
};
export type Settings = {
  version: 1;
  sites: Site[];
  colors: Record<string, string>;
  nudges: Nudge[];
  alternatives: string[];
  show: { badge: boolean; page: boolean };
  inherit: boolean;
  stand: Stand;
  held?: { day: string; sites: Site[] };
  nap?: { from: string; to: string };
};
export const feelings: Record<string, string> = {
  curious: "Curious is good. Find your answer, then come back to me.",
  tired: "Maybe a nap would help more than a scroll? zZz",
  bored: "Boredom is where the good ideas start.",
  lonely: "Someone would love to hear from you right now.",
  social: "A real chat might beat the feed.",
  stressed: "Stretch with me first? I'll wait.",
  inspired: "Ooh! Make something with that spark.",
  productive: "Nice. Keep it short and sweet.",
};
export const defaults: Settings = {
  version: 1,
  sites: [],
  colors: {
    background: "#1e1e2e",
    surface: "#313244",
    text: "#cdd6f4",
    accent: "#cba6f7",
  },
  nudges: [...nudges],
  alternatives: [
    "stretch for a minute",
    "drink a glass of water",
    "message a friend",
    "step outside for a bit",
    "read a few pages of a book",
  ],
  show: { badge: true, page: false },
  inherit: true,
  stand: { on: false, minutes: 45, forward: false },
};
export function normalize(input: string) {
  const u = new URL(input.includes("://") ? input : `https://${input}`);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
    throw Error("Use an HTTP(S) domain or URL");
  return u.hostname.toLowerCase() + u.pathname.replace(trailingSlash, "");
}
// Ignores case, like the redirect rules built from the same targets.
export function matches(url: string, target: string) {
  try {
    const u = new URL(url.toLowerCase()),
      t = new URL(`https://${target.toLowerCase()}`);
    return (
      ["http:", "https:"].includes(u.protocol) &&
      (u.hostname === t.hostname || u.hostname.endsWith("." + t.hostname)) &&
      (t.pathname === "/" || u.pathname === t.pathname || u.pathname.startsWith(t.pathname + "/"))
    );
  } catch {
    return false;
  }
}
export function siteFor(url: string, sites: Site[]) {
  return sites
    .flatMap((s) => s.targets.filter((t) => matches(url, t)).map((t) => ({ s, n: t.length })))
    .sort((a, b) => b.n - a.n)[0]?.s;
}
function scheduled(s: Site, d: Date) {
  const time = d.getHours() * 60 + d.getMinutes();
  const minute = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
  return (
    s.windows.find((w) => {
      const a = minute(w.start),
        b = minute(w.end);
      return a < b
        ? w.days.includes(d.getDay()) && time >= a && time < b
        : (w.days.includes(d.getDay()) && time >= a) ||
            (w.days.includes((d.getDay() + 6) % 7) && time < b);
    })?.policy ?? s.policy
  );
}
const strictness = ["track", "limit", "block"];
export function strictest(a: Policy, b: Policy): Policy {
  const limits = [a, b].filter((p) => p.mode === "limit").map((p) => p.minutes);
  return {
    mode: strictness.indexOf(a.mode) >= strictness.indexOf(b.mode) ? a.mode : b.mode,
    minutes: limits.length ? Math.min(...limits) : a.minutes,
    pause: a.pause || b.pause,
    grey: !!(a.grey || b.grey),
    hide: !!(a.hide || b.hide),
  };
}
export function policyFor(s: ActiveSite, d = new Date()) {
  const policy = scheduled(s, d);
  return s.was ? strictest(policy, scheduled(s.was, d)) : policy;
}

// Days run from 4:00 to 4:00, so a late night still counts toward the evening it started in.
export function dayDate(d = new Date()) {
  const shifted = new Date(d);
  shifted.setHours(shifted.getHours() - DAY_START);
  return shifted;
}
export function day(d = new Date()) {
  const s = dayDate(d);
  return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, "0")}-${String(s.getDate()).padStart(2, "0")}`;
}
export function dayBegan(d = new Date()) {
  const start = dayDate(d);
  start.setHours(DAY_START, 0, 0, 0);
  return start;
}
export function addDays(n: number, d = new Date()) {
  const moved = new Date(d);
  moved.setDate(moved.getDate() + n);
  return day(moved);
}

// The first save of a day keeps a copy of the rules the day began with.
export function hold(before: Settings | undefined, d = new Date()): Settings["held"] {
  return before?.held?.day === day(d) ? before.held : { day: day(d), sites: before?.sites ?? [] };
}
export const napping = (s: Settings, d = new Date()) =>
  !!s.nap && s.nap.from <= day(d) && day(d) <= s.nap.to;
// The sites as they count right now: never looser than when the day began, unless napping.
export function inForce(s: Settings, d = new Date()): ActiveSite[] {
  const held = s.held?.day === day(d) ? s.held.sites : [];
  const claimed = new Set(held.flatMap((h) => h.targets));
  const unclaimed = (site: Site) => site.targets.filter((t) => !claimed.has(t));
  const active: ActiveSite[] = held.map((was) => {
    const site = s.sites.find((x) => x.id === was.id);
    return site ? { ...site, targets: [...was.targets, ...unclaimed(site)], was } : was;
  });
  for (const site of s.sites) {
    const targets = unclaimed(site);
    if (targets.length && !held.some((h) => h.id === site.id)) active.push({ ...site, targets });
  }
  if (!napping(s, d)) return active;
  return active.map(({ id, targets, policy }) => ({
    id,
    targets,
    policy: { mode: "track", minutes: policy.minutes, pause: false },
    windows: [],
  }));
}
// Whether the rules saved for a site are easier than what still counts for the rest of today.
export function easesTomorrow(s: Settings, id: string, d = new Date()) {
  const active = inForce(s, d).find((x) => x.id === id);
  const saved = s.sites.find((x) => x.id === id);
  if (!active?.was || napping(s, d)) return false;
  if (!saved || active.was.targets.some((t) => !saved.targets.includes(t))) return true;
  const end = dayBegan(d);
  end.setDate(end.getDate() + 1);
  for (let t = d.getTime(); t < end.getTime(); t += 60000) {
    const at = new Date(t);
    const now = policyFor(active, at),
      later = scheduled(saved, at);
    if (
      now.mode !== later.mode ||
      (now.mode === "limit" && now.minutes !== later.minutes) ||
      now.pause !== later.pause ||
      now.grey !== !!later.grey ||
      now.hide !== !!later.hide
    )
      return true;
  }
  return false;
}

// Milliseconds a policy still allows today.
export function allowance(p: Policy, used: number) {
  if (p.mode === "track") return Infinity;
  return p.mode === "block" ? 0 : Math.max(0, p.minutes * 60000 - used);
}
// Minutes to wait for extra time: doubles with each extra already taken today.
export const moreWait = (mode: Policy["mode"], taken: number) =>
  Math.min(60, (mode === "block" ? 5 : 1) * 2 ** taken);

// A budget a fifth below the average of the days a site was only counted.
export function suggest(usage: Record<string, Record<string, number>>, id: string, d = new Date()) {
  let total = 0;
  for (let i = 1; i <= WATCH_DAYS; i++) total += usage[addDays(-i, d)]?.[id] ?? 0;
  const average = Math.round(total / WATCH_DAYS / 60000);
  return { average, minutes: Math.max(5, Math.round((average * 0.8) / 5) * 5) };
}
export const trialDue = (s: Site, d = new Date()) => !!s.trial && day(d) >= s.trial;

const validPolicy = (p: Policy) =>
  p &&
  ["track", "limit", "block"].includes(p.mode) &&
  Number.isFinite(p.minutes) &&
  p.minutes > 0 &&
  typeof p.pause === "boolean" &&
  [undefined, true, false].includes(p.grey) &&
  [undefined, true, false].includes(p.hide);

export function validateSettings(value: unknown): Settings {
  if (!value || typeof value !== "object") throw Error("Invalid saved settings");
  const s = value as Settings;
  // Settings saved before nudges existed get the defaults.
  s.nudges ??= [...defaults.nudges];
  s.alternatives ??= [...defaults.alternatives];
  s.show ??= { ...defaults.show };
  s.inherit ??= defaults.inherit;
  s.stand ??= { ...defaults.stand };
  if (
    s.version !== 1 ||
    !Array.isArray(s.sites) ||
    !s.colors ||
    !Array.isArray(s.nudges) ||
    !s.nudges.every((n) => (nudges as readonly string[]).includes(n)) ||
    !Array.isArray(s.alternatives) ||
    !s.alternatives.every((a) => typeof a === "string" && a.length > 0 && a.length <= 200) ||
    typeof s.show?.badge !== "boolean" ||
    typeof s.show.page !== "boolean" ||
    typeof s.inherit !== "boolean" ||
    typeof s.stand.on !== "boolean" ||
    typeof s.stand.forward !== "boolean" ||
    !Number.isFinite(s.stand.minutes) ||
    s.stand.minutes < STAND_MIN ||
    s.stand.minutes > STAND_MAX ||
    (s.nap && !(dayKey.test(s.nap.from) && dayKey.test(s.nap.to))) ||
    (s.held && !(dayKey.test(s.held.day) && Array.isArray(s.held.sites))) ||
    !["background", "surface", "text", "accent"].every((k) => hexColor.test(s.colors[k] ?? ""))
  )
    throw Error("Unsupported or invalid settings");
  checkSites(s.sites);
  if (s.held) checkSites(s.held.sites);
  return s;
}
function checkSites(sites: Site[]) {
  const ids = new Set<string>();
  for (const site of sites) {
    if (
      typeof site.id !== "string" ||
      ids.has(site.id) ||
      !Array.isArray(site.targets) ||
      !site.targets.length ||
      !site.targets.every((t) => typeof t === "string" && normalize(t) === t) ||
      !validPolicy(site.policy) ||
      (site.trial !== undefined && !dayKey.test(site.trial)) ||
      !Array.isArray(site.windows)
    )
      throw Error("Invalid site settings");
    ids.add(site.id);
    for (const w of site.windows)
      if (
        !Array.isArray(w.days) ||
        !w.days.length ||
        !w.days.every((d) => Number.isInteger(d) && d >= 0 && d < 7) ||
        ![w.start, w.end].every((t) => clockTime.test(t)) ||
        w.start === w.end ||
        !validPolicy(w.policy)
      )
        throw Error("Invalid schedule");
  }
}

// Picks a random enabled nudge, avoiding an immediate repeat when there is a choice.
export function pickNudge(enabled: Nudge[], last?: Nudge, random = Math.random()): Nudge {
  const pool = enabled.length > 1 ? enabled.filter((n) => n !== last) : enabled;
  return pool[Math.floor(random * pool.length)] ?? "breathe";
}

// Fits the 4-character toolbar badge: 7m, 1h05, 12h.
export function short(ms: number) {
  const m = Math.floor(ms / 60000),
    h = Math.floor(m / 60);
  return h ? (h < 10 ? `${h}h${String(m % 60).padStart(2, "0")}` : `${h}h`) : `${m}m`;
}
