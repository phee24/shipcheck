import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';

// Fake Teamwork Graph backend. Dispatches on the operation name (3rd arg of
// requestTeamworkGraph) and on the userId variable for assigned work.
// The scenario object is swapped per test.
const scenario = { assignedWork: {} };

const edge = (node) => ({ node });
const conn = (nodes) => ({
  edges: nodes.map(edge),
  pageInfo: { hasNextPage: false, endCursor: null },
});

async function fakeRequestTeamworkGraph(_text, variables, operationName) {
  let data = {};
  if (operationName === 'shipcheck_userTeams') {
    data = { atlassianUserInTeams: conn([{ id: 'ari:cloud:team::team/t1', displayName: 'Team Pulse' }]) };
  } else if (operationName === 'shipcheck_teamMembers') {
    data = {
      atlassianTeamMembers: conn([
        { accountId: 'u1', name: 'Mitch Davis' },
        { accountId: 'u2', name: 'Alana Grant' },
      ]),
    };
  } else if (operationName === 'shipcheck_assignedWork') {
    const userId = String(variables?.userId || '');
    const accountId = userId.split('/').pop();
    data = { atlassianUserAssignedJiraWorkItems: conn(scenario.assignedWork[accountId] || []) };
  }
  return { status: 200, json: async () => ({ data }) };
}

mock.module('@forge/api', {
  exports: { default: { asUser: () => ({ requestTeamworkGraph: fakeRequestTeamworkGraph }) } },
});

const { teamWorkloadFromGraph } = await import('../src/twg.js');

const item = (key, statusName) => ({
  key,
  summary: `item ${key}`,
  webUrl: `https://example.atlassian.net/browse/${key}`,
  status: statusName === null ? null : { name: statusName },
});

test('items without a status count as open (null-status filter bug)', async () => {
  scenario.assignedWork = {
    u1: [item('MOBL-2', null), item('MOBL-5', null), item('MOBL-8', 'Done')],
    u2: [item('MOBL-11', 'To Do')],
  };
  const r = await teamWorkloadFromGraph('viewer');
  assert.equal(r.ok, true);
  assert.equal(r.team, 'Team Pulse');
  assert.equal(r.graphNodes, 4);
  assert.equal(r.graphOpen, 3);
  const mitch = r.members.find((m) => m.name === 'Mitch Davis');
  assert.equal(mitch.open, 2);
  const alana = r.members.find((m) => m.name === 'Alana Grant');
  assert.equal(alana.open, 1);
});

test('done, closed, and resolved items are excluded from open count', async () => {
  scenario.assignedWork = {
    u1: [item('MOBL-2', 'Done'), item('MOBL-5', 'Closed'), item('MOBL-8', 'Resolved')],
    u2: [],
  };
  const r = await teamWorkloadFromGraph('viewer');
  assert.equal(r.ok, true);
  assert.equal(r.graphNodes, 3);
  assert.equal(r.graphOpen, 0);
});

test('graph returning no assigned work at all degrades honestly', async () => {
  scenario.assignedWork = { u1: [], u2: [] };
  const r = await teamWorkloadFromGraph('viewer');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'graph-empty');
  assert.equal(r.team, 'Team Pulse');
  assert.equal(r.members.length, 0);
  assert.match(r.notes[0], /live Jira data/);
});
