import type { FormAdapter, NormalizedForm, NormalizedQuestion } from '../types.ts';

type Any = Record<string, any>;
const arr = (v: unknown): Any[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

function question(q: Any): NormalizedQuestion {
  const fields = arr(q.fields);
  const types = fields.map((f) => String(f.type));
  const kind = types.includes('input_file') ? 'file'
    : types.some((t) => t.startsWith('multi_value')) ? 'select'
    : types.includes('textarea') ? 'textarea'
    : types.includes('input_text') ? 'text' : 'other';
  return {
    label: String(q.label ?? ''),
    description: String(q.description ?? ''),
    required: Boolean(q.required),
    custom: String(fields[0]?.name ?? '').startsWith('question_'),
    kind,
    options: fields.flatMap((f) => arr(f.values).map((v) => String(v.label ?? ''))),
  };
}

export const greenhouseAdapter: FormAdapter = {
  source: 'greenhouse',
  matches: (p) => Array.isArray((p as Any)?.questions),
  normalize(p): NormalizedForm {
    const job = p as Any;
    const extra = [...arr(job.compliance), ...arr(job.demographic_questions?.questions ?? job.demographic_questions)]
      .flatMap((block) => (Array.isArray(block.questions) ? [block, ...arr(block.questions)] : [block]));
    return {
      source: 'greenhouse',
      title: String(job.title ?? ''),
      company: String(job.company_name ?? ''),
      location: String(job.location?.name ?? ''),
      descriptionHtml: String(job.content ?? ''),
      questions: arr(job.questions).map(question),
      extraTexts: extra.map(question),
    };
  },
};
