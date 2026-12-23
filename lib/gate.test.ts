import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { address, gateWatcher, type Answer } from "./gate";

type Send = (type: "pause" | "check") => Promise<Answer | undefined>;
it("makes addresses readable", () => {
  expect(address("https://www.youtube.com/watch?v=1")).toBe("youtube.com/watch?v=1");
  expect(address("https://www.youtube.com/")).toBe("youtube.com");
  expect(address("https://x.com/caf%C3%A9")).toBe("x.com/café");
  expect(address("https://x.com/%ff")).toBe("x.com/%ff");
  expect(address("")).toBe("");
});
describe("gate watcher", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 12, 0, 5));
  });
  afterEach(() => vi.useRealTimers());
  const setup = (send: Send) => {
    const spy = vi.fn<Send>(send),
      answered = vi.fn<(answer: Answer) => void>();
    return { spy, answered, watcher: gateWatcher(spy, answered) };
  };

  it("reports nothing until the background answers, and retries failures", async () => {
    const replies = [Promise.reject(Error("port closed")), Promise.resolve(undefined)];
    const { spy, answered, watcher } = setup(
      () => replies.shift() ?? Promise.resolve({ blocked: false, nudge: "breathe" }),
    );
    await watcher.tick();
    await watcher.tick();
    expect(answered).not.toHaveBeenCalled();
    await watcher.tick();
    expect(answered.mock.calls).toEqual([[{ blocked: false, nudge: "breathe" }]]);
    expect(spy.mock.calls).toEqual([["pause"], ["pause"], ["pause"]]);
  });
  it("does not pile up questions while one is pending", async () => {
    const { spy, watcher } = setup(() => new Promise(() => {}));
    void watcher.tick();
    void watcher.tick();
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("asks again on a new minute, but only while visible", async () => {
    const { spy, watcher } = setup(async () => ({ blocked: true }));
    await watcher.tick();
    await watcher.tick();
    expect(spy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(55000);
    await watcher.tick(false);
    expect(spy).toHaveBeenCalledTimes(1);
    await watcher.tick();
    expect(spy).toHaveBeenLastCalledWith("check");
  });
  it("asks again when settings change, even during a pending question", async () => {
    let reply!: (answer: Answer) => void;
    const { spy, answered, watcher } = setup(() => new Promise((resolve) => (reply = resolve)));
    const first = watcher.tick();
    watcher.recheck();
    reply({ blocked: true });
    await first;
    const second = watcher.tick();
    reply({ blocked: false, nudge: "feeling" });
    await second;
    expect(spy).toHaveBeenCalledTimes(2);
    expect(answered).toHaveBeenLastCalledWith({ blocked: false, nudge: "feeling" });
  });
});
