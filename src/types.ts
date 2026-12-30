export type Verdict = 'clear' | 'check_knockout' | 'likely_disqualified' | 'ai_restricted' | 'ai_trap_detected';
export type KnockoutCategory =
  | 'sponsorship' | 'work_auth' | 'location' | 'years_exp' | 'onsite' | 'relocation' | 'degree' | 'other';
export type MatchStatus = 'pass' | 'fail' | 'unknown';
export type AiPolicy = 'none' | 'disclosure_required' | 'no_ai_allowed' | 'policy_ack' | 'honeypot_trap';
export type AiScope = 'application' | 'interview' | 'job_description';

export interface CandidateProfile {
  workAuthUS?: boolean;
  needsSponsorship?: boolean;
  yearsExp?: number;
  /** US state, two letter code or full name. */
  locationState?: string;
  willingToRelocate?: boolean;
  openToOnsite?: boolean;
  /** Holds at least a bachelor's degree. */
  hasDegree?: boolean;
}

export interface NormalizedQuestion {
  label: string;
  description: string;
  required: boolean;
  /** Employer-written, so eligible for knockout and essay checks. */
  custom: boolean;
  kind: 'select' | 'text' | 'textarea' | 'file' | 'other';
  options: string[];
}

export interface NormalizedForm {
  source: string;
  title: string;
  company: string;
  location: string;
  /** Raw job description HTML, possibly entity encoded. */
  descriptionHtml: string;
  questions: NormalizedQuestion[];
  /** Compliance and demographic blocks: scanned for AI rules only. */
  extraTexts: NormalizedQuestion[];
}

/** Add Lever or Ashby support by implementing this and passing it to xray(). */
export interface FormAdapter {
  source: string;
  matches(payload: unknown): boolean;
  normalize(payload: unknown): NormalizedForm;
}

/** Employer text is untrusted. These are 2 to 10 times the largest values in 320 saved jobs. */
export const LIMITS = { questions: 100, label: 4000, description: 30_000, descriptionHtml: 200_000 } as const;

export interface Knockout {
  question: string;
  category: KnockoutCategory;
  categories: KnockoutCategory[];
  required: boolean;
  matchStatus: MatchStatus;
  reason: string;
}

export interface AiFinding {
  policy: Exclude<AiPolicy, 'none'>;
  scope: AiScope;
  question: string;
  /** The employer's sentence that matched. */
  excerpt: string;
  /** Rule id plus the matched words. */
  evidence: string;
}

export interface FormXrayReport {
  source: string;
  title: string;
  company: string;
  verdict: Verdict;
  knockouts: Knockout[];
  essays: { count: number; prompts: { question: string; required: boolean }[] };
  aiPolicy: AiPolicy;
  aiFindings: AiFinding[];
  sponsorshipStance: 'offered' | 'not_offered' | 'unstated';
  summaryLine: string;
  /** True when the input was longer than LIMITS and part of it was not read. */
  truncated: boolean;
}
