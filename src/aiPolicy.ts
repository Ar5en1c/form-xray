// AI rules and traps in employer text. Regex only.
import type { AiFinding, AiPolicy, NormalizedForm } from './types.ts';
import { LIMITS } from './types.ts';
import { decodeEntities, plain, squash } from './text.ts';

const AI = "(?:(?<![\\w-])(?:generative )?A\\.?I\\.?(?![\\w-])|artificial intelligence|ChatGPT|large language models?|\\bLLMs?\\b)";
const AI_OR_GEN = `(?:${AI}|A\\.?I\\.?-(?:generated|assisted|written))`;
const S = '[^.?!]'; // stay inside one sentence
const rx = (s: string) => new RegExp(s, 'i');

const HONEYPOT: [string, RegExp][] = [
  ['addressed_to_ai', rx("\\bif (?:you are|you're) (?:an? )?(?:(?:AI|automated|LLM)[- ](?:tool|agent|system|assistant|model|bot)|LLM\\b|(?:large )?language model|chatbot)")],
  ['automated_tools_only', rx('\\b(?:question|field|section) is (?:only )?for (?:automated (?:tools|systems|agents)|AI (?:tools|agents|systems))')],
  ['override_instructions', rx('\\b(?:ignore|disregard) (?:all )?(?:previous|prior|above|your) instructions')],
];

const APP_TARGET = '(?:(?:this|the|your) (?:application|submission|answers?|responses?|resume|cover letter|work sample)|application (?:materials|responses|answers|process)|preparing (?:this|the|your) application|applying)';
const APP_TARGET_FAST = /application|submission|answers?|responses?|resume|cover letter|work sample|applying/i;

const DISCLOSURE: [string, RegExp][] = [
  ['did_ai_complete', rx(`\\bdid ${AI}${S}{0,30}(?:complete|write|fill|draft|generate)`)],
  ['did_you_use_ai', rx(`\\b(?:did you|have you) (?:use|used)${S}{0,20}${AI}${S}{0,80}${APP_TARGET}`)],
  ['ai_tools_for_app', rx(`\\b${AI_OR_GEN}(?: tools?)?${S}{0,50}(?:used|use|using|utilized|assisted|to (?:prepare|complete|draft|write|fill|assist))${S}{0,60}${APP_TARGET}`)],
  ['used_ai_for_app', rx(`\\b(?:use|used|using|utilize|utilized) (?:of )?(?:any )?${AI_OR_GEN}(?: tools?)?${S}{0,60}${APP_TARGET}`)],
  ['disclose_ai', rx(`\\b(?:disclose|declare)\\b${S}{0,60}${AI_OR_GEN}|${AI_OR_GEN}(?: tools?)?${S}{0,60}\\b(?:disclose|declare)\\b`)],
];

const NO_USE_PREFIX = "(?:do not|don't|should not|shouldn't|must not|mustn't|may not|not to|I will not|(?:please |to )?refrain from|avoid|discourage(?:s|d)?(?: (?:candidates|applicants))? from|(?:candidates|applicants|you) not)";
const NO_USE_VERB = '(?:the use of |use|using|utilize|utilizing|rely(?:ing)? on|submit(?:ting)?|writ(?:e|ing)|draft(?:ing)?|generat(?:e|ing))';

const BAN: [string, RegExp][] = [
  ['ai_prohibited', rx(`\\b(?:use of|using)${S}{0,60}?${AI_OR_GEN}${S}{0,160}?(?:strictly )?(?:prohibited|not (?:permitted|allowed)|forbidden|disqualif)`)],
  ['employer_prohibits', rx(`\\bprohibits?\\b(?:${S}|\\n){0,120}?(?:outside assistance|${AI_OR_GEN})`)],
  ['not_permitted', rx(`\\bdoes not (?:permit|allow) the use of ${S}{0,40}?${AI_OR_GEN}`)],
  ['do_not_use', rx(`\\b${NO_USE_PREFIX} ${NO_USE_VERB}${S}{0,40}?${AI_OR_GEN}`)],
  ['without_ai', rx(`\\bwithout (?:the )?(?:use |help |assistance )?(?:of )?(?:using )?(?:any )?${AI_OR_GEN}`)],
  ['not_authorized', rx(`\\b(?:do|does) not (?:authori[sz]e|permit|allow) (?:candidates|applicants|you) to ${S}{0,40}?use (?:of )?${AI_OR_GEN}`)],
  ['own_words_only', rx('\\b(?:use only my own words|only my own words)')],
];

