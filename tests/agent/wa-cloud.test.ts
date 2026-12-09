import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { brokerAnswerMessage } from "@/components/agent/broker-message";
import { hookToken, hookUrl } from "@/lib/whatsapp/evolution";

const LINK = "https://mkan.sd/en/find?c=task1";

// The Mkan-person wording below is MKAN_VIEWING_MODE=rep; the default (free) is pinned at the end.
describe("brokerAnswerMessage", () => {
  const was = process.env.MKAN_VIEWING_MODE;
  beforeAll(() => { process.env.MKAN_VIEWING_MODE = "rep"; });
  afterAll(() => { if (was === undefined) delete process.env.MKAN_VIEWING_MODE; else process.env.MKAN_VIEWING_MODE = was; });
  it("tells the tenant a home is free, with the chat link", () => {
    const m = brokerAnswerMessage("en", "2BR in Kicukiro", true, LINK);
    expect(m).toContain('"2BR in Kicukiro" is still available');
    expect(m.endsWith(LINK)).toBe(true);
  });

  it("never hands the tenant the broker's number: the person from Mkan sets up the viewing", () => {
    const m = brokerAnswerMessage("en", "2BR in Kicukiro", true, LINK, false, "Osman");
    expect(m).toContain("Osman from Mkan will message you here");
    expect(m).toMatch(/free for you/);
    expect(m).not.toMatch(/\+?250\d|wa\.me|Call or WhatsApp them/);
    expect(brokerAnswerMessage("ar", "شقة", true, LINK, true, "Osman")).toContain("أو اختر موعداً");
    expect(brokerAnswerMessage("rw", "Inzu", true, LINK, false, "Osman")).toContain("Osman wo muri Mkan");
  });

  it("offers the time picker only when the broker offered times on the form", () => {
    expect(brokerAnswerMessage("en", "2BR", true, LINK, true, "Osman")).toContain("Or pick a viewing time here:");
    expect(brokerAnswerMessage("en", "2BR", true, LINK, false, "Osman")).not.toContain("pick a viewing time");
  });

  it("says taken in the tenant's language", () => {
    expect(brokerAnswerMessage("ar", "شقة", false, LINK)).toContain("مؤجَّر");
    expect(brokerAnswerMessage("rw", "Inzu", false, LINK)).toContain("yamaze gufatwa");
  });
});

describe("brokerAnswerMessage in free mode (the default)", () => {
  const was = process.env.MKAN_VIEWING_MODE;
  beforeAll(() => { delete process.env.MKAN_VIEWING_MODE; });
  afterAll(() => { if (was !== undefined) process.env.MKAN_VIEWING_MODE = was; });
  it("says it plainly: the broker meets them, no Mkan person is promised, no 'Mkan:' prefix", () => {
    const m = brokerAnswerMessage("en", "2BR in Kicukiro", true, LINK, true, "Osman");
    expect(m).toContain('the broker says "2BR in Kicukiro" is still free');
    expect(m).toContain("the broker meets you at the house");
    expect(m).not.toMatch(/Osman|from Mkan|^Mkan:/);
    expect(m.endsWith(LINK)).toBe(true); // the picker link only when the broker offered times
    expect(brokerAnswerMessage("en", "2BR", true, LINK, false)).not.toContain(LINK);
    expect(brokerAnswerMessage("en", "2BR", false, LINK)).toMatch(/got taken, sorry/);
    expect(brokerAnswerMessage("ar", "شقة", false, LINK)).toContain("تأجّر");
    expect(brokerAnswerMessage("rw", "Inzu", false, LINK)).toContain("yamaze gufatwa");
  });
});

describe("webhook token", () => {
  const saved = process.env.MKAN_WA_BRIDGE_SECRET;
  afterEach(() => {
    process.env.MKAN_WA_BRIDGE_SECRET = saved;
  });

  it("is derived from the bridge secret, never the secret itself", () => {
    process.env.MKAN_WA_BRIDGE_SECRET = "test-secret-one";
    const a = hookToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain("test-secret");
    process.env.MKAN_WA_BRIDGE_SECRET = "test-secret-two";
    expect(hookToken()).not.toBe(a);
    expect(hookUrl()).toBe(`https://www.mkan.sd/api/whatsapp/hook/${hookToken()}`);
  });
});
