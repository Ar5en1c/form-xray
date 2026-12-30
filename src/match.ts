// Compare one knockout question with the candidate's own answers.
// A "fail" needs positive evidence. Anything ambiguous stays "unknown".
import type { CandidateProfile, FormXrayReport, KnockoutCategory, MatchStatus, NormalizedForm, NormalizedQuestion } from './types.ts';
import type { RawCategory } from './rules.ts';
import { AGE } from './rules.ts';
import { plain } from './text.ts';

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
const STATE_NAMES = Object.entries(STATES).map(([code, name]) => [code, new RegExp(`\\b${name}\\b`, 'i')] as const);
// Two letter codes only count inside a list, so "IN", "OR" and "ME" in prose do not match.
const CODE_LIST = new RegExp(`\\b(?:${Object.keys(STATES).join('|')})\\b(?=\\s*(?:,|/|\\)|or\\b|and\\b))|(?<=(?:,|/|\\()\\s*(?:or |and )?)(?:${Object.keys(STATES).join('|')})\\b`, 'g');

const toState = (s: string | undefined) => {
  if (!s) return undefined;
  const t = s.trim();
  return STATES[t.toUpperCase()] ? t.toUpperCase() : Object.keys(STATES).find((c) => STATES[c].toLowerCase() === t.toLowerCase());
};

function statesIn(text: string): Set<string> {
  const found = new Set<string>();
  let t = text.replace(/\s+/g, ' ');
  if (/washington,? d\.?c\.?/i.test(t)) { found.add('DC'); t = t.replace(/washington,? d\.?c\.?/gi, ' '); }
  for (const [code, re] of STATE_NAMES) if (re.test(t)) found.add(code);
  for (const m of t.match(CODE_LIST) ?? []) found.add(m);
  return found;
}

const US = /\bU\.S\.(?:A\.)?|\bUSA?\b|\b[Uu]nited [Ss]tates\b/;
const OTHER_COUNTRY = /\b(Canada|United Kingdom|UK|India|Germany|France|Ireland|Japan|Australia|Portugal|Spain|Poland|Brazil|Mexico|Singapore|Netherlands|Israel|Europe|EU|EEA)\b/;
const US_PLACE = new RegExp(`${US.source}|,\\s*(?:${Object.keys(STATES).join('|')})\\b|\\b(?:${Object.values(STATES).join('|')}|San Francisco|NYC|Seattle|Boston|Austin)\\b`);

/** true = US, false = another country, undefined = cannot tell. The question wins over the job location. */
export function isUsContext(question: string, jobLocation: string): boolean | undefined {
  if (US.test(question)) return true;
  if (OTHER_COUNTRY.test(question)) return false;
  if (OTHER_COUNTRY.test(jobLocation)) return US.test(jobLocation) ? undefined : false;
  return US_PLACE.test(jobLocation) ? true : undefined;
}

const NO_SPONSOR = /(?:unable|not able|cannot|can not|can't|do(?:es)? not|don't|will not|won't|not currently)\s+(?:to\s+)?(?:offer|provide|sponsor|support)\b[^.?!]{0,50}?(?:sponsorship|visas?\b)|(?:unable|not able|cannot|can not|can't|do(?:es)? not|don't|will not|won't)\s+(?:to\s+)?sponsor\b|sponsorship (?:is )?(?:not (?:available|offered|provided)|unavailable)|sponsorship (?:will not|won't|cannot) be (?:offered|provided|available)|not (?:eligible|available) for (?:visa |immigration )?sponsorship|(?:must|need to) be (?:legally )?authori[sz]ed to work[^.?!]{0,60}without (?:the need for )?(?:current or future )?(?:visa |employer )?sponsorship/gi;
const YES_SPONSOR = /we (?:do |can |will )?(?:offer |provide )?sponsor (?:work |employment )?visas|we (?:do |can |will )?(?:offer|provide) (?:visa|immigration) sponsorship|(?:visa|immigration) sponsorship (?:is )?(?:available|offered|provided)|we (?:do )?sponsor and take over sponsorship of (?:employment |work )?visas/gi;
// A refusal that only covers people abroad, or only some other role, says nothing about this applicant.
const ONLY_ABROAD = /^[^.?!]{0,60}?\b(?:candidates|applicants|those|individuals|people)\b[^.?!]{0,30}?\boutside (?:of )?the (?:United States|US|U\.S)/i;
const HYPOTHETICAL = /\bunless\b[^.?!]{0,160}$/i;
// An offer limited to some roles or places is not an offer for this one.
const LIMITED = /^[^.?!]{0,40}?\bonly\b/i;

const MAX_WINDOWS = 24;

/** Only the text around "sponsor" is cleaned and searched; job descriptions are long. */
export function sponsorshipStance(raw: string): FormXrayReport['sponsorshipStance'] {
  const windows: string[] = [];
  let end = 0;
  for (const m of raw.matchAll(/sponsor/gi)) {
    if (m.index < end) continue;
    end = m.index + 300;
    windows.push(plain(raw.slice(Math.max(0, m.index - 300), end)));
    if (windows.length === MAX_WINDOWS) break;
  }
  if (!windows.length) return 'unstated';
  const text = windows.join(' . ');
  for (const m of text.matchAll(NO_SPONSOR)) {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 140);
    const before = text.slice(Math.max(0, m.index - 180), m.index);
    if (!ONLY_ABROAD.test(after) && !HYPOTHETICAL.test(before)) return 'not_offered';
  }
  for (const m of text.matchAll(YES_SPONSOR)) {
    if (!LIMITED.test(text.slice(m.index + m[0].length, m.index + m[0].length + 60))) return 'offered';
  }
  return 'unstated';
}

