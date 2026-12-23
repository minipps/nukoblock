// What "hide the feed" means on each site. Sites change their markup, so when a feed comes
// back this is the file to fix. Everything here fails open: a stale selector hides nothing.
const note = (selector: string, text: string) =>
  `${selector}>*{display:none!important}` +
  `${selector}::before{content:"=^.^= ${text}";display:block;padding:32px 16px;text-align:center;color:gray;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace}`;
// One rule per selector, so one a browser can't parse doesn't take the others down with it.
const gone = (...selectors: string[]) =>
  selectors.map((s) => `${s}{display:none!important}`).join("");

type Page = { path: RegExp; css?: string; to?: string };
type Feed = { hosts: string[]; hides: string; css?: string; pages: Page[] };
const feeds: Feed[] = [
  {
    hosts: ["youtube.com"],
    hides: "home, Shorts and up-next",
    css: gone(
      'a[title="Shorts"]',
      'ytd-mini-guide-entry-renderer[aria-label="Shorts"]',
      'ytd-mini-guide-entry-renderer:has(a[href^="/shorts"])',
      'ytd-guide-entry-renderer:has(a[href^="/shorts"])',
      "ytm-pivot-bar-item-renderer:has(.pivot-shorts)",
      "ytd-reel-shelf-renderer",
      "ytm-reel-shelf-renderer",
      "ytd-rich-shelf-renderer[is-shorts]",
      'grid-shelf-view-model:has(a[href^="/shorts/"])',
      "ytd-watch-flexy #related",
      'ytm-item-section-renderer[section-identifier="related-items"]',
    ),
    pages: [
      {
        path: /^\/$/,
        css:
          note(
            'ytd-browse[page-subtype="home"]',
            "home is hidden. search, or open a subscription.",
          ) +
          note(
            'div[tab-identifier="FEwhat_to_watch"] .rich-grid-renderer-contents',
            "home is hidden. search, or open a subscription.",
          ),
      },
      // A Short opens as a normal video, which has no feed to swipe through.
      { path: /^\/shorts\/([\w-]+)\/?$/, to: "/watch?v=$1" },
      { path: /^\/shorts\/?$/, to: "/" },
    ],
  },
  {
    hosts: ["reddit.com"],
    hides: "home, popular and all",
    pages: [
      {
        path: /^\/((r\/(popular|all)(\/\w+)?|best|hot|new|top|rising|explore(\/.*)?)\/?)?$/,
        css: ["shreddit-feed", "#siteTable"]
          .map((s) => note(s, "this feed is hidden. search, or open a community."))
          .join(""),
      },
    ],
  },
  {
    hosts: ["x.com", "twitter.com"],
    hides: "the For You tab",
    pages: [
      {
        // Both tabs live at /home, so this follows whichever one is selected.
        path: /^\/home\/?$/,
        css: note(
          '[data-testid="primaryColumn"]:has(nav [role="tablist"]>:first-child>[role="tab"][aria-selected="true"]) section',
          "for you is hidden. pick following above.",
        ),
      },
    ],
  },
  {
    hosts: ["instagram.com"],
    hides: "Reels",
    css: gone('a[href="/reels/"]'),
    pages: [
      // /reels/ID swipes on to the next one, /reel/ID is just the one.
      { path: /^\/reels\/([\w-]+)\/?$/, to: "/reel/$1/" },
      { path: /^\/reels\/?$/, to: "/" },
    ],
  },
];
const feedOn = (hostname: string) =>
  feeds.find((f) => f.hosts.some((h) => hostname === h || hostname.endsWith("." + h)));

export type FeedRule = { path: string; css: string; to?: string };
export function feedFor(url: string): FeedRule | undefined {
  if (!URL.canParse(url)) return;
  const { hostname, pathname } = new URL(url);
  const feed = feedOn(hostname);
  if (!feed) return;
  const page = feed.pages.find((p) => p.path.test(pathname));
  return {
    path: pathname,
    css: (feed.css ?? "") + (page?.css ?? ""),
    ...(page?.to && { to: pathname.replace(page.path, page.to) }),
  };
}
// What would be hidden for a site's targets, in words. Empty when there is nothing to hide.
export const hides = (targets: string[]) => [
  ...new Set(targets.flatMap((t) => feedOn(t.split("/")[0]!)?.hides ?? [])),
];