const ACK: [string, RegExp][] = [
  ['ai_policy_ack', rx(`${AI} (?:(?:partnership|usage|use|responsible use) )*(?:policy|guidelines)(?! for interviewers)|guidelines for (?:using|use of) ${AI}|candidate ${AI}[^.?!]{0,30}(?:policy|guidelines)|acceptable use of ${AI}|guidelines (?:on|about|for) (?:using|the use of) ${AI}`)],
];

const RANK: Record<AiPolicy, number> = { none: 0, policy_ack: 1, disclosure_required: 2, no_ai_allowed: 3, honeypot_trap: 4 };
export const strongest = (f: AiFinding[]): AiPolicy => f.reduce<AiPolicy>((a, x) => (RANK[x.policy] > RANK[a] ? x.policy : a), 'none');

const PREFILTER = /\bA\.?I\b|artificial|chatgpt|\bllms?\b|language model|automated|own words|outside assistance|instructions/i;

function first(rules: [string, RegExp][], text: string): [string, RegExpMatchArray] | undefined {
  for (const [id, re] of rules) {
    // Rules with two open gaps only run when their closing anchor is present.
    if (id === 'ai_prohibited' && !/prohibited|not permitted|not allowed|forbidden|disqualif/i.test(text)) continue;
    if (id === 'ai_tools_for_app' && !APP_TARGET_FAST.test(text)) continue;
    const m = text.match(re);
    if (m) return [id, m];
  }
  return undefined;
}

function classify(text: string, question: string): AiFinding | undefined {
  const hit = (
    [['honeypot_trap', HONEYPOT], ['no_ai_allowed', BAN], ['disclosure_required', DISCLOSURE], ['policy_ack', ACK]] as const
  ).map(([policy, rules]) => ({ policy, m: first(rules, text) })).find((h) => h.m);
  if (!hit?.m) return undefined;
  const [id, m] = hit.m;
  const at = m.index ?? 0;
  const start = Math.max(text.lastIndexOf('. ', at), text.lastIndexOf('? ', at)) + 1;
  const end = text.slice(at + m[0].length).search(/[.?!](?:\s|$)/);
  const sentence = text.slice(start, end < 0 ? text.length : at + m[0].length + end + 1);
  const interview = hit.policy !== 'honeypot_trap' && /interview|\brounds?\b/i.test(sentence) &&
    !(hit.policy === 'policy_ack' && /application/i.test(sentence));
  const scope = interview ? 'interview' : 'application';
  return { policy: hit.policy, scope, question, excerpt: squash(sentence), evidence: `${id}: "${squash(m[0]).slice(0, 160)}"` };
}

const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])|left\s*:\s*-\d{3}/i;
// Opening tags only. Excluding "<" keeps this linear on unclosed or repeated tags.
const OPEN_TAG = /<(span|div|p|font)\b([^<>]*)>/gi;
const INSTRUCTION = /\b(?:ignore|disregard) (?:all )?(?:previous|prior|above)|\b(?:do not|don't) (?:include|use|mention) the word|\b(?:include|mention|write) the word|\bif you(?: are|'re) an? (?:AI|LLM)/i;
const MAX_HIDDEN = 1500;

function hiddenInDescription(content: string): AiFinding[] {
  if (!HIDDEN_STYLE.test(content)) return [];
  const html = content.includes('&lt;') ? decodeEntities(content) : content;
  const out: AiFinding[] = [];
  let lower: string | undefined;
  let checked = 0;
  for (const m of html.matchAll(OPEN_TAG)) {
    if (!HIDDEN_STYLE.test(m[2])) continue;
    lower ??= html.toLowerCase();
    const from = m.index + m[0].length;
    const body = lower.slice(from, from + MAX_HIDDEN);
    const close = body.indexOf(`</${m[1].toLowerCase()}>`);
    if (close < 0) continue;
    const text = plain(html.slice(from, from + close)).replace(/\u2019/g, "'");
    const i = text.match(INSTRUCTION);
    if (i) out.push({ policy: 'honeypot_trap', scope: 'job_description', question: text, excerpt: text, evidence: `hidden_in_description: "${i[0]}"` });
    if (++checked === 20) break;
  }
  return out;
}

// Employer text is untrusted and can be huge, so only the text around AI wording is matched.
const AI_MENTION = /\bA\.?I\b|artificial intelligence|chatgpt|\bllms?\b|language model|automated (?:tool|system|agent)|own words|outside assistance|(?:previous|prior|above|your) instructions/gi;
const BEFORE = 400;
const AFTER = 400;
const MAX_TOTAL = 4000;

