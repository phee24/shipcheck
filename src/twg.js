// Teamwork Graph (TWG) client for ShipCheck Forge backend functions.
//
// Lessons applied from the public Codegeist 2026 tutorial by Mihai Leanzer
// (dev.to, Nov 2026) and the Atlassian "Call the Teamwork Graph API" docs:
// - TWG is in Preview (since 15 Oct 2026). Apps read it through curated
//   GraphQL queries only; raw Cypher sent at request time is refused.
// - Every operation needs a name shaped [company]_[operation] (company >= 3
//   chars, operation >= 4). Without it the API answers HTTP 200 with a
//   DataFetchingException, so a res.ok check alone is not enough.
// - Curated connections return at most 25 rows per page. Page with `after`.
// - A rate-limited call can come back with zero rows. Treat "empty plus
//   errors" as "could not read", never as "nothing there". Retry transient
//   errors with backoff.
// - @forge/api exposes requestTeamworkGraph on asUser() only. asUser()
//   answers with what the viewing user can see.
// - One scope per object type is needed (read:graph:<object>:<product>).
//   Graph scopes must be granted by an organization admin at install time.
//   When they are not granted, calls fail and the caller must degrade
//   gracefully to Jira-only data instead of breaking the app.

import api from '@forge/api';

const OP_PREFIX = 'shipcheck_';
export const PAGE_SIZE = 25;

const TRANSIENT = /RATE_LIMIT|THROTTL|429|502|503|504/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;

// One GraphQL call as the user, with up to 3 retries on transient errors.
// Answers { ok, data, error, ms } and never throws.
export async function twg(opName, query, variables) {
  const operationName = `${OP_PREFIX}${opName}`;
  const text = query.replace('query OP', `query ${operationName}`);
  const t0 = Date.now();
  for (let attempt = 0; ; attempt++) {
    let status = 0;
    let json = null;
    try {
      const res = await api.asUser().requestTeamworkGraph(text, variables, operationName);
      status = res.status;
      json = await res.json().catch(() => null);
    } catch (e) {
      json = { errors: [{ message: String(e?.message || e) }] };
    }
    const errors = Array.isArray(json?.errors) ? json.errors : [];
    const firstError = errors[0]
      ? `${errors[0].extensions?.classification || errors[0].extensions?.errorType || 'error'}: ${String(errors[0].message).slice(0, 160)}`
      : status >= 400
        ? `http-${status}`
        : null;
    if (!firstError && json?.data) return { ok: true, data: json.data, ms: Date.now() - t0 };
    if (attempt < 3 && TRANSIENT.test(`${firstError} ${status}`)) {
      await sleep(Math.min(1200, 200 * 2 ** attempt) + Math.floor(Math.random() * 250));
      continue;
    }
    return { ok: false, error: firstError || 'no-data', data: json?.data || null, ms: Date.now() - t0 };
  }
}

// Reads a curated connection page by page. `field` is the root field name.
// Answers { ok, nodes, complete, error }. complete=false means we stopped
// early (maxPages) or a page failed.
export async function twgAll(opName, query, variables, field, maxPages = 4) {
  const nodes = [];
  let after = null;
  for (let page = 0; page < maxPages; page++) {
    const r = await twg(opName, query, { ...variables, first: PAGE_SIZE, after });
    if (!r.ok) return { ok: nodes.length > 0, nodes, complete: false, error: r.error };
    const conn = r.data?.[field];
    if (!conn || !Array.isArray(conn.edges)) {
      return { ok: false, nodes, complete: false, error: 'no-connection' };
    }
    for (const e of conn.edges) if (e?.node) nodes.push(e.node);
    if (!conn.pageInfo?.hasNextPage || !conn.pageInfo?.endCursor) {
      return { ok: true, nodes, complete: true };
    }
    after = conn.pageInfo.endCursor;
  }
  return { ok: true, nodes, complete: false, error: 'stopped-after-max-pages' };
}

