/** Texts that others wrote, made into one short line each. */

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", auml: "ä", ouml: "ö", aring: "å", Auml: "Ä", Ouml: "Ö", Aring: "Å", eacute: "é", euro: "€", bull: "•", shy: "" };

const decode = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, ten?: string, sixteen?: string, name?: string) => {
    if (name) return NAMED[name] ?? all;
    const code = ten ? Number(ten) : Number.parseInt(sixteen!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

/** One line, without characters that can't be seen */
export const tidy = (text: string): string => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, "").trim();

/** What HTML says, without its tags */
export const plain = (html: string): string =>
  tidy(
    decode(
      html
        .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<\/?(?:b|strong|i|em|u|span|a|small|sup|sub)\b[^>]*>/gi, "")
        .replace(/<[^>]*>/g, " "),
    ),
  );

export function cut(text: string, most: number): string {
  if (text.length <= most) return text;
  // Not in the middle of a letter that takes two places
  return `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…`;
}
/** In quotes: somebody else's words. A quote inside can't end them. */
export const quote = (text: string, most: number): string => `"${cut(text.replaceAll('"', "”"), most)}"`;
