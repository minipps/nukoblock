import { describe, expect, it } from "vitest";
import { isCall, moves, reasons, sit, turn, type Sitting } from "./stand";

const second = 1000,
  minute = 60 * second;
// Checks in every 30 seconds, like the background does.
function pass(s: Sitting | undefined, ms: number, idle: "active" | "idle" | "locked" = "active") {
  let now = s?.seen ?? 1e12;
  s ??= sit(undefined, now, "active");
  for (const end = now + ms; now < end;) s = sit(s, (now += 30 * second), idle);
  return s;
}
describe("sitting", () => {
  it("counts time at the computer", () => {
    expect(pass(undefined, 10 * minute).sat).toBe(10 * minute);
  });
  it("pauses when idle, from the last touch, and goes on after a short absence", () => {
    // Idle is only known two minutes after the last touch; those minutes were counted already.
    let s = pass(undefined, 12 * minute);
    s = pass(s, minute, "idle");
    expect(s.sat).toBe(10.5 * minute);
    expect(s.away).toBeDefined();
    s = pass(s, minute);
    expect(s.away).toBeUndefined();
    expect(s.sat).toBe(11 * minute);
  });
  it("starts over after five minutes away", () => {
    let s = pass(undefined, 20 * minute);
    s = pass(s, 3 * minute, "idle");
    expect(s.sat).toBeGreaterThan(0);
    s = pass(s, minute, "idle");
    expect(s.sat).toBe(0);
    expect(pass(s, 2 * minute).sat).toBe(1.5 * minute);
  });
  it("pauses at once when the screen is locked", () => {
    const s = pass(undefined, 10 * minute);
    const locked = pass(s, minute, "locked");
    expect(locked.sat).toBe(10.5 * minute);
    expect(pass(locked, 5 * minute, "locked").sat).toBe(0);
  });
  it("takes a sleeping computer for an absence", () => {
    const s = pass(undefined, 10 * minute);
    const nap = sit(s, s.seen + 4 * minute, "active");
    expect(nap.sat).toBe(10 * minute);
    expect(nap.away).toBeUndefined();
    expect(sit(s, s.seen + 60 * minute, "active")).toMatchObject({ sat: 0, rested: true });
  });
  it("survives a clock that goes backwards", () => {
    const s = pass(undefined, 10 * minute);
    expect(sit(s, s.seen - 60 * minute, "active").sat).toBe(10 * minute);
  });
});
it("knows calls by their host", () => {
  expect(isCall("https://meet.google.com/abc-defg-hij")).toBe(true);
  expect(isCall("https://app.zoom.us/wc/123")).toBe(true);
  expect(isCall("https://notzoom.us/")).toBe(false);
  expect(isCall("https://example.com/?to=zoom.us")).toBe(false);
  expect(isCall("")).toBe(false);
});
it("takes turns through a list", () => {
  expect([0, 1, 2, 3].map((n) => turn(["a", "b", "c"], n))).toEqual(["a", "b", "c", "a"]);
  for (const { steps } of moves) expect(steps.length).toBeGreaterThan(0);
  for (const { source } of [...reasons.posture, ...reasons.health])
    expect(URL.canParse(source)).toBe(true);
});
