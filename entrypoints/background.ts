import {
  validateSettings,
  defaults,
  siteFor,
  policyFor,
  day,
  dayBegan,
  addDays,
  inForce,
  allowance,
  moreWait,
  trialDue,
  pickNudge,
  short,
  KEEP_DAYS,
  MORE_MINUTES,
  VISITS,
  type ActiveSite,
  type Entry,
  type Nudge,
  type Settings,
} from "../lib/model";
import { feedFor, type FeedRule } from "../lib/feeds";
import { prune, type Kept, type Page } from "../lib/gate";
import { IDLE_SECONDS, isCall, sit, SNOOZE_MINUTES, type Sitting } from "../lib/stand";

const webUrl = /^https?:\/\//i;

type Usage = Record<string, Record<string, number>>;
type Gated = { id: number; url: string };
type Grant = { site: string; last: number; until?: number; minutes?: number };
type Session = {
  grants: Record<number, Grant>;
  pauses: Record<
    number,
    { url: string; since: number; nudge: Nudge; site: string; ended?: number }
  >;
  // Extra time per site: ready once the wait is over, until when it runs out.
  more: Record<string, { ready: number; until?: number }>;
  // The last warning shown per tab, in minutes.
  warned: Record<number, number>;
  // Visits that just ran out, so the gate can say so.
  ended: Record<number, { minutes: number; at: number }>;
  lastNudge?: Nudge;
  active: string[];
  checkpoint: number;
};
export default defineBackground(() => {
  let queue: Promise<unknown> = Promise.resolve();
  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = queue.then(operation);
    queue = next.catch(console.error);
    return next;
  }
  async function state() {
    const local = await browser.storage.local.get(["settings", "usage", "log"]);
    const stored = await browser.storage.session.get("runtime");
    return {
      settings: validateSettings(local.settings ?? structuredClone(defaults)),
      usage: (local.usage as Usage) ?? {},
      log: (local.log as Entry[]) ?? [],
      session: {
        grants: {},
        pauses: {},
        more: {},
        warned: {},
        ended: {},
        active: [],
        checkpoint: Date.now(),
        ...(stored.runtime as Partial<Session>),
      } as Session,
    };
  }
  // Milliseconds left for a site today, counting any extra time. Nothing left means blocked.
  function leftFor(site: ActiveSite, usage: Usage, session: Session, now: number) {
    return Math.max(
      allowance(policyFor(site), usage[day()]?.[site.id] ?? 0),
      (session.more[site.id]?.until ?? 0) - now,
    );
  }
  async function reconcile() {
    const { settings, usage, log, session } = await state();
    const now = Date.now();
    const sites = inForce(settings);
    const logged = log.length;
    const gap = now - session.checkpoint;
    // shortcut: delayed checkpoints are discarded to avoid charging sleep, use platform suspend events if exact accounting becomes necessary.
    const elapsed = gap >= 0 && gap <= 60000 ? gap : 0;
    if (elapsed) {
      const began = dayBegan().getTime();
      for (const id of session.active) {
        const current = Math.min(elapsed, now - began);
        const today = (usage[day()] ??= {});
        today[id] = (today[id] ?? 0) + current;
        if (elapsed > current) {
          const previous = (usage[day(new Date(began - 1))] ??= {});
          previous[id] = (previous[id] ?? 0) + elapsed - current;
        }
      }
    }
    const tabs = await browser.tabs.query({});
    const focus = await browser.windows.getLastFocused();
    const idle = await browser.idle.queryState(300);
    const active = new Set<string>();
    for (const tab of tabs) {
      const site = siteFor(tab.url ?? "", sites);
      // Someone who walked away from a silent page isn't using it; a playing video may well be watched.
      if (
        site &&
        idle !== "locked" &&
        ((tab.active &&
          tab.windowId === focus.id &&
          focus.focused &&
          (idle === "active" || tab.audible)) ||
          (tab.audible && !tab.mutedInfo?.muted))
      ) {
        active.add(site.id);
        const grant = tab.id === undefined ? undefined : session.grants[tab.id];
        if (grant?.site === site.id) grant.last = now;
      }
    }
    for (const [key, grant] of Object.entries(session.grants))
      if (
        !tabs.some((t) => t.id === Number(key)) ||
        now - grant.last >= 300000 ||
        now >= (grant.until ?? Infinity)
      ) {
        if (grant.minutes && now >= (grant.until ?? Infinity))
          session.ended[Number(key)] = { minutes: grant.minutes, at: now };
        delete session.grants[Number(key)];
      }
    // Closing the gate or going elsewhere from it is walking away, whether or not "leave" was used.
    for (const [key, pause] of Object.entries(session.pauses)) {
      const tab = tabs.find((t) => t.id === Number(key));
      if (tab && (!tab.url || tab.url === pause.url || tab.url === gateUrl(pause.url))) continue;
      log.push({ t: now, site: pause.site, kind: "leave", nudge: pause.nudge });
      delete session.pauses[Number(key)];
    }
    for (const [key, more] of Object.entries(session.more))
      // Extra time that nobody picked up is dropped, so a wait can't be saved for later.
      if (now >= (more.until ?? more.ready + 600000)) delete session.more[key];
    for (const record of [session.warned, session.ended])
      for (const key of Object.keys(record))
        if (!tabs.some((t) => t.id === Number(key))) delete record[Number(key)];
    const cutoff = addDays(1 - KEEP_DAYS);
    for (const date of Object.keys(usage)) if (date < cutoff) delete usage[date];
    const kept = log.filter((e) => day(new Date(e.t)) >= cutoff);
    const rules: Parameters<
      typeof browser.declarativeNetRequest.updateDynamicRules
    >[0]["addRules"] = [];
    const allowances: typeof rules = [];
    const gated: Gated[] = [];
    let id = 1,
      allowId = 100000;
    for (const site of sites) {
      const policy = policyFor(site);
      const left = leftFor(site, usage, session, now);
      const blocked = left <= 0;
      for (const target of site.targets) {
        const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regexFilter = `^https?://([^/]+\\.)?${escaped}([/?#].*)?$`;
        const priority = target.length * 10;
        rules.push({
          id: id++,
          priority: priority + (blocked ? 2 : 0),
          action:
            blocked || policy.pause
              ? {
                  type: "redirect",
                  redirect: {
                    regexSubstitution: gateUrl("\\0"),
                  },
                }
              : { type: "allow" },
          condition: {
            regexFilter,
            isUrlFilterCaseSensitive: false,
            resourceTypes: ["main_frame"],
          },
        });
        if (!blocked)
          for (const [tabId, grant] of Object.entries(session.grants))
            if (grant.site === site.id)
              allowances.push({
                id: allowId++,
                priority: priority + 1,
                action: { type: "allow" },
                condition: {
                  tabIds: [Number(tabId)],
                  regexFilter,
                  isUrlFilterCaseSensitive: false,
                  resourceTypes: ["main_frame"],
                },
              });
      }
      for (const tab of tabs) {
        if (tab.id === undefined || siteFor(tab.url ?? "", sites)?.id !== site.id) continue;
        if (blocked || (policy.pause && session.grants[tab.id]?.site !== site.id)) {
          active.delete(site.id);
          gated.push({ id: tab.id, url: tab.url! });
          continue;
        }
        if (!tab.active) continue;
        const ends = Math.min(left, (session.grants[tab.id]?.until ?? Infinity) - now);
        // Checked every 30 seconds, so the last warning leaves at least a full minute.
        const level = ends <= 90000 ? 1 : ends <= 330000 ? 5 : 0;
        const shown = session.warned[tab.id];
        if (!level) delete session.warned[tab.id];
        else if (!shown || level < shown) {
          session.warned[tab.id] = level;
          void browser.scripting
            .executeScript({
              target: { tabId: tab.id },
              injectImmediately: true,
              func: warn,
              args: [
                level === 1
                  ? "about a minute left. finish up, and save what you're writing."
                  : "about 5 minutes left.",
                settings.colors,
                level === 1 ? 120000 : 12000,
              ],
            })
            .catch(() => {});
        }
      }
    }
    await remember(tabs, sites, gated);
    // Fails if the tab just closed or is being dragged; the next reconcile retries.
    for (const tab of gated)
      await browser.tabs.update(tab.id, { url: gateUrl(tab.url) }).catch(() => {});
    await browser.action.setBadgeBackgroundColor({ color: settings.colors.accent! });
    await browser.action.setBadgeTextColor?.({ color: settings.colors.background! });
    for (const tab of tabs) {
      if (!tab.active || tab.id === undefined) continue;
      const site = siteFor(tab.url ?? "", sites);
      const spent = site ? short(usage[day()]?.[site.id] ?? 0) : "";
      // A question mark means the popup has a budget to suggest.
      const badge = site && trialDue(site) ? "?" : settings.show.badge ? spent : "";
      await browser.action.setBadgeText({ tabId: tab.id, text: badge }).catch(() => {});
      if (!site) continue;
      const policy = policyFor(site);
      const label = policy.mode === "limit" ? `${spent} / ${short(policy.minutes * 60000)}` : spent;
      // Not awaited: a slow page must not hold up the queue, which gates wait on for an answer.
      // Fails on tabs we just redirected or lost access to; the next reconcile retries.
      void browser.scripting
        .executeScript({
          target: { tabId: tab.id },
          injectImmediately: true,
          func: overlay,
          args: [settings.show.page ? `${label} today` : "", settings.colors],
        })
        .catch(() => {});
    }
    for (const tab of tabs) {
      const site = siteFor(tab.url ?? "", sites);
      // Active tabs always get a call so a same-page navigation off the site regains color.
      if (tab.id === undefined || (!site && !tab.active)) continue;
      const policy = site && policyFor(site);
      void browser.scripting
        .executeScript({
          target: { tabId: tab.id },
          injectImmediately: true,
          func: grey,
          args: [!!policy?.grey],
        })
        .catch(() => {});
      const rule = feedFor(tab.url ?? "");
      if (rule)
        void browser.scripting
          .executeScript({
            target: { tabId: tab.id },
            injectImmediately: true,
            func: feed,
            args: [policy?.hide ? rule : null],
          })
          .catch(() => {});
    }
    await browser.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: (await browser.declarativeNetRequest.getDynamicRules()).map((r) => r.id),
      addRules: rules,
    });
    await browser.declarativeNetRequest.updateSessionRules({
      removeRuleIds: (await browser.declarativeNetRequest.getSessionRules()).map((r) => r.id),
      addRules: allowances,
    });
    await browser.storage.local.set({
      usage,
      ...((log.length !== logged || kept.length !== log.length) && { log: kept }),
    });
    await browser.storage.session.set({
      runtime: { ...session, active: [...active], checkpoint: now },
    });
  }
  // Remembers what each watched tab shows, so its gate can say which page it was.
  // Kept apart from the runtime state, which is rewritten far more often. The gate reads it directly.
  async function remember(tabs: Browser.tabs.Tab[], sites: ActiveSite[], gated: Gated[]) {
    const stored = await browser.storage.session.get("pages");
    const pages = (stored.pages as Record<number, Page>) ?? {};
    let changed = false;
    for (const key of Object.keys(pages))
      if (!tabs.some((t) => t.id === Number(key))) {
        delete pages[Number(key)];
        changed = true;
      }
    for (const { id, url, title } of tabs) {
      if (id === undefined || !url || !title || !siteFor(url, sites)) continue;
      if (pages[id]?.url === url && pages[id].title === title) continue;
      pages[id] = { url, title };
      changed = true;
    }
    await Promise.all(
      gated.map(async ({ id, url }) => {
        const image = await pictureOf(id);
        if (!image || pages[id]?.url !== url) return;
        pages[id].image = image;
        changed = true;
      }),
    );
    // Only a nicety: running out of room must not stop the gate.
    if (changed) await browser.storage.session.set({ pages }).catch(console.error);
    await keep(tabs, pages, gated).catch(console.error);
  }
  // Session storage is lost when the browser closes, and Firefox doesn't restore a tab's own storage
  // once it holds more than 2048 characters, which any picture does. So gated pages also go to disk.
  async function keep(tabs: Browser.tabs.Tab[], pages: Record<number, Page>, gated: Gated[]) {
    const now = Date.now();
    const fresh: Kept = {};
    for (const { id, url } of gated) {
      const page = pages[id];
      // Private tabs leave nothing behind.
      if (page?.url !== url || tabs.find((t) => t.id === id)?.incognito) continue;
      // Of two tabs on the same page, one with a picture wins.
      if (page.image || !fresh[url]) fresh[url] = { ...page, at: now };
    }
    if (!Object.keys(fresh).length) return;
    const stored = await browser.storage.local.get("kept");
    const prefix = gateUrl("");
    const open = new Set(
      tabs.flatMap((t) => (t.url?.startsWith(prefix) ? [t.url.slice(prefix.length)] : [])),
    );
    const kept = prune({ ...(stored.kept as Kept), ...fresh }, open, now);
    await browser.storage.local.set({ kept });
  }
  // Counts the time at the computer, in any app, and asks to stand up when there was enough of it.
  async function watchSitting() {
    const { settings } = await state();
    const stored = await browser.storage.session.get("stand");
    const before = stored.stand as Sitting | undefined;
    if (!settings.stand.on) {
      if (before) await browser.storage.session.remove("stand");
      return;
    }
    const now = Date.now();
    const tabs = await browser.tabs.query({});
    const focus = await browser.windows.getLastFocused();
    const idle = await browser.idle.queryState(IDLE_SECONDS);
    // Nobody touches the mouse during a video or a call. Music in a background tab says nothing.
    const watching =
      focus.state !== "minimized" &&
      tabs.some((t) => t.active && t.windowId === focus.id && t.audible && !t.mutedInfo?.muted);
    // Only full screen with sound: some people keep their browser in full screen all day.
    const heard =
      (watching && focus.state === "fullscreen") ||
      tabs.some((t) => t.audible && isCall(t.url ?? ""));
    // Calls and films have silences, so they count for two more minutes.
    const busy = heard ? now : before?.busy;
    const engaged = busy !== undefined && now - busy < 120000;
    // Once the page is open, not even touching it does look like someone left.
    const elsewhere = !focus.focused && before?.tab === undefined && (await blind());
    const here = watching || engaged || elsewhere;
    const s = sit(before, now, idle === "idle" && here ? "active" : idle);
    if (busy !== undefined) s.busy = busy;
    if (s.tab !== undefined) {
      const tab = tabs.find((t) => t.id === s.tab);
      // A new tab has no address yet. One that went elsewhere is no longer ours to close.
      const open = tab && (!tab.url || tab.url === "about:blank" || tab.url === standUrl());
      // Whoever was away this long has stood up, so there is nothing left to ask.
      if (open && s.rested) await closePage(s.tab).catch(console.error);
      if (!open || s.rested) {
        delete s.tab;
        await browser.notifications?.clear("stand");
      }
    }
    delete s.held;
    if (s.away === undefined && s.sat >= settings.stand.minutes * 60000) {
      if (engaged) s.held = true;
      else {
        const from = tabs.find((t) => t.active && t.windowId === focus.id && !t.incognito);
        s.tab = await askToStand(s.tab, from, focus, settings);
        // Goes on counting, so a tab left open and ignored comes back after another round.
        s.sat = 0;
      }
    }
    await browser.storage.session.set({ stand: s });
  }
  // Goes back to the interrupted tab. Left alone, the browser may pick one that was opened from it.
  async function closePage(id: number) {
    const { active, openerTabId } = await browser.tabs.get(id);
    if (active && openerTabId !== undefined)
      await browser.tabs.update(openerTabId, { active: true }).catch(() => {});
    await browser.tabs.remove(id);
  }
  async function askToStand(
    open: number | undefined,
    from: Browser.tabs.Tab | undefined,
    focus: Browser.windows.Window,
    settings: Settings,
  ) {
    const page = { url: standUrl(), active: true };
    const tab =
      open !== undefined
        ? await browser.tabs.update(open, { active: true })
        : // With an opener, closing the page leads back to it. Not every window can hold one.
          await browser.tabs
            .create({ ...page, windowId: from?.windowId, openerTabId: from?.id })
            .catch(() => browser.tabs.create(page));
    // The tab alone goes unseen while another app is in front.
    if (!focus.focused) {
      // Missing unless the permission was given.
      await browser.notifications
        ?.create("stand", {
          type: "basic",
          iconUrl: browser.runtime.getURL("/icon/128.png"),
          title: "Time to stand up",
          message: `That was ${settings.stand.minutes} minutes of sitting. Walk a little, your back will like it.`,
        })
        .catch(console.error);
      if (settings.stand.forward && tab?.windowId !== undefined)
        await browser.windows.update(tab.windowId, { focused: true }).catch(console.error);
    }
    return tab?.id ?? open;
  }
  // The API only appears once its permission is given, which can happen at any time.
  let listening = false;
  function listenForClicks() {
    if (listening || !browser.notifications) return;
    listening = true;
    browser.notifications.onClicked.addListener((id) => {
      if (id !== "stand") return;
      void serialize(async () => {
        await browser.notifications.clear(id);
        const { stand } = await browser.storage.session.get("stand");
        const open = (stand as Sitting | undefined)?.tab;
        if (open === undefined) return;
        const tab = await browser.tabs.update(open, { active: true });
        if (tab) await browser.windows.update(tab.windowId, { focused: true });
      });
    });
  }
  const run = () => {
    void serialize(reconcile);
    void serialize(watchSitting);
  };
  browser.runtime.onMessage.addListener((message, sender) =>
    serialize(async () => {
      if (sender.url === standUrl() && sender.tab?.id !== undefined) {
        const { settings } = await state();
        const { stand } = await browser.storage.session.get("stand");
        // Skipping leaves the count alone: it started over when the page opened.
        const sat = { stood: 0, snooze: (settings.stand.minutes - SNOOZE_MINUTES) * 60000 }[
          message?.type as string
        ];
        if (stand && sat !== undefined)
          await browser.storage.session.set({
            stand: { ...(stand as Sitting), sat, seen: Date.now(), away: undefined },
          });
        await closePage(sender.tab.id);
        return;
      }
      if (
        sender.tab?.id === undefined ||
        !sender.url?.startsWith(gateUrl("")) ||
        !message ||
        typeof message.url !== "string" ||
        sender.url.slice(sender.url.indexOf("#") + 1) !== message.url
      )
        return;
      await reconcile();
      const { settings, usage, log, session } = await state();
      const now = Date.now(),
        id = sender.tab.id;
      const feeling =
        typeof message.feeling === "string" ? message.feeling.trim().slice(0, 200) : "";
      const site = siteFor(message.url, inForce(settings));
      if (message.type === "leave") {
        const pause = session.pauses[id];
        if (!pause) return;
        delete session.pauses[id];
        log.push({
          t: now,
          site: pause.site,
          kind: "leave",
          nudge: pause.nudge,
          ...(feeling && { feeling }),
        });
        await browser.storage.local.set({ log });
        await browser.storage.session.set({ runtime: session });
        return;
      }
      if (!site) {
        // No longer watched, so there is nothing left to gate.
        if (!webUrl.test(message.url)) return { blocked: true };
        await browser.tabs.update(id, { url: message.url });
        return { blocked: false };
      }
      // Lets this tab through until a deadline, and remembers that it did.
      const enter = async (entry: Omit<Entry, "t" | "site">, minutes: number) => {
        session.grants[id] = { site: site.id, last: now, minutes, until: now + minutes * 60000 };
        // Five minutes chosen a moment ago need no "five minutes left".
        if (minutes <= 5) session.warned[id] = 5;
        else delete session.warned[id];
        delete session.pauses[id];
        delete session.ended[id];
        log.push({ t: now, site: site.id, minutes, ...entry });
        await browser.storage.local.set({ log });
        await browser.storage.session.set({ runtime: session });
        await reconcile();
        await browser.tabs.update(id, { url: message.url });
        return { blocked: false };
      };
      const policy = policyFor(site);
      if (leftFor(site, usage, session, now) <= 0) {
        // Leaving a blocked page isn't walking away from a choice, so its nudge is dropped uncounted.
        if (session.pauses[id]) {
          delete session.pauses[id];
          await browser.storage.session.set({ runtime: session });
        }
        const taken = log.filter(
          (e) => e.kind === "more" && e.site === site.id && day(new Date(e.t)) === day(),
        ).length;
        const wait = moreWait(policy.mode, taken);
        if (message.type === "more") {
          const more = session.more[site.id];
          if (more && now >= more.ready) {
            more.until = now + MORE_MINUTES * 60000;
            return enter({ kind: "more" }, MORE_MINUTES);
          }
          if (!more) {
            session.more[site.id] = { ready: now + wait * 60000 };
            await browser.storage.session.set({ runtime: session });
          }
        }
        return {
          blocked: true,
          mode: policy.mode,
          wait,
          ready: session.more[site.id]?.ready,
          eases: allowed(settings, site.id, usage),
        };
      }
      // A tab opened from one that already passed the nudge inherits its grant, deadline included.
      const opener = session.grants[sender.tab.openerTabId ?? -1];
      if (message.type === "pause" && settings.inherit && opener?.site === site.id) {
        session.grants[id] = { ...opener, last: now };
        await browser.storage.session.set({ runtime: session });
        await reconcile();
        await browser.tabs.update(id, { url: message.url });
        return { blocked: false };
      }
      // "check" is an open gate asking again; unlike "pause" it never moves the tab on by itself.
      if (message.type === "pause" || message.type === "check") {
        // Reloading the gate keeps its nudge, so the breathing wait can't be re-rolled away.
        if (session.pauses[id]?.url !== message.url) {
          const nudge = pickNudge(settings.nudges, session.lastNudge);
          const ended = session.ended[id];
          session.pauses[id] = {
            url: message.url,
            since: now,
            nudge,
            site: site.id,
            ...(ended && now - ended.at < 60000 && { ended: ended.minutes }),
          };
          delete session.ended[id];
          session.lastNudge = nudge;
        }
        await browser.storage.session.set({ runtime: session });
        const { nudge, ended } = session.pauses[id]!;
        return { blocked: false, nudge, ended };
      }
      const pause = session.pauses[id];
      if (
        message.type === "continue" &&
        pause !== undefined &&
        pause.url === message.url &&
        (pause.nudge !== "breathe" || now - pause.since >= 10000) &&
        VISITS.includes(message.minutes)
      )
        return enter(
          { kind: "visit", nudge: pause.nudge, ...(feeling && { feeling }) },
          message.minutes,
        );
    }),
  );
  browser.alarms.create("checkpoint", { periodInMinutes: 0.5 });
  browser.alarms.onAlarm.addListener(run);
  browser.tabs.onActivated.addListener(run);
  browser.tabs.onUpdated.addListener(run);
  browser.tabs.onRemoved.addListener(run);
  browser.windows.onFocusChanged.addListener(run);
  browser.idle.onStateChanged.addListener(run);
  browser.webNavigation.onHistoryStateUpdated.addListener(run);
  browser.webNavigation.onReferenceFragmentUpdated.addListener(run);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) run();
  });
  browser.permissions.onRemoved.addListener(run);
  browser.permissions.onAdded.addListener(listenForClicks);
  listenForClicks();
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "install") void browser.runtime.openOptionsPage();
  });
  browser.runtime.onStartup.addListener(() => {
    void serialize(async () => {
      await browser.storage.session.clear();
      await reconcile();
    });
    void serialize(watchSitting);
  });
  run();
});

