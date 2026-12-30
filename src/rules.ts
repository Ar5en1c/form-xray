// Knockout and essay classification rules.
import type { NormalizedQuestion } from './types.ts';

const rx = (s: string) => new RegExp(s, 'i');

const NOT_KO = rx(
  "privacy|consent|text message|sms|how did you (hear|find|discover|come)|where did you (see|hear)|" +
  "(previously|ever|currently) (been )?(employed|worked|applied|engaged)|have you (ever )?(worked|applied|been (previously )?(employed|interviewed))|" +
  "current (or former )?employee|were you (ever employed|referred)|relative|related to|relationship|non-?compet|" +
  "salary|compensation|pronoun|linkedin|certify|camera|" +
  "(interview|call|session|video|audio)[^.?]{0,30}recorded|recorded (interview|video|session|call)|being recorded|recorded and|future (job )?openings|future opportunities|" +
  "gender|preferred name|months internship");

export type RawCategory =
  | 'sponsorship' | 'work_auth' | 'clearance_export' | 'relocation' | 'onsite' | 'location'
  | 'min_years' | 'degree' | 'licence' | 'age' | 'availability';

// Age wording, which must not be read as years of experience.
export const AGE = '\\b\\d{1,3} years of age|\\b\\d{1,3} years old|\\b(?:over|under) (?:the )?age of \\d{1,3}|\\bat least 18\\b|18 years(?: or older| and older)|minimum (?:legal )?age';
const AGE_ALL = new RegExp(AGE, 'gi');

const RULES: [RawCategory, RegExp][] = [
  ['sponsorship', rx('sponsor|current visa|visa status|immigration (case|support)|h-?1b')],
  ['work_auth', rx("authori[sz](ed|ation) to (work|reside)|work authori[sz]ation|(legally|lawfully) (authori[sz]ed|eligible|work)|" +
    '(eligible|right) to (work|reside)|eligib(le|ility) (to work|for employment)|authorized to work|verification of your legal right')],
  ['clearance_export', rx('clearance|\\bitar\\b|export (control|compliance|licens)|u\\.?s\\.? citizen|citizenship|national(s)? (exclusively )?of|protected individual|controlled goods')],
  ['relocation', rx('relocat')],
  ['onsite', rx('on-?site|in[- ](the )?office|from (the |our )?office|office[- ]?(\\d|location requirement)|hybrid|commut|come into|in-person|' +
    '\\d days (a|per) week|days (working )?from the office|work location\\?')],
  ['location', rx("(do|are) you[^?]{0,160}\\b(currently )?(reside|live|located|based)\\b|(what|which) (us )?(state|country|region|country/region)\\b[^?]{0,160}(reside|based|located|residence|live)|" +
    '(state|country) (in which you|where you)[^?]{0,160}(reside|located|live)|(country|state) of residence|you are located|intend to reside|' +
    'do you plan to work|current(ly)? location')],
  ['min_years', rx("(?<!\\d)\\d{1,3}\\s*\\+?\\s*(or more )?years|how many years|years of[^?]{0,120}experience|at least \\d{1,3} months")],
  ['degree', rx("bachelor|master's degree|\\bdegree\\b|level of education|ph\\.?d\\b")],
  ['licence', rx('\\b(state bar|licen[sc]ed?|certification)\\b')],
  ['age', new RegExp(AGE, 'i')],
  ['availability', rx('travel|evening|weekend|holidays|shift|variable hours|hours (per|a) week|available to work (full|part)')],
];

const TEXT_LOCATION_ONLY = rx('where|what (city|country|is your)|city|location|residence');
const PROSE = rx("\\bwhy\\b|describe|tell us|explain|what (excites|interests|motivates|makes you|about this|do you think)|" +
  "what's (something|driving)|example of|share (how|why)|in one sentence|proud");
const FACT = rx("salary|compensation|linkedin|profile|website|portfolio|address|\\bname\\b|hear about|heard about|where did you|time zone|" +
  "paste your|if (\"|')?other|if you selected|referr|how did you hear");
const ACKNOWLEDGE = rx('acknowledg');
// An "I acknowledge" question that states a real requirement is still a screen.
const HARD: RawCategory[] = ['work_auth', 'sponsorship', 'onsite', 'relocation'];
// A yes/no sponsorship or work rights question asked in a text box, often ending "if yes, please explain".
const YES_NO_RIGHTS = /^(?:do|are|will|would|have|can|is)\b.{0,200}?(?:sponsor|visa\b|authori[sz])/i;
const SKILL_RATING = rx('\\brate\\b|your (?:level of )?knowledge|level of (?:knowledge|proficiency)|proficiency');

// Conditional follow-ups that collect a fact, not an essay.
const FOLLOW_UP_FACT = rx('self-describe|^if (not|so|yes|no|you)\\b[^.?]*\\b(sponsorship|visa|location|relocat|relative|previously|accommodation)');

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/\u2019/g, "'");

/** Longer labels are cut: screening questions are short, and employer text is untrusted. */
const MAX_LABEL = 1500;

const isRightsQuestion = (label: string) => YES_NO_RIGHTS.test(label);

export function knockoutCategories(q: NormalizedQuestion): RawCategory[] {
  if (!q.custom || q.kind === 'file') return [];
  const label = tidy(q.label.slice(0, MAX_LABEL));
  if (NOT_KO.test(label)) return [];
  const withoutAge = label.replace(AGE_ALL, ' ');
  const cats = RULES.filter(([c, p]) => p.test(c === 'min_years' ? withoutAge : label)).map(([c]) => c);
  if (ACKNOWLEDGE.test(label) && !cats.some((c) => HARD.includes(c))) return [];
  if (q.kind !== 'select') {
    if (q.kind === 'textarea' && PROSE.test(label) && !isRightsQuestion(label)) return [];
    if (cats.length === 1 && cats[0] === 'location' && TEXT_LOCATION_ONLY.test(label)) return [];
  }
  return cats;
}

export function isEssay(q: NormalizedQuestion): boolean {
  if (!q.custom || q.kind === 'select' || q.kind === 'file') return false;
  const label = tidy(q.label.slice(0, MAX_LABEL));
  if (isRightsQuestion(label) || (q.kind === 'text' && SKILL_RATING.test(label))) return false;
  return PROSE.test(label) && !FACT.test(label) && !FOLLOW_UP_FACT.test(label);
}
