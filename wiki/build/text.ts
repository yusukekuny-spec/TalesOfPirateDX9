/**
 * The files are in English with leftovers of the Chinese original, typed in GBK. Read byte by byte these show as "ÌìÏÉ".
 * Some were also put through UTF-8 once more ("Â¡Â­"), and a few lost their characters on the way ("ï¿½ï¿½").
 */
const gbk = new TextDecoder('gbk');
const HIGH = /[\u0080-\u00ff]/;
const HAN = /[\u3400-\u9fff]/;
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const PLAIN: Record<string, string> = { '，': ', ', '．': '.', '。': '.', '！': '!', '？': '?', '（': '(', '）': ')', '：': ': ', '；': '; ', '、': ', ', '　': ' ' };

/** How much of a text looks like real writing: common characters and punctuation against rare ones. */
function sense(s: string) {
  let score = 0;
  for (const c of s) {
    const n = c.codePointAt(0)!;
    if (n === 0xfffd || (n >= 0x80 && n < 0x100) || (n >= 0xe000 && n < 0xf900)) score -= 3;
    else if (n >= 0x4e00 && n < 0xa000) score += COMMON.has(c) ? 1 : -1;
    else if ((n >= 0x2010 && n < 0x2040) || (n >= 0x3000 && n < 0x3020) || n >= 0xff00) score += 1;
  }
  return score;
}
/** The first level of GB 2312: the 3,755 characters in daily use, B0A1 to D7F9. */
const COMMON = new Set<string>();
for (let a = 0xb0; a <= 0xd7; a++) for (let b = 0xa1; b <= 0xfe; b++) for (const c of gbk.decode(Uint8Array.of(a, b))) if (HAN.test(c)) COMMON.add(c);

export function readable(text: string): string {
  if (!HIGH.test(text)) return text;
  let s = text.replace(/(?<=[a-z])(?:ï¿½)+(?=(?:t|s|re|ll|ve|m|d)\b)/g, '’');
  // Chinese that was lost: nothing but the damage remains.
  if ((s.match(/ï¿½/g)?.length ?? 0) > 2 && !/[A-Za-z]{3}/.test(s)) return '(unreadable)';
  s = s.replace(/(?:ï¿½)+/g, '\u0001');
  if (HIGH.test(s) && [...s].every((c) => c.charCodeAt(0) < 0x100)) {
    const once = gbk.decode(bytes(s));
    const twice = gbk.decode(bytes(s.replace(/\u00c2([\u0080-\u00bf])/g, '$1').replace(/\u00c3([\u0080-\u00bf])/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) + 0x40))));
    // All of it in the form that UTF-8 gives to such bytes: that is no accident.
    const wrapped = !HIGH.test(s.replace(/[\u00c2\u00c3][\u0080-\u00bf]/g, ''));
    const best = wrapped || sense(twice) > sense(once) ? twice : once;
    // Real accented letters stay as they are.
    if (sense(best) > sense(s)) s = best;
  }
  if ((s.match(/[ÂÃ][\u0080-\u00bf]/g)?.length ?? 0) > 3) return '(unreadable)';
  s = s.replaceAll('\u0001', '…');
  return HAN.test(s) ? s : s.replace(/[，．。！？（）：；、　]/g, (c) => PLAIN[c]).replace(/ {2,}/g, ' ');
}
