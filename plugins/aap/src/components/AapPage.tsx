// plugins/aap/src/components/AapPage.tsx
import React from 'react';
import { Content, Header, Page, Progress, Table } from '@backstage/core-components';
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api';

async function fetchJson(baseUrl: string, path: string) {
  const r = await fetch(`${baseUrl}${path}`);
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`HTTP ${r.status} - ${text}`);
  }
  return r.json();
}

export const AapPage = () => {
  const discoveryApi = useApi(discoveryApiRef);
  const [loading, setLoading] = React.useState(true);
  const [jobs, setJobs] = React.useState<any[]>([]);
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        setError(null);
        setLoading(true);
        const base = await discoveryApi.getBaseUrl('aap'); // -> /api/aap
        const [jobsJson, tmplsJson] = await Promise.all([
          fetchJson(base, '/jobs'),
          fetchJson(base, '/job-templates'),
        ]);
        setJobs(jobsJson?.results ?? []);
        setTemplates(tmplsJson?.results ?? []);
      } catch (e: any) {
        setError(e?.message ?? 'Erro ao carregar dados');
      } finally {
        setLoading(false);
      }
    })();
  }, [discoveryApi]);

  return (
    <Page themeId="tool">
      <Header title="Ansible Automation Platform" subtitle="Controller API" />
      <Content>
        {loading ? (
          <Progress />
        ) : error ? (
          <div style={{ color: 'red' }}>{error}</div>
        ) : (
          <>
            <Table
              title="Últimos Jobs"
              options={{ paging: true, pageSize: 5 }}
              columns={[
                { title: 'ID', field: 'id' },
                { title: 'Nome', field: 'name' },
                { title: 'Status', field: 'status' },
                { title: 'Iniciado', field: 'started' },
                { title: 'Finalizado', field: 'finished' },
              ]}
              data={jobs}
            />
            <Table
              title="Job Templates"
              options={{ paging: true, pageSize: 5 }}
              columns={[
                { title: 'ID', field: 'id' },
                { title: 'Nome', field: 'name' },
                { title: 'Tipo', field: 'type' },
                { title: 'Inventário', field: 'inventory' },
              ]}
              data={templates}
            />
          </>
        )}
      </Content>
    </Page>
  );
};
