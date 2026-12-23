// Left eye, right eye (3 characters each) and mouth. Every feeling in model.ts has its own.
export const faces = {
  calm: ["(o)", "(o)", "w"],
  resting: ["---", "---", "w"],
  asleep: ["---", "---", "w"],
  blocked: ["(-)", "(-)", "w"],
  waiting: ["(o)", "(o)", "w"],
  surprised: ["(O)", "(O)", "o"],
  happy: [" ^ ", " ^ ", "w"],
  curious: ["(O)", "(o)", "o"],
  tired: ["(-)", "(-)", "o"],
  bored: ["(_)", "(_)", "-"],
  lonely: ["(.)", "(.)", "n"],
  social: [" ^ ", " ^ ", "v"],
  stressed: [" > ", " < ", "~"],
  inspired: [" * ", " * ", "v"],
  productive: ["[o]", "[o]", "w"],
} satisfies Record<string, [string, string, string]>;
export type Mood = keyof typeof faces;
