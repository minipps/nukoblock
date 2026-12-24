import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { day, defaults } from "../lib/model";

let local: Record<string, any>, session: Record<string, any>, tabs: any[], alarm: () => void;
const event = () => ({ addListener: vi.fn<() => void>() });
const flush = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 12, 12));
  local = {
    settings: {
      ...defaults,
      sites: [
        {
          id: "video",
          targets: ["youtube.com"],
          policy: { mode: "limit", minutes: 30, pause: false },
          windows: [],
        },
      ],
    },
  };
  session = {};
  tabs = [
    {
      id: 1,
      url: "https://youtube.com/watch?v=1",
      active: true,
      windowId: 1,
      audible: true,
    },
    {
      id: 2,
      url: "https://youtube.com/watch?v=2",
      active: false,
      windowId: 1,
      audible: true,
    },
  ];
  const store = (data: Record<string, any>) => ({
    get: async () => structuredClone(data),
    set: async (value: any) => Object.assign(data, structuredClone(value)),
    clear: async () => {
      for (const key of Object.keys(data)) delete data[key];
    },
  });
  vi.stubGlobal("defineBackground", (fn: () => void) => fn());
  vi.stubGlobal("browser", {
    storage: {
      local: store(local),
      session: store(session),
      onChanged: event(),
    },
    tabs: {
      query: async () => tabs,
      onActivated: event(),
      onUpdated: event(),
      onRemoved: event(),
      update: vi.fn<() => Promise<void>>(async () => {}),
    },
    windows: {
      getLastFocused: async () => ({ id: 1, focused: true }),
      onFocusChanged: event(),
    },
    idle: { queryState: async () => "active", onStateChanged: event() },
    declarativeNetRequest: {
      getDynamicRules: async () => [],
      getSessionRules: async () => [],
      updateDynamicRules: vi.fn<() => void>(),
      updateSessionRules: vi.fn<() => void>(),
    },
    runtime: {
      getURL: (path: string) => "chrome-extension://test" + path,
      onMessage: event(),
      onStartup: event(),
      onInstalled: event(),
      openOptionsPage: vi.fn<() => Promise<void>>(async () => {}),
    },
    alarms: {
      create: vi.fn<() => void>(),
      onAlarm: {
        addListener: (fn: () => void) => {
          alarm = fn;
        },
      },
    },
    webNavigation: {
      onHistoryStateUpdated: event(),
      onReferenceFragmentUpdated: event(),
    },
    permissions: { onRemoved: event() },
    action: {
      setBadgeText: vi.fn<() => Promise<void>>(async () => {}),
      setBadgeBackgroundColor: vi.fn<() => void>(),
      setBadgeTextColor: vi.fn<() => void>(),
    },
    scripting: { executeScript: vi.fn<() => Promise<unknown[]>>(async () => []) },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("counts audible background tabs once per site and excludes delayed sleep intervals", async () => {
  await import("../entrypoints/background");
  await flush();
  tabs.forEach((t) => (t.active = false));
  vi.advanceTimersByTime(30000);
  alarm();
  await flush();
  expect(local.usage[day()].video).toBe(30000);
  vi.advanceTimersByTime(30000);
  alarm();
  await flush();
  expect(local.usage[day()].video).toBe(60000);
  vi.advanceTimersByTime(3600000);
  alarm();
  await flush();
  expect(local.usage[day()].video).toBe(60000);
});
it("does not count muted background playback", async () => {
  tabs.forEach((t) => {
    t.active = false;
    t.mutedInfo = { muted: true };
  });
  await import("../entrypoints/background");
  await flush();
  vi.advanceTimersByTime(30000);
  alarm();
  await flush();
  expect(local.usage[day()]?.video ?? 0).toBe(0);
});
it("lets a 'how long' nudge through only with a duration, then sends the tab back", async () => {
  local.settings.sites[0].policy.pause = true;
  local.settings.nudges = ["duration"];
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  const handler = b.runtime.onMessage.addListener.mock.calls[0][0];
  const url = "https://youtube.com/watch?v=1";
  const sender = { tab: { id: 1 }, url: "chrome-extension://test/gate.html#" + url };
  expect(await handler({ type: "pause", url }, sender)).toEqual({
    blocked: false,
    nudge: "duration",
  });
  await handler({ type: "continue", url }, sender);
  expect(session.runtime.grants[1]).toBeUndefined();
  await handler({ type: "continue", url, minutes: 5 }, sender);
  expect(session.runtime.grants[1].until).toBe(Date.now() + 300000);
  b.tabs.update.mockClear();
  vi.advanceTimersByTime(300000);
  alarm();
  await flush();
  expect(session.runtime.grants[1]).toBeUndefined();
  expect(b.tabs.update).toHaveBeenCalledWith(1, {
    url: "chrome-extension://test/gate.html#" + url,
  });
});
it("lets tabs opened from a granted tab skip the nudge, keeping its deadline", async () => {
  local.settings.sites[0].policy.pause = true;
  local.settings.nudges = ["duration"];
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  const handler = b.runtime.onMessage.addListener.mock.calls[0][0];
  const gate = "chrome-extension://test/gate.html#";
  const url = "https://youtube.com/watch?v=1";
  await handler({ type: "pause", url }, { tab: { id: 1 }, url: gate + url });
  await handler({ type: "continue", url, minutes: 5 }, { tab: { id: 1 }, url: gate + url });
  const child = "https://youtube.com/watch?v=3";
  tabs.push({ id: 3, url: gate + child, openerTabId: 1, windowId: 1 });
  expect(
    await handler(
      { type: "pause", url: child },
      { tab: { id: 3, openerTabId: 1 }, url: gate + child },
    ),
  ).toEqual({ blocked: false });
  expect(session.runtime.grants[3]).toMatchObject({ site: "video", until: Date.now() + 300000 });
  expect(b.tabs.update).toHaveBeenCalledWith(3, { url: child });
  tabs.push({ id: 4, url: gate + child, openerTabId: 2, windowId: 1 });
  expect(
    await handler(
      { type: "pause", url: child },
      { tab: { id: 4, openerTabId: 2 }, url: gate + child },
    ),
  ).toMatchObject({ nudge: "duration" });
  local.settings.inherit = false;
  tabs.push({ id: 5, url: gate + child, openerTabId: 1, windowId: 1 });
  expect(
    await handler(
      { type: "pause", url: child },
      { tab: { id: 5, openerTabId: 1 }, url: gate + child },
    ),
  ).toMatchObject({ nudge: "duration" });
});
it("greys out every tab of a site whose current policy says so", async () => {
  local.settings.sites[0].policy.grey = true;
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  for (const tabId of [1, 2])
    expect(b.scripting.executeScript).toHaveBeenCalledWith(
      expect.objectContaining({ target: { tabId }, args: [true] }),
    );
});
it("shows today's time in the badge and, when enabled, on the page", async () => {
  local.usage = { [day()]: { video: 65 * 60000 } };
  local.settings.show = { badge: true, page: true };
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  expect(b.action.setBadgeText).toHaveBeenCalledWith({ tabId: 1, text: "1h05" });
  expect(b.action.setBadgeText).not.toHaveBeenCalledWith(expect.objectContaining({ tabId: 2 }));
  expect(b.scripting.executeScript).toHaveBeenCalledWith(
    expect.objectContaining({
      target: { tabId: 1 },
      args: ["1h05 / 30m today", expect.anything()],
    }),
  );
});

const openGate = async (url = "https://youtube.com/watch?v=9") => {
  const gate = "chrome-extension://test/gate.html#" + url;
  tabs = [{ id: 9, url: gate, active: true, windowId: 1 }];
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  const handler = b.runtime.onMessage.addListener.mock.calls[0][0];
  return {
    b,
    ask: (type: string, more = {}) =>
      handler({ type, url, ...more }, { tab: { id: 9 }, url: gate }),
  };
};
it("answers a gate while a script injection into another tab hangs", async () => {
  local.settings.sites[0].policy.pause = true;
  local.settings.sites.push({
    id: "news",
    targets: ["reddit.com"],
    policy: { mode: "track", minutes: 30, pause: false },
    windows: [],
  });
  const { b, ask } = await openGate();
  tabs.push({ id: 7, url: "https://reddit.com/", active: true, windowId: 2 });
  b.scripting.executeScript = vi.fn<() => Promise<unknown>>(() => new Promise(() => {}));
  const answer = vi.fn<(value: unknown) => void>();
  void ask("pause").then(answer);
  for (let i = 0; i < 5; i++) await flush();
  expect(answer).toHaveBeenCalledWith(expect.objectContaining({ blocked: false }));
  // One call for the timer, one for grey mode.
  expect(b.scripting.executeScript.mock.calls.length).toBeGreaterThanOrEqual(2);
  for (const [options] of b.scripting.executeScript.mock.calls)
    expect(options).toMatchObject({ injectImmediately: true });
});
it("answers a gate even when other tabs vanish mid-pass", async () => {
  local.settings.sites[0].policy.pause = true;
  const { b, ask } = await openGate();
  tabs.push({ id: 7, url: "https://youtube.com/", active: true, windowId: 2 });
  const gone = async () => {
    throw Error("No tab with id: 7");
  };
  b.tabs.update = vi.fn<() => Promise<void>>(gone);
  b.action.setBadgeText = vi.fn<() => Promise<void>>(gone);
  expect(await ask("pause")).toMatchObject({ blocked: false });
  expect(b.tabs.update).toHaveBeenCalled();
  expect(b.action.setBadgeText).toHaveBeenCalled();
});
it("gates a path target whatever its case instead of calling it blocked", async () => {
  local.settings.sites[0].targets = ["reddit.com/r/foo"];
  local.settings.sites[0].policy.pause = true;
  const { b, ask } = await openGate("https://reddit.com/r/Foo");
  expect(await ask("pause")).toMatchObject({ blocked: false, nudge: expect.any(String) });
  const [{ addRules }] = b.declarativeNetRequest.updateDynamicRules.mock.lastCall;
  expect(addRules[0].condition.isUrlFilterCaseSensitive).toBe(false);
});
it("gives an open gate a fresh answer once the block is lifted", async () => {
  local.settings.sites[0].policy = { mode: "block", minutes: 30, pause: true };
  const { ask } = await openGate();
  expect(await ask("pause")).toMatchObject({ blocked: true, mode: "block" });
  local.settings.sites[0].policy.mode = "limit";
  expect(await ask("check")).toMatchObject({ blocked: false, nudge: expect.any(String) });
});
it("does not move an open gate on when its opener passes later", async () => {
  local.settings.sites[0].policy.pause = true;
  local.settings.nudges = ["feeling"];
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  const handler = b.runtime.onMessage.addListener.mock.calls[0][0];
  const gate = "chrome-extension://test/gate.html#";
  const url = "https://youtube.com/watch?v=1";
  const child = "https://youtube.com/watch?v=3";
  tabs.push({ id: 3, url: gate + child, openerTabId: 1, windowId: 1 });
  const sender = { tab: { id: 3, openerTabId: 1 }, url: gate + child };
  await handler({ type: "pause", url: child }, sender);
  await handler({ type: "pause", url }, { tab: { id: 1 }, url: gate + url });
  await handler({ type: "continue", url, minutes: 5 }, { tab: { id: 1 }, url: gate + url });
  expect(session.runtime.grants[1]).toBeDefined();
  expect(await handler({ type: "check", url: child }, sender)).toMatchObject({ nudge: "feeling" });
  expect(session.runtime.grants[3]).toBeUndefined();
});
it("sends a gate on when its site is no longer watched", async () => {
  local.settings.sites = [];
  const { b, ask } = await openGate();
  expect(await ask("check")).toEqual({ blocked: false });
  expect(b.tabs.update).toHaveBeenCalledWith(9, { url: "https://youtube.com/watch?v=9" });
});

const spend = (minutes: number) => (local.usage = { [day()]: { video: minutes * 60000 } });
const later = async (ms: number) => {
  vi.advanceTimersByTime(ms);
  alarm();
  await flush();
};
it("stops counting a silent page nobody is using, but not a playing one", async () => {
  tabs = [{ id: 1, url: "https://youtube.com/", active: true, windowId: 1 }];
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  b.idle.queryState = async () => "idle";
  await later(30000);
  expect(local.usage[day()].video).toBe(30000);
  await later(30000);
  expect(local.usage[day()].video).toBe(30000);
  tabs[0].audible = true;
  await later(30000);
  await later(30000);
  expect(local.usage[day()].video).toBe(60000);
});
it("splits time at 4:00, not at midnight", async () => {
  vi.setSystemTime(new Date(2026, 10, 12, 23, 59, 50));
  await import("../entrypoints/background");
  await flush();
  await later(20000);
  expect(local.usage).toEqual({ "2026-11-12": { video: 20000 } });
  vi.setSystemTime(new Date(2026, 10, 13, 3, 59, 50));
  await later(0);
  await later(20000);
  expect(local.usage).toEqual({
    "2026-11-12": { video: 30000 },
    "2026-11-13": { video: 10000 },
  });
});
it("makes extra time wait, twice as long each time, then ends it", async () => {
  spend(30);
  const { b, ask } = await openGate();
  const url = "https://youtube.com/watch?v=9";
  expect(await ask("pause")).toMatchObject({ blocked: true, mode: "limit", wait: 1 });
  expect(await ask("more")).toMatchObject({ blocked: true, ready: Date.now() + 60000 });
  await later(59000);
  expect(await ask("more")).toMatchObject({ blocked: true });
  await later(1000);
  expect(await ask("more")).toEqual({ blocked: false });
  expect(b.tabs.update).toHaveBeenLastCalledWith(9, { url });
  tabs[0].url = url;
  b.tabs.update.mockClear();
  await later(290000);
  expect(b.tabs.update).not.toHaveBeenCalled();
  await later(10000);
  expect(b.tabs.update).toHaveBeenCalledWith(9, {
    url: "chrome-extension://test/gate.html#" + url,
  });
  expect(await ask("check")).toMatchObject({ blocked: true, wait: 2 });
  expect(local.log).toMatchObject([{ site: "video", kind: "more", minutes: 5 }]);
});
it("drops extra time nobody came back for", async () => {
  spend(30);
  const { ask } = await openGate();
  await ask("more");
  await later(660000);
  expect(await ask("check")).toMatchObject({ blocked: true, ready: undefined });
});
it("asks blocked sites to wait longer for extra time", async () => {
  local.settings.sites[0].policy.mode = "block";
  const { ask } = await openGate();
  expect(await ask("pause")).toMatchObject({ blocked: true, wait: 5 });
});
it("keeps today's budget when it is raised, and says when that changes", async () => {
  spend(30);
  local.settings.held = { day: day(), sites: structuredClone(local.settings.sites) };
  local.settings.sites[0].policy.minutes = 120;
  const { ask } = await openGate();
  expect(await ask("pause")).toMatchObject({ blocked: true, eases: true });
  vi.setSystemTime(new Date(2026, 10, 13, 4));
  expect(await ask("check")).toMatchObject({ blocked: false });
});
it("warns once at five minutes and once at one, before the tab is sent back", async () => {
  local.settings.sites[0].policy = { mode: "limit", minutes: 60, pause: true };
  local.settings.nudges = ["duration"];
  const { b, ask } = await openGate();
  const url = "https://youtube.com/watch?v=9";
  await ask("pause");
  await ask("continue", { minutes: 15 });
  tabs[0].url = url;
  const warnings = () =>
    b.scripting.executeScript.mock.calls
      .map(([o]: any) => o)
      .filter((o: any) => o.func.name === "warn")
      .map((o: any) => o.args[0]);
  for (let i = 0; i < 18; i++) await later(30000);
  expect(warnings()).toEqual([]);
  for (let i = 0; i < 11; i++) await later(30000);
  expect(warnings()).toEqual([
    expect.stringContaining("5 minutes"),
    expect.stringContaining("a minute"),
  ]);
  await later(30000);
  tabs[0].url = "chrome-extension://test/gate.html#" + url;
  expect(await ask("pause")).toMatchObject({ blocked: false, ended: 15 });
});
it("logs visits, walk-aways and feelings, and forgets them after 90 days", async () => {
  local.settings.sites[0].policy.pause = true;
  local.settings.nudges = ["feeling"];
  local.log = [
    { t: new Date(2026, 7, 14, 12).getTime(), site: "video", kind: "leave" },
    { t: new Date(2026, 7, 15, 12).getTime(), site: "video", kind: "leave" },
  ];
  const { ask } = await openGate();
  await ask("pause");
  await ask("leave", { feeling: "  avoiding an essay " });
  await ask("pause");
  await ask("continue", { minutes: 5, feeling: "bored" });
  expect(local.log).toMatchObject([
    { t: new Date(2026, 7, 15, 12).getTime() },
    { kind: "leave", nudge: "feeling", feeling: "avoiding an essay" },
    { kind: "visit", minutes: 5, feeling: "bored" },
  ]);
});
it("counts closing the gate as walking away, but not closing a blocked one", async () => {
  local.settings.sites[0].policy.pause = true;
  const { ask } = await openGate();
  await ask("pause");
  tabs = [];
  await later(1000);
  expect(local.log).toMatchObject([{ site: "video", kind: "leave" }]);
  spend(30);
  tabs = [{ id: 9, url: "chrome-extension://test/gate.html#https://youtube.com/watch?v=9" }];
  await ask("pause");
  tabs = [];
  await later(1000);
  expect(local.log).toHaveLength(1);
});
it("hides feeds where the policy says so, and brings them back", async () => {
  tabs = [{ id: 1, url: "https://www.youtube.com/", active: true, windowId: 1 }];
  local.settings.sites[0].policy.hide = true;
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  const last = () =>
    b.scripting.executeScript.mock.calls
      .map(([o]: any) => o)
      .filter((o: any) => o.func.name === "feed")
      .at(-1).args[0];
  expect(last()).toMatchObject({ path: "/", css: expect.stringContaining("home is hidden") });
  local.settings.sites[0].policy.hide = false;
  await later(1000);
  expect(last()).toBeNull();
});
it("remembers what a gated tab showed, until the tab closes", async () => {
  const b = (globalThis as any).browser;
  const image = "data:image/jpeg;base64,cat";
  b.scripting.executeScript.mockImplementation(async (o: any) =>
    o.func.name === "picture" ? [{ result: image }] : [],
  );
  const url = tabs[0].url;
  tabs[0].title = "Old video";
  await import("../entrypoints/background");
  await flush();
  tabs[0].title = "Cats being cats";
  await later(1000);
  expect(session.pages).toEqual({ 1: { url, title: "Cats being cats" } });
  spend(30);
  let known: any;
  b.tabs.update.mockImplementation(async () => {
    known ??= structuredClone(session.pages);
  });
  await later(1000);
  expect(known).toEqual({ 1: { url, title: "Cats being cats", image } });
  tabs[0].url = "chrome-extension://test/gate.html#" + url;
  tabs[0].title = "Cats being cats · nukoblock";
  await later(1000);
  expect(session.pages[1].title).toBe("Cats being cats");
  tabs = [];
  await later(1000);
  expect(session.pages).toEqual({});
});
it("keeps gated pages on disk for after a restart, but not private ones", async () => {
  const b = (globalThis as any).browser;
  const image = "data:image/jpeg;base64,cat";
  b.scripting.executeScript.mockImplementation(async (o: any) =>
    o.func.name === "picture" ? [{ result: image }] : [],
  );
  tabs[0].title = "Cats being cats";
  tabs[1].title = "Secret cats";
  tabs[1].incognito = true;
  await import("../entrypoints/background");
  await flush();
  expect(local.kept).toBeUndefined();
  spend(30);
  let known: any;
  b.tabs.update.mockImplementation(async () => {
    known ??= structuredClone(local.kept);
  });
  await later(1000);
  const url = tabs[0].url;
  expect(known).toEqual({
    [url]: { url, title: "Cats being cats", image, at: expect.any(Number) },
  });
  // Browser restart: the session is forgotten, what is on disk stays.
  tabs = [{ id: 7, url: "chrome-extension://test/gate.html#" + url, active: true, windowId: 1 }];
  b.runtime.onStartup.addListener.mock.calls[0][0]();
  await flush();
  expect(session.pages ?? {}).toEqual({});
  expect(local.kept[url]).toMatchObject({ title: "Cats being cats", image });
});
it("gates a page that never answers with a picture", async () => {
  spend(30);
  const b = (globalThis as any).browser;
  b.scripting.executeScript.mockImplementation(() => new Promise(() => {}));
  await import("../entrypoints/background");
  await flush();
  expect(b.tabs.update).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(400);
  await flush();
  expect(b.tabs.update).toHaveBeenCalledTimes(2);
});
it("lets everything through during a nap, and keeps counting", async () => {
  spend(45);
  local.settings.sites[0].policy.pause = true;
  local.settings.nap = { from: day(), to: day() };
  await import("../entrypoints/background");
  await flush();
  const b = (globalThis as any).browser;
  await later(30000);
  expect(b.tabs.update).not.toHaveBeenCalled();
  expect(local.usage[day()].video).toBe(45 * 60000 + 30000);
  vi.setSystemTime(new Date(2026, 10, 13, 4, 0, 1));
  await later(0);
  expect(b.tabs.update).toHaveBeenCalled();
});
