import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  List,
  ListItem,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { useProductContext } from '@forge/react';

function Bucket({ title, rows, empty }) {
  return (
    <Stack space="space.100">
      <Heading size="small">
        {title} ({rows.length})
      </Heading>
      {rows.length === 0 ? (
        <Text>{empty}</Text>
      ) : (
        <List>
          {rows.slice(0, 10).map((r) => (
            <ListItem key={r.key}>
              <Text>
                {r.key}: {r.summary}
                {r.assigneeName ? `, ${r.assigneeName}` : ', unassigned'}
                {r.status ? `, ${r.status}` : ''}
              </Text>
            </ListItem>
          ))}
        </List>
      )}
      {rows.length > 10 && <Text>Showing 10 of {rows.length}.</Text>}
    </Stack>
  );
}

function App() {
  const context = useProductContext();
  const projectKey = context?.extension?.project?.key || null;
  const [radar, setRadar] = useState(null);
  const [team, setTeam] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!projectKey) return;
    setLoading(true);
    setError(null);
    try {
      const [radarResult, teamResult] = await Promise.all([
        invoke('getProjectRadar', { projectKey }),
        invoke('getTeamWorkload', {}),
      ]);
      if (radarResult.ok) setRadar(radarResult);
      else setError(radarResult.error || 'Could not read this project.');
      setTeam(teamResult);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [projectKey]);

  if (!projectKey) {
    return (
      <Stack space="space.200">
        <Text>Ship Radar needs a project to scan.</Text>
      </Stack>
    );
  }
  if (loading) {
    return (
      <Stack space="space.200">
        <Spinner size="medium" label="Scanning project" />
        <Text>Scanning {projectKey}...</Text>
      </Stack>
    );
  }
  if (error || !radar) {
    return (
      <Stack space="space.200">
        <SectionMessage title="Ship Radar could not scan this project" appearance="warning">
          <Text>{error || 'Unknown error.'}</Text>
        </SectionMessage>
        <Button onClick={load}>Try again</Button>
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <Heading size="large">Ship Radar: {projectKey}</Heading>
      <Text>
        {radar.totalOpen} open work items scanned
        {radar.returned >= radar.cappedAt ? ` (first ${radar.cappedAt})` : ''}. Stale means
        not updated for more than 7 days.
      </Text>
      <Bucket title="Blocked" rows={radar.blocked} empty="Nothing blocked." />
      <Bucket title="Stale" rows={radar.stale} empty="Nothing stale." />
      <Bucket title="Unassigned" rows={radar.unassigned} empty="Everything has an owner." />
      <Bucket title="No due date" rows={radar.noDueDate} empty="Everything has a due date." />
      <Stack space="space.100">
        <Heading size="small">
          Team workload{team?.team ? `: ${team.team}` : ''}
        </Heading>
        {team && team.ok ? (
          <List>
            {team.members.map((m) => (
              <ListItem key={m.accountId}>
                <Text>
                  {m.name}: {m.open === null ? 'could not read' : `${m.open} open item${m.open === 1 ? '' : 's'}`}
                </Text>
              </ListItem>
            ))}
          </List>
        ) : (
          <SectionMessage title="Teamwork Graph unavailable" appearance="information">
            <Text>
              {(team?.notes && team.notes[0]) ||
                'Team workload from the Teamwork Graph could not be read on this site.'}{' '}
              Workload below is counted from live Jira data instead.
            </Text>
          </SectionMessage>
        )}
        <List>
          {radar.workload.map((w) => (
            <ListItem key={w.name}>
              <Text>
                {w.name}: {w.open} open item{w.open === 1 ? '' : 's'} (Jira count)
              </Text>
            </ListItem>
          ))}
        </List>
        {team?.notes?.map((n, i) => (
          <Text key={i}>{n}</Text>
        ))}
      </Stack>
      <Box>
        <Button onClick={load}>Refresh radar</Button>
      </Box>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