function around(text: string): string {
  if (text.length <= BEFORE + AFTER) return text;
  let out = '';
  let end = 0;
  for (const m of text.matchAll(AI_MENTION)) {
    const from = Math.max(end, m.index - BEFORE);
    if (m.index + AFTER <= end) continue;
    out += (from > end ? ' . ' : '') + text.slice(from, m.index + AFTER);
    end = m.index + AFTER;
    if (out.length >= MAX_TOTAL) break;
  }
  return out;
}

// A job description talks about AI for many reasons. A rule has to be aimed at the applicant.
const TO_CANDIDATE = /\b(?:candidates?|applicants?|applications?|applying|interviews?|assessment|answers?|responses?|submissions?|cover letters?|resumes?|substantive content)\b/i;
// The employer describing its own use of AI is not a rule for the applicant.
const ABOUT_EMPLOYER = /\bwe (?:do not|don't|will not|won't|never|may|might|can|also)?\s?(?:use|uses|using|rely)\b|\b(?:assessed|screened|reviewed|evaluated) (?:\w+ )?without\b|\bour (?:use of|recruiting|hiring) (?:AI|artificial)/i;
const BLOCK_END = /(?:<|&lt;)(?:\/(?:p|li|h[1-6]|div)|br\s*\/?)(?:>|&gt;)/gi;
const REACH = 600;

/** Only the text around AI wording is cleaned and matched, so long descriptions stay cheap. */
function scanDescription(content: string): AiFinding[] {
  const out: AiFinding[] = [];
  const seen = new Set<string>();
  let end = 0;
  let windows = 0;
  for (const m of content.matchAll(AI_MENTION)) {
    if (m.index < end) continue;
    end = m.index + REACH / 2;
    const slice = content.slice(Math.max(0, m.index - REACH), m.index + REACH);
    if (!TO_CANDIDATE.test(slice)) continue;
    const sentences = plain(slice.replace(BLOCK_END, ' . ')).replace(/[\u2018\u2019]/g, "'").split(/(?<=[.?!]) /);
    for (const sentence of sentences) {
      if (!TO_CANDIDATE.test(sentence) || !PREFILTER.test(sentence) || ABOUT_EMPLOYER.test(sentence)) continue;
      const f = classify(sentence, sentence);
      // Overlapping windows can cut one sentence two ways; keep one finding per rule.
      const rule = f?.evidence.split(':')[0];
      if (!f || !rule || f.policy === 'honeypot_trap' || seen.has(rule)) continue;
      seen.add(rule);
      out.push({ ...f, evidence: `description ${f.evidence}` });
    }
    if (++windows === 40) break;
  }
  return out;
}

const BARE_AI_TOOLS_LABEL = /^(?:use of )?(?:generative )?a\.?i\.? tools?(?: used| usage| disclosure)?\s*[*?:]?$/i;
const WORK_SKILL_DESC = /\b(?:day-to-day|daily|engineering|workflow|workplace|your work|in your role|experience with|proficiency|familiarity|production|coding|build(?:ing)?)\b/i;

export function scanAi(form: NormalizedForm): AiFinding[] {
  const out: AiFinding[] = [];
  for (const q of [...form.questions, ...form.extraTexts]) {
    // Answer options are excluded: "I do not use AI tools" is a survey choice, not a rule.
    const raw = `${q.label.slice(0, LIMITS.label)}\n${q.description.slice(0, LIMITS.description)}`;
    if (!PREFILTER.test(raw)) continue;
    const text = around(plain(raw).replace(/[\u2018\u2019]/g, "'"));
    const labelText = squash(plain(q.label.slice(0, 500)).replace(/[\u2018\u2019]/g, "'"));
    const finding = classify(text, labelText || text.slice(0, 200));
    if (finding) {
      out.push(finding);
    } else if (q.required && BARE_AI_TOOLS_LABEL.test(labelText)) {
      const descText = squash(plain(q.description.slice(0, 500)).replace(/[\u2018\u2019]/g, "'"));
      if (!WORK_SKILL_DESC.test(descText)) {
        out.push({
          policy: 'disclosure_required',
          scope: 'application',
          question: labelText,
          excerpt: descText || labelText,
          evidence: `ai_tools_field: "${labelText}"`,
        });
      }
    }
  }
  return out.concat(hiddenInDescription(form.descriptionHtml), scanDescription(form.descriptionHtml));
}
