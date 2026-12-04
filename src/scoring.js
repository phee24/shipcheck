// Pure readiness scoring for ShipCheck. No Forge imports here, so this file
// is unit testable with plain node. All inputs are plain values derived from
// the Jira issue payload in src/index.js.
//
// Weights (total 100):
//   subtasks done      30  (100 when the issue has no subtasks)
//   open blockers      25  (25 with none, 12 with one, 0 with two or more)
//   assignee set       10
//   due date set       10  (0 when missing or already overdue)
//   description set    10
//   recent activity    15  (updated in the last 7 days; 8 within 30 days)

export const WEIGHTS = {
  subtasks: 30,
  blockers: 25,
  assignee: 10,
  dueDate: 10,
  description: 10,
  activity: 15,
};

export function isDoneStatus(status) {
  if (!status) return false;
  if (status.statusCategory && typeof status.statusCategory.key === 'string') {
    return status.statusCategory.key.toLowerCase() === 'done';
  }
  return /^(done|closed|resolved)$/i.test(String(status.name || ''));
}

export function daysAgo(isoDate, nowMs) {
  if (!isoDate) return null;
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return null;
  return Math.floor((nowMs - ms) / 86400000);
}

export function computeReadiness(input, nowMs = Date.now()) {
  const checks = [];

  const totalSub = input.subtasksTotal || 0;
  const doneSub = input.subtasksDone || 0;
  const subScore =
    totalSub === 0
      ? WEIGHTS.subtasks
      : Math.round((WEIGHTS.subtasks * doneSub) / totalSub);
  checks.push({
    key: 'subtasks',
    label: totalSub === 0 ? 'No subtasks to finish' : `${doneSub} of ${totalSub} subtasks done`,
    passed: totalSub === 0 || doneSub === totalSub,
    points: subScore,
    max: WEIGHTS.subtasks,
  });

  const openBlockers = input.openBlockers || 0;
  const blockerScore =
    openBlockers === 0 ? WEIGHTS.blockers : openBlockers === 1 ? 12 : 0;
  checks.push({
    key: 'blockers',
    label:
      openBlockers === 0
        ? 'No open blockers'
        : `${openBlockers} open blocker${openBlockers === 1 ? '' : 's'}`,
    passed: openBlockers === 0,
    points: blockerScore,
    max: WEIGHTS.blockers,
  });

  checks.push({
    key: 'assignee',
    label: input.hasAssignee ? `Assigned to ${input.assigneeName || 'someone'}` : 'No assignee',
    passed: Boolean(input.hasAssignee),
    points: input.hasAssignee ? WEIGHTS.assignee : 0,
    max: WEIGHTS.assignee,
  });

  const dueDays = input.dueDate ? daysAgo(input.dueDate, nowMs) : null;
  const dueOk = dueDays !== null && dueDays <= 0;
  checks.push({
    key: 'dueDate',
    label:
      dueDays === null
        ? 'No due date'
        : dueOk
          ? `Due ${input.dueDate}`
          : `Due date passed (${input.dueDate})`,
    passed: dueOk,
    points: dueOk ? WEIGHTS.dueDate : 0,
    max: WEIGHTS.dueDate,
  });

  checks.push({
    key: 'description',
    label: input.hasDescription ? 'Description present' : 'Description is empty',
    passed: Boolean(input.hasDescription),
    points: input.hasDescription ? WEIGHTS.description : 0,
    max: WEIGHTS.description,
  });

  const updatedDays = daysAgo(input.updated, nowMs);
  const activityScore =
    updatedDays === null ? 0 : updatedDays <= 7 ? WEIGHTS.activity : updatedDays <= 30 ? 8 : 0;
  checks.push({
    key: 'activity',
    label:
      updatedDays === null
        ? 'No activity date'
        : updatedDays === 0
          ? 'Updated today'
          : `Last updated ${updatedDays} day${updatedDays === 1 ? '' : 's'} ago`,
    passed: updatedDays !== null && updatedDays <= 7,
    points: activityScore,
    max: WEIGHTS.activity,
  });

  const score = checks.reduce((sum, c) => sum + c.points, 0);
  const verdict =
    score >= 80 ? 'Ready to ship' : score >= 50 ? 'Almost there' : 'Not ready';
  return { score, verdict, checks };
}

// Buckets for the project radar page. Input is an array of slim issue rows
// (key, summary, status, assigneeName, dueDate, updated, openBlockers).
export function computeRadar(rows, nowMs = Date.now()) {
  const blocked = [];
  const stale = [];
  const unassigned = [];
  const noDueDate = [];
  for (const row of rows) {
    if (row.openBlockers > 0) blocked.push(row);
    const upd = daysAgo(row.updated, nowMs);
    if (upd !== null && upd > 7) stale.push(row);
    if (!row.assigneeName) unassigned.push(row);
    if (!row.dueDate) noDueDate.push(row);
  }
  const byAssignee = new Map();
  for (const row of rows) {
    const name = row.assigneeName || 'Unassigned';
    byAssignee.set(name, (byAssignee.get(name) || 0) + 1);
  }
  const workload = [...byAssignee.entries()]
    .map(([name, open]) => ({ name, open }))
    .sort((a, b) => b.open - a.open);
  return {
    totalOpen: rows.length,
    blocked,
    stale,
    unassigned,
    noDueDate,
    workload,
  };
}