const gateUrl = (url: string) => browser.runtime.getURL("/gate.html") + "#" + url;
// Firefox on Linux often only notices input in its own windows (always on Wayland, except GNOME),
// so work in another app looks the same as nobody being there.
const blind = async () =>
  browser.runtime.getURL("/").startsWith("moz-extension:") &&
  (await browser.runtime.getPlatformInfo()).os === "linux";
const standUrl = () => browser.runtime.getURL("/stand.html");

// Whether the rules as saved would let a site through, though today's still don't.
function allowed(settings: Settings, id: string, usage: Usage) {
  const saved = settings.sites.find((s) => s.id === id);
  return !saved || allowance(policyFor(saved), usage[day()]?.[id] ?? 0) > 0;
}

// A picture of a tab about to be gated. Slow or sleeping pages go without, as the queue waits for this.
async function pictureOf(tabId: number) {
  const shot = browser.scripting
    .executeScript({ target: { tabId }, injectImmediately: true, func: picture })
    .then(([frame]) => frame?.result)
    .catch(() => undefined);
  return Promise.race([
    shot,
    new Promise<undefined>((resolve) => setTimeout(resolve, 400, undefined)),
  ]);
}

// Runs inside the page: a small copy of the biggest video or image in view, if the site allows copying it.
async function picture() {
  const visible = (element: Element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const width = Math.min(right, innerWidth) - Math.max(left, 0),
      height = Math.min(bottom, innerHeight) - Math.max(top, 0);
    return width > 0 && height > 0 ? width * height : 0;
  };
  const draw = (source: CanvasImageSource, width: number, height: number) => {
    const scale = Math.min(1, 320 / width, 180 / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.7);
  };
  let best: HTMLVideoElement | HTMLImageElement | undefined,
    most = 20000; // Leaves out avatars and icons.
  for (const element of document.querySelectorAll<HTMLVideoElement | HTMLImageElement>(
    "video, img",
  )) {
    const area = visible(element);
    if (area > most) [best, most] = [element, area];
  }
  try {
    if (best instanceof HTMLVideoElement)
      return best.readyState > 1 ? draw(best, best.videoWidth, best.videoHeight) : undefined;
    if (!best) return;
    // Images from another host can only be copied when loaded again with its consent.
    const copy = new Image();
    copy.crossOrigin = "anonymous";
    await new Promise((resolve, reject) => {
      copy.addEventListener("load", resolve);
      copy.addEventListener("error", reject);
      copy.src = best.currentSrc;
    });
    return draw(copy, copy.naturalWidth, copy.naturalHeight);
  } catch {
    return;
  }
}

