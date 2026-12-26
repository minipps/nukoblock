import { describe, it, expect } from "vitest";
import {
  addDays,
  day,
  defaults,
  easesTomorrow,
  feelings,
  hold,
  inForce,
  moreWait,
  strictest,
  suggest,
  normalize,
  matches,
  pickNudge,
  short,
  policyFor,
  siteFor,
  validateSettings,
  type Policy,
  type Settings,
  type Site,
} from "./model";
import { faces } from "./faces";
const site: Site = {
  id: "a",
  targets: ["youtube.com"],
  policy: { mode: "limit", minutes: 30, pause: true },
  windows: [
    {
      days: [5],
      start: "22:00",
      end: "02:00",
      policy: { mode: "block", minutes: 30, pause: false },
    },
  ],
};
describe("rules", () => {
  it("normalizes and checks boundaries", () => {
    expect(normalize("https://YouTube.com/shorts/?x=1")).toBe("youtube.com/shorts");
    expect(matches("https://m.youtube.com/shorts/123", "youtube.com/shorts")).toBe(true);
    expect(matches("https://youtube.com/shortstuff", "youtube.com/shorts")).toBe(false);
    expect(matches("https://notyoutube.com", "youtube.com")).toBe(false);
  });
  it("selects specific paths", () =>
    expect(
      siteFor("https://youtube.com/shorts", [
        site,
        { ...site, id: "b", targets: ["youtube.com/shorts"] },
      ])?.id,
    ).toBe("b"));
  it("handles overnight schedules", () => {
    expect(policyFor(site, new Date(2026, 10, 14, 1)).mode).toBe("block");
    expect(policyFor(site, new Date(2026, 10, 14, 3)).mode).toBe("limit");
  });
});
describe("nudges", () => {
  it("gives the cat a face for every feeling", () =>
    expect(Object.keys(feelings).filter((f) => !Object.hasOwn(faces, f))).toEqual([]));
  it("never repeats the last nudge when there is a choice", () => {
    for (const r of [0, 0.5, 0.99])
      expect(pickNudge(["breathe", "feeling"], "breathe", r)).toBe("feeling");
    expect(pickNudge(["duration"], "duration", 0.5)).toBe("duration");
    expect(pickNudge([], undefined, 0.5)).toBe("breathe");
  });
  it("fills nudge settings for older saved settings", () => {
    const { nudges, alternatives, show, inherit, stand, ...old } = structuredClone(defaults);
    const s = validateSettings(old);
    expect(s.show).toEqual(show);
    expect(s.inherit).toBe(inherit);
    expect(s.nudges).toEqual(nudges);
    expect(s.stand).toEqual(stand);
    expect(s.stand.on).toBe(false);
    expect(s.alternatives).toEqual(alternatives);
  });
});
describe("short", () => {
  it("fits the badge", () => {
    expect(short(59999)).toBe("0m");
    expect(short(42 * 60000)).toBe("42m");
    expect(short(65 * 60000)).toBe("1h05");
    expect(short(605 * 60000)).toBe("10h");
  });
});

