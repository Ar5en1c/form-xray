import type {
  AiFinding, AiPolicy, CandidateProfile, FormAdapter, FormXrayReport, Knockout, NormalizedForm, NormalizedQuestion, Verdict,
} from './types.ts';
import { LIMITS } from './types.ts';
import { greenhouseAdapter } from './adapters/greenhouse.ts';
import { leverAdapter } from './leverAdapter.ts';
import { isEssay, knockoutCategories } from './rules.ts';
import { match, PUBLIC_CATEGORY, relevant, sponsorshipStance } from './match.ts';
import { scanAi, strongest } from './aiPolicy.ts';
import { squash } from './text.ts';

export type * from './types.ts';

export const ADAPTERS: FormAdapter[] = [greenhouseAdapter, leverAdapter];

export function xray(payload: unknown, profile: CandidateProfile = {}, adapters: FormAdapter[] = ADAPTERS): FormXrayReport {
  const adapter = adapters.find((a) => a.matches(payload));
  if (!adapter) throw new Error('form-xray: unsupported payload (expected Greenhouse ?questions=true JSON or a Lever apply page)');
  return xrayForm(adapter.normalize(payload), profile);
}

function bounded(form: NormalizedForm): { form: NormalizedForm; truncated: boolean } {
  let truncated = false;
  const cut = (s: string, max: number) => (s.length > max ? ((truncated = true), s.slice(0, max)) : s);
  const list = (qs: NormalizedQuestion[]) => (qs.length > LIMITS.questions ? ((truncated = true), qs.slice(0, LIMITS.questions)) : qs)
    .map((q) => ({ ...q, label: cut(q.label, LIMITS.label), description: cut(q.description, LIMITS.description) }));
  const out = {
    ...form, questions: list(form.questions), extraTexts: list(form.extraTexts),
    descriptionHtml: cut(form.descriptionHtml, LIMITS.descriptionHtml),
  };
  return { form: out, truncated };
}

export function xrayForm(input: NormalizedForm, profile: CandidateProfile = {}): FormXrayReport {
  const { form, truncated } = bounded(input);
  const stance = sponsorshipStance(`${form.descriptionHtml} . ${form.questions.map((q) => q.description).join(' . ')}`);

  const knockouts: Knockout[] = [];
  for (const q of form.questions) {
    const raw = knockoutCategories(q);
    if (!raw.length) continue;
    const label = squash(q.label.slice(0, 1500)).replace(/\u2019/g, "'");
    const cats = relevant(raw, label);
    const [matchStatus, reason, ordered] = match(cats, { q, label, form, profile, stance });
    const categories = [...new Set(ordered.map((c) => PUBLIC_CATEGORY[c]))];
    knockouts.push({ question: squash(q.label), category: categories[0], categories, required: q.required, matchStatus, reason });
  }

  const prompts = form.questions.filter(isEssay).map((q) => ({ question: squash(q.label), required: q.required }));
  const aiFindings = scanAi(form);
  const aiPolicy = strongest(aiFindings);
  const decided = decide(knockouts, aiPolicy);
  const verdict = truncated && decided === 'clear' ? 'check_knockout' : decided;
  return {
    source: form.source, title: form.title, company: form.company, verdict, knockouts,
    essays: { count: prompts.length, prompts }, aiPolicy, aiFindings, sponsorshipStance: stance,
    summaryLine: summarize(verdict, knockouts, prompts.length, aiPolicy, aiFindings) + (truncated ? ' | form too long to read fully' : ''),
    truncated,
  };
}

function decide(knockouts: Knockout[], ai: AiPolicy): Verdict {
  if (ai === 'honeypot_trap') return 'ai_trap_detected';
  if (knockouts.some((k) => k.required && k.matchStatus === 'fail')) return 'likely_disqualified';
  if (ai === 'no_ai_allowed' || ai === 'disclosure_required') return 'ai_restricted';
  return knockouts.some((k) => k.matchStatus !== 'pass') ? 'check_knockout' : 'clear';
}

const NAMES: Record<string, string> = {
  sponsorship: 'sponsorship', work_auth: 'work rights', location: 'location', years_exp: 'years', onsite: 'onsite',
  relocation: 'relocation', degree: 'degree', other: 'other',
};

function summarize(verdict: Verdict, knockouts: Knockout[], essays: number, ai: AiPolicy, findings: AiFinding[]): string {
  const fails = knockouts.filter((k) => k.matchStatus === 'fail');
  const open = knockouts.filter((k) => k.matchStatus === 'unknown');
  const parts: string[] = [];
  const top = findings.find((f) => f.policy === ai);
  if (ai === 'honeypot_trap') parts.push('AI trap on this form, fill it in yourself');
  else if (ai === 'no_ai_allowed') parts.push(top?.scope === 'interview' ? 'No AI allowed in interviews' : 'No AI allowed');
  else if (ai === 'disclosure_required') parts.push('Asks if you used AI');
  if (fails.length) parts.push(`${fails[0].required ? 'Likely screen-out' : 'Mismatch'}: ${fails[0].reason}${fails.length > 1 ? ` (+${fails.length - 1} more)` : ''}`);
  if (open.length) parts.push(`Check ${[...new Set(open.map((k) => NAMES[k.category]))].slice(0, 3).join(', ')}`);
  if (!fails.length && !open.length && knockouts.length) parts.push('Screening answers match your profile');
  parts.push(essays ? `${essays} essay${essays > 1 ? 's' : ''}` : 'no essays');
  if (ai === 'policy_ack') parts.push('AI policy to accept');
  if (verdict === 'clear' && !knockouts.length) parts.unshift('No screening questions found');
  return parts.join(' | ');
}
