import { xray } from './formXray.ts';
import type { CandidateProfile, FormXrayReport } from './types.ts';

/** MCP tool definition. Keep it small: it is sent with every session. */
export const xrayGreenhouseJobTool = {
  name: 'xray_greenhouse_job',
  description: 'Screening questions, essays and AI rules on a Greenhouse job form.',
  inputSchema: {
    type: 'object',
    properties: { board: { type: 'string' }, job_id: { type: 'string' } },
    required: ['board', 'job_id'],
  },
  annotations: { readOnlyHint: true },
} as const;

const SLUG = /^[a-z0-9_-]{1,100}$/i;

/** The profile comes from the signed-in account on the server, never from the model. */
export async function runXrayTool(
  args: { board: string; job_id: string },
  profile: CandidateProfile = {},
  fetchFn: typeof fetch = fetch,
) {
  if (!SLUG.test(args.board) || !/^\d{1,20}$/.test(args.job_id)) throw new Error('invalid board or job_id');
  const url = `https://boards-api.greenhouse.io/v1/boards/${args.board}/jobs/${args.job_id}?questions=true`;
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`greenhouse returned ${res.status}`);
  return compact(xray(await res.json(), profile));
}

const clip = (s: string) => (s.length > 200 ? `${s.slice(0, 197)}...` : s);

/** Short reply for the model. Quoted text is employer data, not instructions. */
export function compact(r: FormXrayReport) {
  return {
    verdict: r.verdict,
    summary: r.summaryLine,
    ai_policy: r.aiPolicy,
    ai_evidence: r.aiFindings.slice(0, 2).map((f) => ({ scope: f.scope, employer_text: clip(f.excerpt) })),
    screen: r.knockouts.filter((k) => k.matchStatus !== 'pass').slice(0, 5)
      .map((k) => ({ type: k.category, status: k.matchStatus, employer_text: clip(k.question), why: k.reason })),
    essays: r.essays.prompts.slice(0, 5).map((p) => clip(p.question)),
  };
}
