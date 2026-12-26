// Untouched for this long means probably away: the timer pauses, back to the last touch.
export const IDLE_SECONDS = 120;
// Away for this long, someone has most likely been on their feet: the timer starts over.
export const AWAY = 300000;
export const SNOOZE_MINUTES = 5;

export type Sitting = {
  // Milliseconds at the computer since the last break, as of `seen`.
  sat: number;
  seen: number;
  // Since when nobody is at the computer.
  away?: number;
  // This check found an absence long enough to count as a break.
  rested?: boolean;
  // When a call or a full-screen video in the browser was last heard.
  busy?: number;
  // The tab that asks to stand up, while it is open.
  tab?: number;
  // Time is up, but a call or a full-screen video comes first.
  held?: boolean;
};

// Counts up to now. Checkpoints come every 30 seconds, so a longer silence means the computer slept.
export function sit(
  before: Sitting | undefined,
  now: number,
  idle: "active" | "idle" | "locked",
): Sitting {
  const s: Sitting = { sat: 0, ...before, seen: now };
  const gap = Math.max(0, now - (before?.seen ?? now));
  if (s.away === undefined) {
    if (gap > IDLE_SECONDS * 1000) s.away = before!.seen;
    else {
      s.sat += gap;
      if (idle !== "active") {
        const still = idle === "idle" ? Math.min(s.sat, IDLE_SECONDS * 1000) : 0;
        s.away = now - still;
        s.sat -= still;
      }
    }
  }
  delete s.rested;
  if (s.away !== undefined && now - s.away >= AWAY) {
    s.sat = 0;
    s.rested = true;
  }
  if (idle === "active") delete s.away;
  return s;
}

const calls = [
  "meet.google.com",
  "zoom.us",
  "teams.microsoft.com",
  "teams.live.com",
  "teams.cloud.microsoft",
  "webex.com",
  "whereby.com",
  "meet.jit.si",
  "discord.com",
];
export function isCall(url: string) {
  if (!URL.canParse(url)) return false;
  const { hostname } = new URL(url);
  return calls.some((c) => hostname === c || hostname.endsWith(`.${c}`));
}

// Walking comes first: suggestions to walk get people moving, ones to "sit less" hardly do
// (https://pubmed.ncbi.nlm.nih.gov/30192907/).
export const walks = [
  "walk to the farthest window and look outside.",
  "get a glass of water, the long way round.",
  "take the stairs once, up and down.",
  "walk around your home or office until your legs wake up.",
  "put one thing back where it belongs. then another.",
  "go say hi to someone, or to a plant.",
];

// The holds and counts of the stretches are from the University of Florida's ergonomics leaflet:
// https://www.ehs.ufl.edu/wp-content/uploads/2025/10/EHS-Office-Ergonomics-Pamphlet_2025.pdf
// The legs are the exercises tested in https://pubmed.ncbi.nlm.nih.gov/27208318/.
export const moves = [
  {
    name: "legs",
    steps: [
      "half squats: bend your knees a little, then stand tall.",
      "calf raises: up on your toes, slowly down.",
      "knee raises: one knee at a time, as if marching.",
      "take turns for up to 3 minutes. hold on to something if you like.",
    ],
  },
  {
    name: "chest and upper back",
    steps: [
      "lift your upper arms to shoulder height, elbows bent.",
      "squeeze your shoulder blades together for 10 seconds.",
      "let go, and do it 3 times.",
    ],
  },
  {
    name: "neck",
    steps: [
      "keep your body still and turn your head to one side for 3 to 5 seconds.",
      "then the other side. 3 times each.",
      "do the same tilting your ear toward your shoulder.",
    ],
  },
  {
    name: "shoulders",
    steps: [
      "roll your shoulders 10 times forward and 10 times back.",
      "bring one arm across your chest, hand toward the back of the other shoulder.",
      "hold for 10 seconds, then switch.",
    ],
  },
  {
    name: "back",
    steps: [
      "reach forward with both hands until your upper back stretches. 5 to 10 seconds, 3 times.",
      "turn your upper body to one side for 10 seconds.",
      "then the other side. 3 times each.",
    ],
  },
  {
    name: "wrists",
    steps: [
      "bend your hand toward the floor for 5 to 10 seconds.",
      "then toward the ceiling. 3 times each way, both hands.",
      "circle your hands 10 times in each direction.",
    ],
  },
];

// Each says no more than its study does. The evidence on breaks is thin, and the page says so.
export const reasons = {
  posture: [
    {
      text: "in a 6-month trial with at-risk office workers, 9% of those who took active breaks got new low back pain. without them it was 33%.",
      source: "https://pubmed.ncbi.nlm.nih.gov/33906239/",
    },
    {
      text: "in a 6-month trial, just shifting in the seat often helped at-risk office workers too: 7% got new low back pain instead of 33%.",
      source: "https://pubmed.ncbi.nlm.nih.gov/33906239/",
    },
    {
      text: "in a 6-month trial with at-risk office workers, 17% of those who took active breaks got new neck pain. without them it was 44%.",
      source: "https://pubmed.ncbi.nlm.nih.gov/33906239/",
    },
    {
      text: "already sore? office workers with neck or back pain got over it in about 1 month with active breaks, instead of 2.",
      source: "https://pubmed.ncbi.nlm.nih.gov/34450361/",
    },
  ],
  health: [
    {
      text: "in a small study, 5 minutes of easy walking every half hour softened the rise in blood sugar after eating.",
      source: "https://pubmed.ncbi.nlm.nih.gov/36728338/",
    },
    {
      text: "even 1 minute of walking an hour lowered blood pressure in a small study.",
      source: "https://pubmed.ncbi.nlm.nih.gov/36728338/",
    },
    {
      text: "across many studies, short breaks left people a little less tired and more energetic.",
      source: "https://pubmed.ncbi.nlm.nih.gov/36044424/",
    },
    {
      text: "a review for the world health organization found that more time sitting goes with more heart disease and type 2 diabetes.",
      source: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7691115/",
    },
  ],
};

export const greetings = [
  "Time to stand up.",
  "Up we get. Big stretch!",
  "Your chair needs a break from you.",
  "Paws on the floor, please.",
];
// Goes through a list in order, so nothing repeats until everything has had its turn.
export const turn = <T>(list: T[], n: number) => list[n % list.length]!;
