/** Reading an unhappy message (databayt/mkan#153). Every line here is invented. */
import { describe, expect, it } from "vitest";
import { readAnger } from "@/components/agent/anger-pure";

describe("readAnger", () => {
  it.each([
    ["I already told you my budget", "repeated"],
    ["you asked me this before", "repeated"],
    ["I'm still waiting", "waiting"],
    ["that was the wrong location", "lost"],
    ["nobody came", "lost"],
    ["is this a scam", "trust"],
    ["you keep sending messages", "bothered"],
    ["don’t disturb me", "bothered"],
    ["you are wasting my time", "upset"],
    ["I give up", "upset"],
    ["قلت لك من قبل", "repeated"],
  ])("%s → %s", (text, kind) => expect(readAnger(text)).toBe(kind));
  it.each(["No", "Too expensive", "It's taken", "I'm waiting for the keys on Friday", "Can I stop by tomorrow?", "near the bus stop", "Is it serious?", "what is the address?", "Yego", "the same house in Remera"])("not anger: %s", (text) => expect(readAnger(text)).toBeNull());
});
