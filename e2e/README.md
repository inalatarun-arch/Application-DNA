# Browser tests

These drive the built app in a real Chrome. Everything outside the app (AI, Jira, Confluence, ServiceNow, Teams, sign-in) is a stand-in from `stand-ins.mjs`; the gateway and the database rules are the real ones.

Needs Python with Playwright, Google Chrome and Postgres 15 or newer.

```bash
npm ci && npm run build
python3 e2e/run.py                  # every page and feature, one person
python3 e2e/run.py path/to/old/dist # the same, starting from data made by an older build
python3 e2e/team.py                 # four people sharing a workspace
python3 e2e/audit.py path/to/axe.min.js   # accessibility and smoothness, light and dark
```

`E2E_ONLY=templates,template_docs python3 e2e/run.py` runs just those parts. `fixtures/` holds the invented company files the template tests use; `fixtures/make.py` makes them, and the `-resaved` ones are the same files saved again by LibreOffice.

Screenshots go to `/tmp/e2e-out`.
