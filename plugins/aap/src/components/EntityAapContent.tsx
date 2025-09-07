// plugins/aap/src/components/EntityAapContent.tsx
import React from 'react';
import { useApi, discoveryApiRef } from '@backstage/core-plugin-api';
import {
  Content,
  InfoCard,
  Progress,
  Table,
} from '@backstage/core-components';
import { Grid, Box, IconButton, Tooltip, Alert, Typography } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useEntity } from '@backstage/plugin-catalog-react';

type Summary = {
  project?: any;
  templates?: any[];
  jobs?: any[];
  inventories?: any[];
};

async function fetchJsonOk(input: RequestInfo, init?: RequestInit) {
  const r = await fetch(input, init);
  const text = await r.text();
  let data: any = undefined;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { text };
  }
  if (!r.ok) {
    const msg = (data && (data.error || data.detail || data.message)) || `HTTP ${r.status}`;
    const err: any = new Error(msg);
    err.status = r.status;
    err.body = data;
    throw err;
  }
  return data;
}

// tenta /entity/summary e faz fallback para /project-summary
async function loadSummary(baseUrl: string, projectName: string): Promise<Summary> {
  const q = encodeURIComponent(projectName);
  try {
    return await fetchJsonOk(`${baseUrl}/entity/summary?project=${q}`);
  } catch (e: any) {
    if (e?.status === 404) {
      return await fetchJsonOk(`${baseUrl}/project-summary?project=${q}`);
    }
    throw e;
  }
}