// Runs inside the page: hides its feed, or shows it again.
function feed(rule: FeedRule | null) {
  const id = "nukoblock-feed";
  const style = document.getElementById(id);
  if (!rule) return style?.remove();
  if (rule.to && location.pathname === rule.path) {
    // If the site sends us straight back, let it, rather than bouncing forever.
    const last = "nukoblock-from";
    const [path, at] = (sessionStorage.getItem(last) ?? "").split(" ");
    if (path !== rule.path || Date.now() - Number(at) > 10000) {
      sessionStorage.setItem(last, `${rule.path} ${Date.now()}`);
      return location.replace(rule.to);
    }
  }
  if (style) {
    if (style.textContent !== rule.css) style.textContent = rule.css;
    return;
  }
  const s = document.createElement("style");
  s.id = id;
  s.textContent = rule.css;
  document.documentElement.append(s);
}

// Runs inside the page: says the visit is nearly over, for a while.
function warn(text: string, colors: Record<string, string>, ms: number) {
  const id = "nukoblock-warning";
  document.getElementById(id)?.remove();
  const host = document.createElement("div");
  host.id = id;
  host.style.cssText =
    "all:initial;position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none";
  const box = document.createElement("div");
  box.setAttribute("role", "status");
  box.style.cssText = `font:15px/1.5 ui-monospace,Menlo,Consolas,monospace;padding:10px 16px;background:${colors.background};color:${colors.text};border:1px solid ${colors.accent}`;
  box.textContent = `=^.^= ${text}`;
  host.attachShadow({ mode: "open" }).append(box);
  document.documentElement.append(host);
  setTimeout(() => host.remove(), ms);
}

// Runs inside the page: turns it greyscale, or back to color.
function grey(on: boolean) {
  const id = "nukoblock-grey";
  const style = document.getElementById(id);
  if (!on) return style?.remove();
  if (style) return;
  const s = document.createElement("style");
  s.id = id;
  s.textContent = "html{filter:grayscale(1)!important}";
  document.documentElement.append(s);
}

// Runs inside the page: draws (or with empty text, removes) the corner timer.
function overlay(text: string, colors: Record<string, string>) {
  const id = "nukoblock-timer";
  let host = document.getElementById(id);
  if (!text) return host?.remove();
  if (!host) {
    host = document.createElement("div");
    host.id = id;
    host.style.cssText =
      "all:initial;position:fixed;top:8px;right:8px;z-index:2147483647;pointer-events:none";
    host.attachShadow({ mode: "open" }).append(document.createElement("div"));
    document.documentElement.append(host);
  }
  const box = host.shadowRoot!.firstElementChild as HTMLElement;
  box.style.cssText = `font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;padding:4px 8px;opacity:.9;background:${colors.background};color:${colors.text};border:1px solid ${colors.accent}`;
  box.textContent = `=^.^= ${text}`;
}
