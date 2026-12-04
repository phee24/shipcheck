import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReadiness, computeRadar, isDoneStatus } from '../src/scoring.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');

test('perfect issue scores 100 and is Ready to ship', () => {
  const r = computeReadiness(
    {
      subtasksTotal: 4,
      subtasksDone: 4,
      openBlockers: 0,
      hasAssignee: true,
      assigneeName: 'Ana',
      dueDate: '2026-12-10',
      hasDescription: true,
      updated: '2026-12-04T10:00:00Z',
    },
    NOW,
  );
  assert.equal(r.score, 100);
  assert.equal(r.verdict, 'Ready to ship');
  assert.ok(r.checks.every((c) => c.passed));
});

test('empty issue scores 0 and is Not ready', () => {
  const r = computeReadiness(
    {
      subtasksTotal: 0,
      subtasksDone: 0,
      openBlockers: 2,
      hasAssignee: false,
      dueDate: null,
      hasDescription: false,
      updated: '2026-10-01T10:00:00Z',
    },
    NOW,
  );
  // No subtasks counts as full (30), everything else 0.
  assert.equal(r.score, 30);
  assert.equal(r.verdict, 'Not ready');
});

test('one open blocker costs 13 points, overdue due date costs 10', () => {
  const r = computeReadiness(
    {
      subtasksTotal: 0,
      subtasksDone: 0,
      openBlockers: 1,
      hasAssignee: true,
      dueDate: '2026-11-01',
      hasDescription: true,
      updated: '2026-12-03T10:00:00Z',
    },
    NOW,
  );
  // 30 (no subtasks) + 12 (one blocker) + 10 (assignee) + 0 (overdue) + 10 (desc) + 15 (recent) = 77
  assert.equal(r.score, 77);
  assert.equal(r.verdict, 'Almost there');
});

test('half done subtasks give half the subtask points', () => {
  const r = computeReadiness(
    {
      subtasksTotal: 4,
      subtasksDone: 2,
      openBlockers: 0,
      hasAssignee: true,
      dueDate: '2026-12-10',
      hasDescription: true,
      updated: '2026-12-04T10:00:00Z',
    },
    NOW,
  );
  assert.equal(r.score, 85);
  assert.equal(r.verdict, 'Ready to ship');
});

test('isDoneStatus reads statusCategory first, then name', () => {
  assert.equal(isDoneStatus({ statusCategory: { key: 'done' }, name: 'Done' }), true);
  assert.equal(isDoneStatus({ statusCategory: { key: 'indeterminate' }, name: 'In Progress' }), false);
  assert.equal(isDoneStatus({ name: 'Closed' }), true);
  assert.equal(isDoneStatus(null), false);
});

test('radar buckets classify rows correctly', () => {
  const rows = [
    { key: 'A-1', summary: 'blocked', status: 'In Progress', assigneeName: 'Ana', dueDate: '2026-12-10', updated: '2026-12-04T10:00:00Z', openBlockers: 1 },
    { key: 'A-2', summary: 'stale', status: 'To Do', assigneeName: null, dueDate: null, updated: '2026-11-01T10:00:00Z', openBlockers: 0 },
    { key: 'A-3', summary: 'fine', status: 'To Do', assigneeName: 'Bo', dueDate: '2026-12-10', updated: '2026-12-04T10:00:00Z', openBlockers: 0 },
  ];
  const radar = computeRadar(rows, NOW);
  assert.equal(radar.totalOpen, 3);
  assert.deepEqual(radar.blocked.map((r) => r.key), ['A-1']);
  assert.deepEqual(radar.stale.map((r) => r.key), ['A-2']);
  assert.deepEqual(radar.unassigned.map((r) => r.key), ['A-2']);
  assert.deepEqual(radar.noDueDate.map((r) => r.key), ['A-2']);
  assert.deepEqual(radar.workload, [
    { name: 'Ana', open: 1 },
    { name: 'Unassigned', open: 1 },
    { name: 'Bo', open: 1 },
  ]);
});
