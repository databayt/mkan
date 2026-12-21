/**
 * The first message to a broker or agency who works in Arabic (mkan#171), beside the English, French and Kinyarwanda
 * wordings in broker-message.ts. Words only: nothing sends these yet. They wait for the owner to read them, and then
 * for the same rules as every broker message (broker-care-pure.ts): at most 2 a day, a real tenant's need first, stop
 * is permanent. No link, no form, no emoji, and no tenant name or number.
 *
 * One ask: what is free, and at what price.
 */
export type ArabicOpenerAngle = "question" | "proof" | "offer";

const STOP = "اكتبوا «إيقاف» ولن أراسلكم مرة أخرى.";
const hello = (name?: string | null) => (name?.trim() ? `السلام عليكم ${name.trim()}،` : "السلام عليكم،");

/** `need` is one line about a real, open request: the size, the area, the budget and the move-in day. */
export function arabicBrokerOpener(angle: ArabicOpenerAngle, need: string, name?: string | null): string {
  if (!need.trim()) throw new Error("a broker opener needs a real tenant's request");
  const ask = "ما المنازل المتاحة عندكم الآن، وبأي سعر؟";
  const body: Record<ArabicOpenerAngle, string> = {
    question: `${ask}\n\nأنا من «مكان»، نوصل المستأجرين إلى الوسطاء، ولدي الآن من يبحث عن ${need.trim()}.`,
    proof: `أنا من «مكان»، موقع لتأجير المنازل بالعربية والإنجليزية على mkan.sd. وصلنا اليوم طلب حقيقي: ${need.trim()}.\n\n${ask}`,
    offer: `أنا من «مكان». لدي مستأجر يبحث عن ${need.trim()}، وننسّق معه موعد المعاينة نيابة عنكم.\n\n${ask}`,
  };
  return `${hello(name)}\n\n${body[angle]}\n\n${STOP}`;
}

/** Follow-ups for day 3 and day 10. The last one closes the thread. */
export function arabicBrokerFollowUp(day: 3 | 10, need: string, name?: string | null): string {
  if (day === 3) return `${hello(name)}\n\nما زال صاحب الطلب يبحث عن ${need.trim()}. هل عندكم ما يناسبه، وبأي سعر؟\n\n${STOP}`;
  return `${hello(name)}\n\nهذه آخر رسالة مني. متى توفّر عندكم منزل للإيجار فاكتبوا لي مكانه وسعره، ونبحث له عن مستأجر.\n\nبالتوفيق.`;
}
