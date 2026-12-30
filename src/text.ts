const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'",
  rdquo: '"', ldquo: '"', mdash: '\u2014', ndash: '\u2013',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

export const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Visible text of an HTML fragment (entity encoded or not). */
export function plain(html: string): string {
  if (!html) return '';
  const decoded = html.includes('&lt;') ? decodeEntities(html) : html;
  return squash(decodeEntities(decoded.replace(/<[^<>]*>/g, ' ')));
}
