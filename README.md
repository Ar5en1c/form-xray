# form-xray

Deterministic screening question, essay, and AI policy scanner for Greenhouse and Lever job forms. Regex only, no LLM calls, and zero runtime dependencies.

## Install

```bash
git clone https://github.com/Ar5en1c/form-xray
cd form-xray
npm install
npm run build
```

Requires Node.js 22.6 or later (uses compiled ES modules in `dist/`, or runs TypeScript directly with `--experimental-strip-types`).

## Usage

```ts
import { xray } from 'form-xray';
import { xrayGreenhouseJobTool, runXrayTool } from 'form-xray/mcp';

const profile = { workAuthUS: true, needsSponsorship: true, yearsExp: 3, locationState: 'TX' };

// 1. Greenhouse (?questions=true JSON)
const ghReport = xray(greenhouseJson, profile);

// 2. Lever (server-rendered applyUrl HTML + optional posting descriptionHtml)
const leverReport = xray({ applyHtml: leverApplyPageHtml, descriptionHtml }, profile);

// 3. MCP tool (Greenhouse only, 66 tokens in o200k_base)
const compactReply = await runXrayTool({ board: 'example-labs', job_id: '12345' }, profile);
console.log(ghReport.verdict, leverReport.knockouts, xrayGreenhouseJobTool.name, compactReply.summary);
```

## Supported boards

| Board | Input | Status |
|---|---|---|
| Greenhouse | Public `?questions=true` JSON | Supported |
| Lever | `applyUrl` HTML string or `{ applyHtml, descriptionHtml }` | Supported |
| Ashby | Public JSON / static HTML | Not supported (requires browser DOM capture) |

Lever's public postings JSON does not include custom questions, so `form-xray` reads the card JSON embedded in the `applyUrl` HTML. Pass `descriptionHtml` from the Lever posting API as well, or sponsorship and AI wording in the job description will not be checked.

To support another ATS, implement `FormAdapter` (`src/types.ts`) and pass `[yourAdapter]` as the third argument to `xray()`.

## Honest caveats

- **English only.** Forms in other languages are not matched.
- **Audit personalized disqualification before user-facing rollout.** Do not treat `likely_disqualified` as ground truth without auditing on your own fresh sample. Known open gaps include `"US Person"` phrasing, `"number of years"` prompts, and behavioral essay prompts.
- **Survey options are ignored for AI rules.** Choices like `"I do not use AI tools"` inside a multiple-choice answer list are skipped so surveys do not look like bans.
- **Job description AI rules need candidate context.** Sentences in `descriptionHtml` only trigger when they refer to candidates, applicants, applications, or interviews.
- **Employer text is untrusted.** Escape `question`, `excerpt`, and `summaryLine` before rendering them in HTML. Inputs are bounded by `LIMITS` (`src/types.ts`); if an input exceeds those caps, `truncated` is `true` and `verdict` is never `clear`.
- **Work rights matching is US-only.** Questions for other countries stay `unknown`. Sponsorship is only marked `fail` when the posting explicitly states sponsorship is unavailable.
- **MCP tool scope.** `xrayGreenhouseJobTool` supports Greenhouse only and relies on the caller to supply the candidate profile from trusted server state.

## Development

```bash
npm run typecheck
npm run build
npm test
```

## License

MIT. Copyright (c) 2026 Kuldeep Singh. See [LICENSE](LICENSE).