export const Q = {
  userTeams: `query OP($userId: ID!, $first: Int, $after: String) {
    atlassianUserInTeams(userId: $userId, first: $first, after: $after) {
      edges { node { ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
  teamMembers: `query OP($teamAri: ID!, $first: Int, $after: String) {
    atlassianTeamMembers(teamAri: $teamAri, first: $first, after: $after) {
      edges { node { ... on AtlassianUser { accountId name } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
  assignedWork: `query OP($userId: ID!, $first: Int, $after: String) {
    atlassianUserAssignedJiraWorkItems(userId: $userId, first: $first, after: $after) {
      edges { node { ... on JiraWorkItem { key summary webUrl status { name } } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
};

// Team workload from the graph: the viewer's first team, its members (capped),
// and each member's assigned work items. Never throws; on any failure it
// answers { ok: false, error, ... } so the UI can fall back to Jira data.
export async function teamWorkloadFromGraph(accountId, maxMembers = 12) {
  const notes = [];
  const teamsRes = await twgAll('userTeams', Q.userTeams, { userId: userAri(accountId) }, 'atlassianUserInTeams', 1);
  if (!teamsRes.ok || teamsRes.nodes.length === 0) {
    return {
      ok: false,
      error: teamsRes.error || 'no-team-found',
      team: null,
      members: [],
      notes: ['Teamwork Graph: no team found for this user, or the graph could not be read.'],
    };
  }
  const team = teamsRes.nodes[0];
  if (!teamsRes.complete) notes.push('Team list may be incomplete.');
  const membersRes = await twgAll('teamMembers', Q.teamMembers, { teamAri: team.id }, 'atlassianTeamMembers', 1);
  if (!membersRes.ok) {
    return { ok: false, error: membersRes.error, team: team.displayName, members: [], notes: [`Team members could not be read: ${membersRes.error}`] };
  }
  const members = membersRes.nodes.slice(0, maxMembers);
  const rows = [];
  let totalNodes = 0;
  for (const m of members) {
    const work = await twgAll('assignedWork', Q.assignedWork, { userId: userAri(m.accountId) }, 'atlassianUserAssignedJiraWorkItems', 1);
    if (!work.ok) {
      notes.push(`Assigned work for ${m.name} could not be read: ${work.error}`);
      rows.push({ name: m.name, accountId: m.accountId, open: null, items: [] });
      continue;
    }
    totalNodes += work.nodes.length;
    // An assigned item counts as open unless its status is explicitly done,
    // closed, or resolved. The graph may return items without a status;
    // those are work too. The old filter dropped null-status items
    // silently, which produced "0 open items" for people who demonstrably
    // have open work.
    const open = work.nodes.filter((w) => !w.status?.name || !/^(done|closed|resolved)$/i.test(w.status.name));
    if (!work.complete) notes.push(`Showing the first ${work.nodes.length} items for ${m.name}; there may be more.`);
    rows.push({
      name: m.name,
      accountId: m.accountId,
      open: open.length,
      items: open.slice(0, 5).map((w) => ({ key: w.key, summary: w.summary, status: w.status?.name || null, webUrl: w.webUrl })),
    });
  }
  // The graph answered fine but returned no assigned work at all for this
  // team. On a site where the team demonstrably has Jira work, that means
  // the graph has no data here (freshly seeded site, index not populated),
  // not that the team has nothing to do. Degrade honestly instead of
  // rendering false "0 open items" rows: the UI shows the "Teamwork Graph
  // unavailable" message and the live Jira counts.
  if (totalNodes === 0) {
    return {
      ok: false,
      error: 'graph-empty',
      team: team.displayName,
      members: [],
      graphNodes: 0,
      graphOpen: 0,
      notes: ['Teamwork Graph returned no assigned work items for this team on this site, so workload below is counted from live Jira data instead.'],
    };
  }
  rows.sort((a, b) => (b.open ?? -1) - (a.open ?? -1));
  return {
    ok: true,
    team: team.displayName,
    members: rows,
    graphNodes: totalNodes,
    graphOpen: rows.reduce((sum, r) => sum + (r.open ?? 0), 0),
    notes,
  };
}
