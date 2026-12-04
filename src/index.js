// ShipCheck resolver: all backend logic for the Jira issue panel and the
// Ship Radar project page. No Forge LLM calls, no external HTTP calls, no
// paid APIs. Everything reads live Jira data as the viewing user, plus the
// Teamwork Graph for team workload (which degrades gracefully to Jira-only
// data when the graph is unavailable or its scopes were not granted).

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { computeReadiness, computeRadar, isDoneStatus } from './scoring.js';
import { teamWorkloadFromGraph } from './twg.js';

const resolver = new Resolver();

const hasDescription = (adf) =>
  Boolean(adf && Array.isArray(adf.content) && adf.content.length > 0);

function openBlockersOf(issue) {
  const links = issue?.fields?.issuelinks || [];
  const blockers = [];
  for (const link of links) {
    const inward = link.inwardIssue;
    if (!inward) continue;
    const typeName = String(link.type?.name || '');
    const inwardText = String(link.type?.inward || '');
    const isBlockLink = /block/i.test(typeName) || /is blocked by/i.test(inwardText);
    if (!isBlockLink) continue;
    const status = inward.fields?.status;
    if (isDoneStatus(status)) continue;
    blockers.push({ key: inward.key, summary: inward.fields?.summary || '', status: status?.name || '' });
  }
  return blockers;
}

function slimRow(issue) {
  return {
    key: issue.key,
    summary: issue.fields?.summary || '',
    status: issue.fields?.status?.name || '',
    assigneeName: issue.fields?.assignee?.displayName || null,
    dueDate: issue.fields?.duedate || null,
    updated: issue.fields?.updated || null,
    openBlockers: openBlockersOf(issue).length,
  };
}

resolver.define('getIssueReadiness', async ({ payload }) => {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  if (!issueKey) return { ok: false, error: 'No work item key was given.' };
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,status,assignee,duedate,description,subtasks,issuelinks,updated,comment,priority,issuetype`,
    );
  if (res.status === 404) return { ok: false, error: `${issueKey} does not exist or you cannot see it.` };
  if (!res.ok) return { ok: false, error: `Could not read ${issueKey} (HTTP ${res.status}).` };
  const issue = await res.json();
  const fields = issue.fields || {};
  const subtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
  const doneSub = subtasks.filter((s) => isDoneStatus(s?.fields?.status)).length;
  const blockers = openBlockersOf(issue);
  const readiness = computeReadiness({
    subtasksTotal: subtasks.length,
    subtasksDone: doneSub,
    openBlockers: blockers.length,
    hasAssignee: Boolean(fields.assignee),
    assigneeName: fields.assignee?.displayName || null,
    dueDate: fields.duedate || null,
    hasDescription: hasDescription(fields.description),
    updated: fields.updated || null,
  });
  return {
    ok: true,
    issueKey,
    summary: fields.summary || '',
    status: fields.status?.name || '',
    issueType: fields.issuetype?.name || '',
    priority: fields.priority?.name || '',
    commentTotal: fields.comment?.total ?? null,
    blockers,
    ...readiness,
  };
});

resolver.define('getProjectRadar', async ({ payload }) => {
  const projectKey = String(payload?.projectKey || '').trim().toUpperCase();
  if (!projectKey) return { ok: false, error: 'No project key was given.' };
  const jql = `project = ${projectKey} AND statusCategory != Done ORDER BY updated ASC`;
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status,assignee,duedate,issuelinks,updated&maxResults=100`,
    );
  if (!res.ok) return { ok: false, error: `Could not search ${projectKey} (HTTP ${res.status}).` };
  const body = await res.json();
  const rows = (body.issues || []).map(slimRow);
  return { ok: true, projectKey, ...computeRadar(rows), cappedAt: 100, returned: rows.length };
});

resolver.define('getTeamWorkload', async ({ context }) => {
  const accountId = context?.accountId || null;
  if (!accountId) {
    return { ok: false, error: 'no-account', team: null, members: [], notes: ['Teamwork Graph: could not tell who is viewing.'] };
  }
  try {
    const result = await teamWorkloadFromGraph(accountId);
    // One-line diagnostic for `forge logs`: what the graph actually
    // returned for this viewer (team, members, nodes, open). Lets the
    // live page be checked without a browser round-trip.
    console.log(
      JSON.stringify({
        shipcheck: 'getTeamWorkload',
        team: result.team ?? null,
        members: result.members.length,
        graphNodes: result.graphNodes ?? null,
        graphOpen: result.graphOpen ?? null,
        ok: result.ok,
        error: result.error ?? null,
      }),
    );
    return result;
  } catch (e) {
    return {
      ok: false,
      error: String(e?.message || e),
      team: null,
      members: [],
      notes: ['Teamwork Graph could not be read. The radar above still uses live Jira data.'],
    };
  }
});

export const handler = resolver.getDefinitions();
