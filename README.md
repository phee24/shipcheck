# ShipCheck

Forge app for Codegeist 2026 (Atlassian). Category: Apps for Software Teams.
Bonus: Best apps with Teamwork Graph integration.

A 0-100 release-readiness score for every Jira work item, computed live
from Jira data (subtasks, blockers, assignee, due date, description, recent
activity), plus a Ship Radar project page (blocked, stale, unassigned, no
due date) and team workload from the Teamwork Graph. No Forge LLM calls,
no external services, no secrets.

## Status

Scaffold complete, validated offline (see `../BUILD.md`). Deploy and install
are blocked on an Atlassian account login: `forge login` first, then:

```
npm install
forge deploy -e development
forge install --demo-site
forge deploy -e production   # for the installation link
```

`app.id` in `manifest.yml` is still a placeholder; `forge create` fills it.

## Layout

- `manifest.yml`: `jira:issuePanel` + `jira:projectPage`, resolver, 6 scopes.
- `src/index.js`: resolver (`getIssueReadiness`, `getProjectRadar`, `getTeamWorkload`).
- `src/scoring.js`: score formula + radar buckets (pure, unit tested).
- `src/twg.js`: Teamwork Graph client (curated queries, paging, retries).
- `src/frontend/index.jsx`: issue panel. `src/frontend/radar.jsx`: Ship Radar.
- `test/scoring.test.js`: `npm test` (6 tests).
