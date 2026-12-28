# Application DNA

One place for what your applications do and for the projects that change them. Runs fully in the browser:
React, TypeScript and Tailwind, with data in IndexedDB (Dexie) and AI through your own key. Sharing with a team and connecting company tools are optional.

## Run locally
```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
```

## Notes
- Routing uses `HashRouter` and `base: './'`, so `dist/` works on any static host or sub-path with no rewrite rules.
- Choose the AI provider in Settings > AI configuration: Google Gemini, Anthropic Claude, or any OpenAI-compatible service (OpenAI, OpenRouter, Groq, Mistral, local servers; set the base URL). Each provider has its own encrypted key, live model list and model-per-feature settings. Calls go straight from the browser to the provider you pick.
- **No API key? Use Claude Code.** `claude-bridge/` is a small local server (and Claude Code MCP server) that answers every AI feature through your Claude Code login. Settings > AI configuration > OpenAI or compatible > **Use Claude Code bridge**. The same bridge hosts the **application crawler** (live URL and/or repository link, feeding AI application capture). See [claude-bridge/README.md](claude-bridge/README.md).
- Each key lives in an encrypted vault (AES-256-GCM, passphrase or device mode) in Settings > AI configuration. For Gemini only, you can instead deploy the server proxy in `proxy/` (see `proxy/README.md`) so no key reaches the browser.
- All Gemini traffic goes through `src/services/geminiService.ts`.
- The production build adds a Content-Security-Policy (`vite.config.ts`) that only lets the app's own bundled scripts run. If a new feature loads a script, font or frame from another site, it must be added there on purpose. Check the browser console for "Content Security Policy" messages after a deploy.
- Backups exclude API keys by default; when included they are encrypted with a backup passphrase. The optional proxy in `proxy/` requires an access token.
- Schema changes: add a new `this.version(n)` block in `src/db/db.ts` and bump `DB_SCHEMA_VERSION`.

## Documentation

- [Application DNA Product & User Guide](docs/APPLICATION-DNA-PRODUCT-USER-GUIDE.md): product overview, capabilities, user workflows, AI behavior, operating guidance, current limitations and recommended BA lifecycle.
- [Team workspace](backend/README.md): share data with roles.
- [Connector gateway](gateway/README.md): Jira, Azure DevOps, ServiceNow, Confluence, SharePoint, Teams.
- [Browser tests](e2e/README.md).

## What's new in this version
- **Templates**: upload your own Word and Excel formats for BRDs, functional and technical designs, sign-off pages and test cases. Set them for the organisation, a team or an application, choose what fills each section, and download in your own styling. Admins decide who can publish.
- **Test cases in Excel**: bring existing cases in, and download them in your own workbook with your own columns.
- **Assistant**: picks the right specialist for each question, cites records inside the answer, and prepares a delivery pack (impact, missing tests, conflicting rules, risks, sign-off) in one request. You can write your own specialists and share your screen.
- **Contradicting rules**: found by comparing numbers and wording, and with AI when you ask.
- **Defects**: earlier defects like the open one are shown and used when looking for the cause.
- **Release**: automated runs are kept and appear in the RTM; a status report is worked out from the records.
- **GitHub** (Connections): link components to files, get an alert when the code changes, record builds. Reads only.
- **Company tools** (Connections): ready for keys. Needs the gateway.
- **Team**: shared workspace with viewer, editor, approver and admin. Needs a Supabase project.
- **Time saved**: time work by hand and with the app, and compare the medians.
- **AI usage and limit** (Settings): tokens per feature, optional cost, and a monthly stop.
- **Blueprints**: save one application's knowledge as a file and add it to another workspace.
- **Assistant basics**: ask about the repository or ask it to draft requirements, test cases, defects and impact assessments. Nothing is saved until you approve it. Supports screenshots, one-off screen capture, dictation where the browser offers it, saved tasks and a short memory.
- **Alerts**: rule-based checks for gaps and risks (no AI).
- **Change history**: every create, update and delete, with the Assistant's changes marked.
- **Sign-off**: a document is approved only when every required role has approved.
- **Release** (Testing page): readiness checklist, release notes and JUnit XML result import.
- **Bulk application import**: on the Applications page, *Import from file* reads one file that lists many applications (spreadsheet/CSV columns are mapped automatically without AI; documents, PDFs, images and notes are read by the AI), shows every application for review, matches existing ones by name, and saves them in one go. Tick *Also extract modules, screens, functionalities and technical components* to read a long specification section by section (Word files keep their headings and tables) and build the detailed knowledge for every application, including integrations, database objects and API endpoints, with a per-application review before anything is saved. Sections about test cases, defects, approvals and appendices are skipped.
- **Prompts** are centralised in `src/prompts/`, with JSON repair, retries and cut-off detection.
- **Application Extractor** has a review screen: accept, reject or ask Gemini to change items before they are saved.
- **Process flows** export to BPMN 2.0, draw.io and Visio (.vsdx), and can be changed by typing an instruction (delta edits, so few tokens).
- **Module diagrams** come in three separately labelled views: a business-process swimlane (lanes are roles, applications and external systems; order comes only from the documented Business Process, never from IDs), a screen/function relationship map, and a cross-application integration map. Edges are typed (sequence, handoff, depends on, related to, data flow, conditional branch), uncertain or conflicting documentation is drawn dashed amber and listed under "Gaps and uncertainties".
- **Projects**: impact analysis and the future-state flow work from a ranked, size-limited digest of the application (lean / standard / deep).
- **Studio**: FDD (5-section template), FRD, TDD and stories; download as DOCX or Markdown, or ask Gemini to revise a section.
- **Tests** (`npm test`) cover Gemini parsing, file payloads, flow logic, DOCX/Visio output and the FDD pipeline. `npm run lint` is advisory in CI.

## Lockfile
CI and deploy use `npm ci`, which needs `package-lock.json`. If it is missing or `package.json` changed, open Actions > "Update lockfile" > Run workflow once; it commits the lockfile and then starts a deploy. CI also runs `npm audit` on production dependencies, and Dependabot proposes weekly updates.
