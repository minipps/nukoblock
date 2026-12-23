import type { Nudge, Policy } from "./model";

const www = /^www\./;

export type Answer = {
  blocked: boolean;
  nudge?: Nudge;
  // Minutes of the visit that just ran out.
  ended?: number;
  // When blocked: by what, the wait for extra time, when a started wait is over,
  // and whether easier rules are saved for tomorrow.
  mode?: Policy["mode"];
  wait?: number;
  ready?: number;
  eases?: boolean;
};

// What a tab showed before the gate took its place. The image is a small data URL.
export type Page = { url: string; title: string; image?: string };

// A readable address, for pages that were gated before they ever loaded.
export function address(url: string) {
  if (!URL.canParse(url)) return "";
  const { hostname, pathname, search } = new URL(url);
  const text = hostname.replace(www, "") + (pathname === "/" ? "" : pathname) + search;
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

// Keeps an open gate in step with the background. Call tick() about once a second.
// It asks until the first answer arrives, then again whenever the clock reaches a new
// minute (schedules and the daily reset flip on those) or after recheck().
export function gateWatcher(
  send: (type: "pause" | "check") => Promise<Answer | undefined>,
  answered: (answer: Answer) => void,
) {
  let asked = 0,
    asking = false,
    known = false;
  return {
    recheck() {
      asked = 0;
    },
    async tick(visible = true) {
      const minute = Math.floor(Date.now() / 60000);
      if (asking || asked === minute || (known && !visible)) return;
      asking = true;
      asked = minute;
      try {
        const answer = await send(known ? "check" : "pause");
        if (typeof answer?.blocked !== "boolean") throw Error("No answer from the background");
        known = true;
        answered(answer);
      } catch {
        // No answer says nothing about the policy, so keep what is shown and retry next tick.
        asked = 0;
      } finally {
        asking = false;
      }
    },
  };
}