function fmtDate(d?: string | null) {
  if (!d) return '';
  try {
    const dt = new Date(d);
    // formato curto, local
    return `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return String(d);
  }
}

export const EntityAapContent = () => {
  const discoveryApi = useApi(discoveryApiRef);
  const { entity } = useEntity();
  const projectName = String(entity?.metadata?.name ?? '').trim();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<Summary>({});

  const base = React.useRef<string>('');

  const doLoad = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      base.current = await discoveryApi.getBaseUrl('aap'); // /api/aap
      const data = await loadSummary(base.current, projectName);
      // normaliza arrays
      setSummary({
        project: data?.project ?? {},
        templates: Array.isArray(data?.templates) ? data.templates : [],
        jobs: Array.isArray(data?.jobs) ? data.jobs : [],
        inventories: Array.isArray(data?.inventories) ? data.inventories : [],
      });
    } catch (e: any) {
      setError(e?.message ?? 'Falha ao buscar resumo do projeto');
    } finally {
      setLoading(false);
    }
  }, [discoveryApi, projectName]);

  React.useEffect(() => {
    if (projectName) doLoad();
  }, [projectName, doLoad]);

  const invById = React.useMemo(() => {
    const map = new Map<number | string, any>();
    (summary.inventories ?? []).forEach(inv => {
      if (inv && (inv.id !== undefined)) map.set(inv.id, inv);
    });
    return map;
  }, [summary.inventories]);

  const templatesRows = React.useMemo(() => {
    return (summary.templates ?? []).map(t => ({
      id: t.id,
      name: t.name,
      playbook: t.playbook || t.job_type || '',
      inventoryName: invById.get(t.inventory)?.name ?? t.inventory ?? '',
      last_job_status: t.summary_fields?.recent_jobs?.[0]?.status ?? t.last_job_status ?? '',
      last_job_finished: fmtDate(t.summary_fields?.recent_jobs?.[0]?.finished ?? t.last_job_finished),
      raw: t,
    }));
  }, [summary.templates, invById]);

  const jobsRows = React.useMemo(() => {
    return (summary.jobs ?? []).map(j => ({
      id: j.id,
      name: j.name,
      status: j.status,
      started: fmtDate(j.started),
      finished: fmtDate(j.finished),
      launched_by: j.summary_fields?.created_by?.username ?? j.created_by ?? '',
      raw: j,
    }));
  }, [summary.jobs]);

  const inventoriesRows = React.useMemo(() => {
    return (summary.inventories ?? []).map(i => ({
      id: i.id,
      name: i.name,
      organization: i.summary_fields?.organization?.name ?? i.organization ?? '',
      hosts: i.total_hosts ?? i.hosts?.length ?? '',
      description: i.description ?? '',
      raw: i,
    }));
  }, [summary.inventories]);

  const onRefresh = () => doLoad();

  return (
    <Content>
      <Box display="flex" alignItems="center" justifyContent="space-between" mb={2}>
        <Box>
          <Typography variant="h5">AAP • Projeto: <strong>{projectName || '-'}</strong></Typography>
          {summary?.project?.scm_url && (
            <Typography variant="body2" color="textSecondary">
              SCM: {summary.project.scm_url} {summary.project.scm_branch ? `• branch ${summary.project.scm_branch}` : ''}
            </Typography>
          )}
        </Box>
        <Tooltip title="Atualizar">
          <IconButton onClick={onRefresh} aria-label="refresh">
            <RefreshIcon />
          </IconButton>
        </Tooltip>
      </Box>

      {loading ? (
        <Progress />
      ) : error ? (
        <Alert severity="error">{error}</Alert>
      ) : (
        <Grid container spacing={3}>
          <Grid item xs={12}>
            <InfoCard title="Projeto">
              <Grid container spacing={1}>
                <Grid item xs={12} md={4}>
                  <Typography variant="subtitle2">Nome</Typography>
                  <Typography>{summary.project?.name ?? '-'}</Typography>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Typography variant="subtitle2">Descrição</Typography>
                  <Typography>{summary.project?.description ?? '-'}</Typography>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Typography variant="subtitle2">Última atualização</Typography>
                  <Typography>{fmtDate(summary.project?.modified ?? summary.project?.last_job_finished)}</Typography>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Typography variant="subtitle2">SCM</Typography>
                  <Typography>{summary.project?.scm_type ?? '-'}</Typography>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Typography variant="subtitle2">URL</Typography>
                  <Typography sx={{ wordBreak: 'break-all' }}>
                    {summary.project?.scm_url ?? '-'}
                  </Typography>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Typography variant="subtitle2">Branch</Typography>
                  <Typography>{summary.project?.scm_branch ?? '-'}</Typography>
                </Grid>
              </Grid>
            </InfoCard>
          </Grid>

          <Grid item xs={12}>
            <Table
              title={`Job Templates (${templatesRows.length})`}
              options={{ paging: true, pageSize: 5 }}
              columns={[
                { title: 'ID', field: 'id' },
                { title: 'Nome', field: 'name' },
                { title: 'Playbook / Tipo', field: 'playbook' },
                { title: 'Inventário', field: 'inventoryName' },
                { title: 'Último status', field: 'last_job_status' },
                { title: 'Finalizado', field: 'last_job_finished' },
              ]}
              data={templatesRows}
            />
          </Grid>

          <Grid item xs={12}>
            <Table
              title={`Jobs (${jobsRows.length})`}
              options={{ paging: true, pageSize: 5 }}
              columns={[
                { title: 'ID', field: 'id' },
                { title: 'Nome', field: 'name' },
                { title: 'Status', field: 'status' },
                { title: 'Início', field: 'started' },
                { title: 'Fim', field: 'finished' },
                { title: 'Lançado por', field: 'launched_by' },
              ]}
              data={jobsRows}
            />
          </Grid>

          <Grid item xs={12}>
            <Table
              title={`Inventories (${inventoriesRows.length})`}
              options={{ paging: true, pageSize: 5 }}
              columns={[
                { title: 'ID', field: 'id' },
                { title: 'Nome', field: 'name' },
                { title: 'Organização', field: 'organization' },
                { title: 'Hosts', field: 'hosts' },
                { title: 'Descrição', field: 'description' },
              ]}
              data={inventoriesRows}
            />
          </Grid>
        </Grid>
      )}
    </Content>
  );
};
