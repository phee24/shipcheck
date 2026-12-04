import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  List,
  ListItem,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { useProductContext } from '@forge/react';

const verdictAppearance = (verdict) =>
  verdict === 'Ready to ship' ? 'success' : verdict === 'Almost there' ? 'inprogress' : 'removed';

function App() {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key || null;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!issueKey) return;
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('getIssueReadiness', { issueKey });
      if (result.ok) setData(result);
      else setError(result.error || 'Could not read this work item.');
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [issueKey]);

  if (!issueKey) {
    return (
      <Stack space="space.200">
        <Text>ShipCheck needs an open work item to score it.</Text>
      </Stack>
    );
  }
  if (loading) {
    return (
      <Stack space="space.200">
        <Spinner size="medium" label="Scoring this work item" />
        <Text>Scoring {issueKey}...</Text>
      </Stack>
    );
  }
  if (error || !data) {
    return (
      <Stack space="space.200">
        <SectionMessage title="ShipCheck could not score this item" appearance="warning">
          <Text>{error || 'Unknown error.'}</Text>
        </SectionMessage>
        <Button onClick={load}>Try again</Button>
      </Stack>
    );
  }

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Heading size="medium">
          {data.score}/100
        </Heading>
        <Lozenge appearance={verdictAppearance(data.verdict)}>{data.verdict}</Lozenge>
      </Inline>
      <ProgressBar value={data.score / 100} />
      <Text>
        {data.issueType} {data.status}
        {data.priority ? `, priority ${data.priority}` : ''}
        {data.commentTotal !== null ? `, ${data.commentTotal} comments` : ''}
      </Text>
      <List>
        {data.checks.map((c) => (
          <ListItem key={c.key}>
            <Text>
              {c.passed ? 'Pass' : 'Check'}: {c.label} ({c.points}/{c.max})
            </Text>
          </ListItem>
        ))}
      </List>
      {data.blockers.length > 0 && (
        <SectionMessage title="Blocked by" appearance="warning">
          <List>
            {data.blockers.map((b) => (
              <ListItem key={b.key}>
                <Text>
                  {b.key}: {b.summary} ({b.status})
                </Text>
              </ListItem>
            ))}
          </List>
        </SectionMessage>
      )}
      <Box>
        <Button onClick={load}>Refresh score</Button>
      </Box>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