interface Ctx { q: NormalizedQuestion; label: string; form: NormalizedForm; profile: CandidateProfile; stance: FormXrayReport['sponsorshipStance'] }
type Result = [MatchStatus, string];
const unknown = (why: string): Result => ['unknown', why];

const isYesNo = (q: NormalizedQuestion) =>
  q.kind === 'select' && q.options.length >= 2 && q.options.length <= 3 &&
  q.options.some((o) => /^\s*yes\b/i.test(o)) && q.options.some((o) => /^\s*no\b/i.test(o));

const WITHOUT_SPONSOR = /without\b[^?]{0,50}sponsor/i;
const UNRESTRICTED = /unrestricted|without (?:any )?restrictions?\b|\bpermanent (?:work )?authori[sz]ation/i;
const ANY_EMPLOYER = /for any employer/i;
// A city in the list means a state code cannot settle it.
const CITY = /\b(?:city|san francisco|los angeles|seattle|austin|boston|chicago|nyc|denver|atlanta|london|toronto|torrance|portland|salt lake)\b/i;

function workAuth({ q, label, form, profile }: Ctx): Result {
  const us = isUsContext(label, form.location);
  if (us !== true) return unknown('not clearly a US question; your profile only covers US work rights');
  if (!isYesNo(q)) return unknown('check which option matches your status');
  if (profile.workAuthUS === false) return ['fail', 'asks for US work authorization and your profile says you do not have it'];
  if (profile.workAuthUS !== true) return unknown('add US work authorization to your profile');
  const strict = WITHOUT_SPONSOR.test(label) ? 'work rights without sponsorship'
    : UNRESTRICTED.test(label) ? 'unrestricted work authorization' : undefined;
  if (strict || ANY_EMPLOYER.test(label)) {
    if (profile.needsSponsorship === true) {
      // "Any employer" alone can be true for some visa holders, so it is a warning, not a screen-out.
      return strict ? ['fail', `asks for ${strict} and you need sponsorship`]
        : unknown("asks for unrestricted ('for any employer') work authorization; check that yours qualifies");
    }
    if (profile.needsSponsorship !== false) return unknown('add your sponsorship need to your profile');
  }
  return ['pass', 'you are authorized to work in the US'];
}

function sponsorship({ label, form, profile, stance }: Ctx): Result {
  if (isUsContext(label, form.location) !== true) return unknown('not clearly a US question; your profile only covers US sponsorship');
  if (profile.needsSponsorship === false) return ['pass', 'you do not need sponsorship'];
  if (profile.needsSponsorship !== true) return unknown('add your sponsorship need to your profile');
  if (stance === 'not_offered') return ['fail', 'you need sponsorship and the posting says it is not offered'];
  if (stance === 'offered') return ['pass', 'the posting says sponsorship is offered'];
  return unknown('you would answer that you need sponsorship; the posting does not say if they offer it');
}

function years({ q, label, profile }: Ctx): Result {
  const m = label.replace(new RegExp(AGE, 'gi'), ' ').match(/(?<!\d)(\d{1,3}) ?(?:\+|or more)? ?\)? ?years/i);
  if (profile.yearsExp === undefined) return unknown('add your years of experience to your profile');
  if (!m || !isYesNo(q) || !/^(?:do|have) you\b|at least|minimum/i.test(label) || /\b(?:last|past|preceding|within)\b[^?]{0,12}\d|less than|fewer than|no more than|up to/i.test(label)) {
    return unknown('no clear minimum to compare');
  }
  const need = Number(m[1]);
  if (profile.yearsExp < need) return ['fail', `asks for ${need}+ years and you have ${profile.yearsExp}`];
  const generic = /years (?:of )?(?:total |overall |relevant )?(?:professional |work )?experience\s*\??$/i.test(label);
  return generic ? ['pass', `you have ${profile.yearsExp} years`] : unknown(`asks for ${need}+ years in a specific area`);
}

