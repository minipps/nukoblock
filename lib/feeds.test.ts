import { describe, expect, it } from "vitest";
import { feedFor, hides } from "./feeds";

const css = (url: string) => feedFor(url)?.css ?? "";
describe("feeds", () => {
  it("hides feed pages and leaves the rest of the site", () => {
    expect(css("https://www.youtube.com/")).toContain("home is hidden");
    expect(css("https://www.youtube.com/feed/subscriptions")).not.toContain("home is hidden");
    for (const path of ["", "/", "/r/popular/", "/r/all/top", "/best/", "/?feed=home"])
      expect(css("https://www.reddit.com" + path)).toContain("this feed is hidden");
    for (const path of ["/r/cats/", "/r/allthingscats", "/user/me", "/search?q=cats"])
      expect(css("https://www.reddit.com" + path)).toBe("");
    expect(css("https://x.com/home")).toContain("for you is hidden");
    expect(css("https://x.com/someone")).toBe("");
  });
  it("opens a single clip outside its endless feed", () => {
    expect(feedFor("https://www.youtube.com/shorts/ab-C_1")?.to).toBe("/watch?v=ab-C_1");
    expect(feedFor("https://www.youtube.com/watch?v=1")?.to).toBeUndefined();
    expect(feedFor("https://www.instagram.com/reels/")?.to).toBe("/");
    expect(feedFor("https://www.instagram.com/reels/Ab1_-/")?.to).toBe("/reel/Ab1_-/");
    expect(feedFor("https://www.instagram.com/reel/Ab1_-/")?.to).toBeUndefined();
  });
  it("knows which targets have a feed", () => {
    expect(hides(["youtube.com", "youtu.be"])).toEqual(["home, Shorts and up-next"]);
    expect(hides(["x.com", "twitter.com"])).toHaveLength(1);
    expect(hides(["notx.com"])).toEqual([]);
    expect(feedFor("https://notx.com/home")).toBeUndefined();
    expect(feedFor("not a url")).toBeUndefined();
  });
});