describe("days", () => {
  it("run from 4:00 to 4:00", () => {
    expect(day(new Date(2026, 0, 2, 3, 59))).toBe("2026-01-01");
    expect(day(new Date(2026, 0, 2, 4, 0))).toBe("2026-01-02");
    expect(addDays(1, new Date(2026, 11, 31, 23))).toBe("2027-01-01");
    expect(addDays(-1, new Date(2026, 2, 1, 1))).toBe("2026-02-27");
  });
});
describe("today's rules", () => {
  const now = new Date(2026, 10, 12, 12),
    tomorrow = new Date(2026, 10, 13, 4);
  const limit = (minutes: number, more: Partial<Policy> = {}): Policy => ({
    mode: "limit",
    minutes,
    pause: true,
    ...more,
  });
  const one = (id: string, targets: string[], policy: Policy, more: Partial<Site> = {}): Site => ({
    id,
    targets,
    policy,
    windows: [],
    ...more,
  });
  const start = (sites: Site[]): Settings => ({ ...structuredClone(defaults), sites });
  // Saves the way the options page does.
  const edit = (before: Settings, change: (s: Settings) => void, d = now) => {
    const after = structuredClone(before);
    change(after);
    after.held = hold(before, d);
    return validateSettings(JSON.parse(JSON.stringify(after)));
  };
  const rule = (s: Settings, url: string, d = now) => {
    const found = siteFor(url, inForce(s, d));
    return found && policyFor(found, d);
  };
  const video = "https://youtube.com/";

  it("combine two policies into the stricter of each part", () => {
    expect(strictest(limit(30), { mode: "track", minutes: 5, pause: false, grey: true })).toEqual({
      mode: "limit",
      minutes: 30,
      pause: true,
      grey: true,
      hide: false,
    });
    expect(strictest(limit(30), { mode: "block", minutes: 5, pause: false }).mode).toBe("block");
  });
  it("tighten at once and loosen tomorrow", () => {
    const s = start([one("a", ["youtube.com"], limit(30))]);
    const tighter = edit(s, (x) => (x.sites[0]!.policy = limit(10)));
    expect(rule(tighter, video)!.minutes).toBe(10);
    expect(easesTomorrow(tighter, "a", now)).toBe(false);
    const looser = edit(tighter, (x) => (x.sites[0]!.policy = limit(60, { pause: false })));
    expect(rule(looser, video)).toMatchObject({ minutes: 30, pause: true });
    expect(easesTomorrow(looser, "a", now)).toBe(true);
    expect(rule(looser, video, tomorrow)).toMatchObject({ minutes: 60, pause: false });
  });
  it("can't be loosened in several small steps", () => {
    let s = start([one("a", ["youtube.com"], limit(30))]);
    for (const minutes of [31, 40, 90]) s = edit(s, (x) => (x.sites[0]!.policy.minutes = minutes));
    expect(rule(s, video)!.minutes).toBe(30);
  });
  it("keep a removed site until tomorrow, even if it is added again", () => {
    const s = start([one("a", ["youtube.com"], limit(30))]);
    const gone = edit(s, (x) => (x.sites = []));
    expect(rule(gone, video)!.minutes).toBe(30);
    expect(rule(gone, video, tomorrow)).toBeUndefined();
    const again = edit(gone, (x) => x.sites.push(one("b", ["youtube.com"], limit(120))));
    expect(rule(again, video)!.minutes).toBe(30);
    expect(rule(again, video, tomorrow)!.minutes).toBe(120);
  });
  it("keep a deleted schedule window for the rest of the day", () => {
    const evening = {
      days: [4],
      start: "20:00",
      end: "23:00",
      policy: limit(30, { mode: "block" }),
    };
    const s = start([one("a", ["youtube.com"], limit(30), { windows: [evening] })]);
    const open = edit(s, (x) => (x.sites[0]!.windows = []));
    expect(rule(open, video, new Date(2026, 10, 12, 21))!.mode).toBe("block");
    expect(easesTomorrow(open, "a", now)).toBe(true);
    expect(easesTomorrow(open, "a", new Date(2026, 10, 12, 23, 30))).toBe(false);
  });
  it("leave sites added today free to adjust", () => {
    const s = edit(start([]), (x) => x.sites.push(one("a", ["youtube.com"], limit(30))));
    const more = edit(s, (x) => (x.sites[0]!.policy.minutes = 60));
    expect(rule(more, video)!.minutes).toBe(60);
  });
  it("keep budgets apart until tomorrow when they are merged", () => {
    const s = start([one("a", ["youtube.com"], limit(30)), one("b", ["reddit.com"], limit(15))]);
    const shared = edit(s, (x) => (x.sites = [one("a", ["youtube.com", "reddit.com"], limit(30))]));
    expect(siteFor("https://reddit.com", inForce(shared, now))!.id).toBe("b");
    expect(siteFor("https://reddit.com", inForce(shared, tomorrow))!.id).toBe("a");
  });
  it("add a new site to an existing budget right away", () => {
    const s = start([one("a", ["youtube.com"], limit(30))]);
    const shared = edit(s, (x) => x.sites[0]!.targets.push("reddit.com"));
    expect(siteFor("https://reddit.com", inForce(shared, now))!.id).toBe("a");
  });
  it("rest during a nap and come back after it", () => {
    const s = start([one("a", ["youtube.com"], limit(30, { mode: "block", hide: true }))]);
    s.nap = { from: "2026-11-13", to: "2026-11-14" };
    expect(rule(s, video)!.mode).toBe("block");
    const napping = rule(s, video, new Date(2026, 10, 15, 3));
    expect(napping).toMatchObject({ mode: "track", pause: false });
    expect(napping!.hide).toBeFalsy();
    expect(rule(s, video, new Date(2026, 10, 15, 4))!.mode).toBe("block");
  });
  it("refuse broken held rules and naps", () => {
    const s = start([]);
    expect(() => validateSettings({ ...s, nap: { from: "soon", to: "later" } })).toThrow(
      "invalid settings",
    );
    expect(() => validateSettings({ ...s, held: { day: "2026-11-12", sites: [{}] } })).toThrow(
      "Invalid site settings",
    );
  });
});
describe("extra time", () => {
  it("doubles its wait, up to an hour", () => {
    expect([0, 1, 2, 3, 10].map((n) => moreWait("limit", n))).toEqual([1, 2, 4, 8, 60]);
    expect(moreWait("block", 1)).toBe(10);
  });
});
describe("suggested budget", () => {
  it("is a fifth below the last three days, in steps of five", () => {
    const now = new Date(2026, 10, 12, 12);
    const usage = {
      "2026-11-12": { a: 9999999 },
      "2026-11-11": { a: 60 * 60000 },
      "2026-11-10": { a: 30 * 60000 },
    };
    expect(suggest(usage, "a", now)).toEqual({ average: 30, minutes: 25 });
    expect(suggest({}, "a", now)).toEqual({ average: 0, minutes: 5 });
  });
});
it("refuses a stand-up timer that makes no sense", () => {
  const s = structuredClone(defaults);
  for (const minutes of [0, 9, 241, NaN, "45"])
    expect(() => validateSettings({ ...s, stand: { ...s.stand, minutes } })).toThrow(
      "Unsupported or invalid settings",
    );
  expect(validateSettings({ ...s, stand: { ...s.stand, minutes: 30 } }).stand.minutes).toBe(30);
});
