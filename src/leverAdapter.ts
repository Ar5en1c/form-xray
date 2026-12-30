// Lever adapter. The public postings JSON has no questions, so this reads the server rendered apply page.
// Each custom question card carries its own definition as JSON in a hidden input. All scanning is linear.
import type { FormAdapter, NormalizedForm, NormalizedQuestion } from './types.ts';
import { decodeEntities, plain, squash } from './text.ts';

export interface LeverPayload {
  applyHtml: string;
  /** Optional `description` plus `additional` HTML from api.lever.co, for sponsorship and AI wording. */
  descriptionHtml?: string;
}

const KIND: Record<string, NormalizedQuestion['kind']> = {
  text: 'text', textarea: 'textarea', 'multiple-choice': 'select', 'multiple-select': 'select', dropdown: 'select', 'file-upload': 'file',
};

const toPayload = (p: unknown): LeverPayload | undefined => {
  if (typeof p === 'string') return { applyHtml: p };
  return typeof (p as LeverPayload | null)?.applyHtml === 'string' ? (p as LeverPayload) : undefined;
};

/** Value of a double quoted attribute inside one tag. */
function attr(tag: string, name: string): string | undefined {
  const at = tag.indexOf(` ${name}="`);
  if (at < 0) return undefined;
  const from = at + name.length + 3;
  const to = tag.indexOf('"', from);
  return to < 0 ? undefined : tag.slice(from, to);
}

interface Card { instructions?: unknown; fields?: unknown }

function cards(html: string): Card[] {
  const out: Card[] = [];
  // Attribute values are entity encoded, so "<input" only ever starts a real tag.
  for (const tag of html.split('<input').slice(1)) {
    const name = attr(tag, 'name') ?? '';
    // Voluntary demographic surveys use the same card format under another name.
    if (!name.startsWith('cards[') || !name.endsWith('[baseTemplate]')) continue;
    try {
      const card = JSON.parse(decodeEntities(attr(tag, 'value') ?? ''));
      if (card && typeof card === 'object') out.push(card);
    } catch {
      // A card that does not parse is skipped; the report covers the rest.
    }
  }
  return out;
}

const item = (label: string, description: string, over: Partial<NormalizedQuestion> = {}): NormalizedQuestion =>
  ({ label, description, required: false, custom: true, kind: 'other', options: [], ...over });

const fieldsOf = (c: Card): Record<string, unknown>[] =>
  Array.isArray(c.fields) ? c.fields.filter((f) => f && typeof f === 'object') : [];

/** Text of the first element whose opening tag contains `marker`. */
function textAfter(html: string, marker: string): string {
  const at = html.indexOf(marker);
  if (at < 0) return '';
  const from = html.indexOf('>', at) + 1;
  const to = html.indexOf('<', from);
  return from > 0 && to > from ? squash(decodeEntities(html.slice(from, to))) : '';
}

export const leverAdapter: FormAdapter = {
  source: 'lever',
  matches(p) {
    const html = toPayload(p)?.applyHtml;
    return !!html && html.includes('application-label') && /lever/i.test(html);
  },
  normalize(p): NormalizedForm {
    const { applyHtml, descriptionHtml = '' } = toPayload(p)!;
    const found = cards(applyHtml);
    const questions = found.flatMap((c) => fieldsOf(c).map((f) =>
      item(String(f.text ?? ''), String(f.description ?? ''), {
        required: Boolean(f.required),
        kind: KIND[String(f.type)] ?? 'other',
        options: Array.isArray(f.options) ? f.options.map((o) => String((o as { text?: unknown } | null)?.text ?? '')) : [],
      })));
    // The page title is "Company - Job title".
    const heading = textAfter(applyHtml, '<title');
    const cut = heading.indexOf(' - ');
    return {
      source: 'lever',
      company: cut < 0 ? '' : heading.slice(0, cut).trim(),
      title: cut < 0 ? heading : heading.slice(cut + 3),
      location: plain(textAfter(applyHtml, 'location">')).replace(/ *\/$/, ''),
      descriptionHtml,
      questions,
      extraTexts: found.map((c) => item('', String(c.instructions ?? ''))).filter((q) => q.description),
    };
  },
};
