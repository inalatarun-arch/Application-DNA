# Connector gateway

Jira, Azure DevOps, Confluence, ServiceNow and SharePoint do not accept requests straight from a web page, and their passwords should never sit in a browser. This small server holds them and passes on only the requests the app needs. Until it is set up, the Connections page shows each tool as "Waiting for keys" and nothing else in the app changes.

You can set it up from a browser. No terminal is needed.

> Use a company account and company data only after your organisation has agreed. Until then, use a free trial site of each tool with made-up data.

## 1. Create it (Cloudflare, free plan)

1. Sign in at https://dash.cloudflare.com and open **Compute > Workers & Pages**.
2. Choose **Create**, start from the "Hello World" Worker, name it `dna-gateway`, and deploy it.
3. Open **Edit code**. Delete what is there, paste all of [`worker.js`](worker.js), and choose **Deploy**.
4. Open the Worker's **Settings > Variables and Secrets** and add:

| Name | Value |
|---|---|
| `ALLOWED_ORIGINS` | The address of the app without a path, for example `https://inalatarun-arch.github.io` |
| `GATEWAY_TOKEN` | A random text of at least 24 characters. A password manager can make one. Choose type **Secret**. |

5. In the app, open **Connections > Company tools**, paste the Worker's address and the token, and choose **Connect**.

Menu names in the Cloudflare dashboard change from time to time. If one differs, look for the closest match.

With a team workspace (see [`backend/README.md`](../backend/README.md)), leave out `GATEWAY_TOKEN` and add `TEAM_URL`, `TEAM_ANON_KEY` and `TEAM_WORKSPACE_ID` instead. Each member's own sign-in is then the pass, viewers cannot create or post anything, and AI use counts against the monthly limit set by the admin.

## 2. Add the keys for the tools you use

Add these in the same place. Use type **Secret** for every token and password. Then choose **Check again** and **Test** in the app.

| Tool | Settings | Where to get them |
|---|---|---|
| Jira | `JIRA_URL` (`https://yourcompany.atlassian.net`), `JIRA_EMAIL`, `JIRA_TOKEN`, `JIRA_PROJECT` (default project key) | API token: https://id.atlassian.com/manage-profile/security/api-tokens |
| Azure DevOps | `AZURE_ORG`, `AZURE_PROJECT`, `AZURE_TOKEN` | User settings > Personal access tokens, with **Work Items: Read & write** only |
| ServiceNow | `SERVICENOW_URL`, `SERVICENOW_USER`, `SERVICENOW_PASSWORD` | A separate account that can read incidents |
| Confluence | `CONFLUENCE_URL` (same site as Jira), `CONFLUENCE_EMAIL`, `CONFLUENCE_TOKEN`, `CONFLUENCE_SPACE` (default space key) | The same kind of token as Jira |
| SharePoint | `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `SHAREPOINT_SITE_ID` | Your IT team registers an app in Microsoft Entra with the application permission `Sites.Selected` and gives it read access to one site |
| Microsoft Teams | `TEAMS_WEBHOOK_URL` | In the channel: **Workflows > Send webhook alerts to a channel**, then copy the address |
| Gemini | `GEMINI_API_KEY` | Google AI Studio. Then tick "Send Gemini requests through the gateway" in the app |

## What it can and cannot do

- It can search, open, create and check the status of tickets, search and publish Confluence pages, read SharePoint files, and post to one Teams channel. It cannot delete anything.
- It answers only the addresses in `ALLOWED_ORIGINS`, and only with a valid token or member sign-in.
- It calls only the hosts in its own settings. The app cannot make it call another address.
- Nothing is stored on it, and the keys are never sent to the browser.

## On your own server

Use this when company data may not leave the company network. With Node 20 or newer, `node gateway/server.mjs` serves the app and the gateway from one address. [`deploy/Dockerfile`](../deploy/Dockerfile) packages the same thing as a container. The gateway address is then `https://your-address/gateway`. Put it behind your usual HTTPS front end.

## Tests

`npm run test:gateway` checks every request against stand-ins built from each vendor's published API documentation. It has not been run against real accounts, so press **Test** for each tool after adding its keys.