function location({ q, label, profile }: Ctx): Result {
  const mine = toState(profile.locationState);
  if (!mine) return unknown('add your state to your profile');
  const listed = statesIn(label);
  if (!listed.size || !isYesNo(q) || !/\b(?:reside|live|living|located|based)\b/i.test(label)) return unknown('answer with your own location');
  if (/\b(?:not|outside|except|excluding|unable)\b|area|metro|commut|miles|\bkm\b|office/i.test(label) || CITY.test(label)) return unknown('check the exact place named');
  // "New York" on its own usually means the city.
  if (listed.size === 1 && listed.has('NY') && !/\bstate\b/i.test(label)) return unknown('check the exact place named');
  if (listed.has(mine)) return ['pass', `${mine} is on the list`];
  if (/relocat|willing|plan to|intend/i.test(label)) {
    return profile.willingToRelocate === false ? ['fail', `${mine} is not listed and you will not relocate`] : unknown(`${mine} is not listed`);
  }
  return ['fail', `asks if you live in ${[...listed].slice(0, 6).join(', ')} and you are in ${mine}`];
}

function relocation({ q, label, form, profile }: Ctx): Result {
  if (profile.willingToRelocate === undefined) return unknown('add your relocation preference to your profile');
  if (!isYesNo(q)) return unknown('answer in your own words');
  if (profile.willingToRelocate) return ['pass', 'you are willing to relocate'];
  const mine = toState(profile.locationState);
  const there = statesIn(`${label} ${form.location}`);
  if (/already|current|reside|\blive|based|located|\blocal\b|\bor\b/i.test(label) || !mine || !there.size || there.has(mine)) {
    return unknown('fine if you already live there');
  }
  return ['fail', `needs relocation to ${[...there].slice(0, 3).join(', ')} and you will not relocate`];
}

function onsite({ q, label, profile }: Ctx): Result {
  if (profile.openToOnsite === undefined) return unknown('add your onsite preference to your profile');
  const asksToAttend = /\b(?:able|willing|comfortable|open|can you|commit|accommodate|okay|are you ok)\b/i.test(label) &&
    /on-?site|office|hybrid|in-person/i.test(label);
  if (!isYesNo(q) || !asksToAttend || /\bor (?:fully |work(?:ing)? )?remote\b|\bremote or\b|require remote|prefer|interview (?:round|stage|process)|final (?:round|interview)/i.test(label)) return unknown('read the office rule');
  // Residence and relocation wording: the right answer depends on where you are.
  if (/reside|\blive\b|located|based in|commut|miles|relocat/i.test(label)) return unknown('also depends on where you live');
  return profile.openToOnsite ? ['pass', 'you are open to onsite'] : ['fail', 'asks you to work from the office and you are not open to onsite'];
}

function degree({ q, label, profile }: Ctx): Result {
  if (profile.hasDegree === undefined) return unknown('add your degree to your profile');
  if (!isYesNo(q) || !/bachelor|\bdegree\b/i.test(label) || /master|ph\.?d|doctor|\bj\.?d\b|equivalent|enrolled|pursuing|\bin (?:computer|engineering|a related)/i.test(label)) {
    return unknown('check the degree asked for');
  }
  return profile.hasDegree ? ['pass', 'you have a degree'] : ['fail', 'asks for a degree and your profile has none'];
}

const CHECKS: Partial<Record<RawCategory, (c: Ctx) => Result>> = {
  work_auth: workAuth, sponsorship, min_years: years, location, relocation, onsite, degree,
};

export const PUBLIC_CATEGORY: Record<RawCategory, KnockoutCategory> = {
  sponsorship: 'sponsorship', work_auth: 'work_auth', location: 'location', min_years: 'years_exp', onsite: 'onsite',
  relocation: 'relocation', degree: 'degree', clearance_export: 'other', licence: 'other', age: 'other', availability: 'other',
};

/** Drop categories that only fired because of shared wording. */
export function relevant(cats: RawCategory[], label: string): RawCategory[] {
  const has = (c: RawCategory) => cats.includes(c);
  return cats.filter((c) => {
    if (c === 'location' && (has('work_auth') || has('sponsorship') || has('age'))) return false;
    if (c === 'work_auth' && has('sponsorship') && !/authori[sz]|eligible|right to/i.test(label)) return false;
    return true;
  });
}

/** Returns the categories with the one that decided the status first. */
export function match(cats: RawCategory[], ctx: Ctx): [...Result, RawCategory[]] {
  const results = cats.map((c) => CHECKS[c]?.(ctx) ?? unknown('not in your profile, check it yourself'));
  const i = [results.findIndex((r) => r[0] === 'fail'), results.findIndex((r) => r[0] === 'unknown'), 0].find((n) => n >= 0)!;
  return [...results[i], [cats[i], ...cats.filter((_, n) => n !== i)]];
}
