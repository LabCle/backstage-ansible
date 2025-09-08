// plugins/aap/src/components/EntityAapContent.tsx
import React from 'react';
import { useEntity } from '@backstage/plugin-catalog-react';
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api';
import {
  Content,
  InfoCard,
  Progress,
  Table,
} from '@backstage/core-components';

import {
  Box,
  Tabs,
  Tab,
  Grid,
  IconButton,
  Tooltip,
  Drawer,
  Typography,
  Divider,
  Chip,
  Stack,
  Snackbar,
} from '@mui/material';
import Alert from '@mui/material/Alert';

import RefreshIcon from '@mui/icons-material/Refresh';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';

// ----------------------- Utils -----------------------

function fmtDate(input?: string | null): string {
  if (!input) return '-';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

function durationSec(started?: string | null, finished?: string | null): string {
  if (!started || !finished) return '-';
  const t1 = new Date(started).getTime();
  const t2 = new Date(finished).getTime();
  if (Number.isNaN(t1) || Number.isNaN(t2) || t2 < t1) return '-';
  const s = Math.round((t2 - t1) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return `${m}m${r ? ` ${r}s` : ''}`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}h${rm ? ` ${rm}m` : ''}`;
}

function statusChip(status?: string) {
  const s = (status || '').toLowerCase();
  const color:
    | 'default'
    | 'primary'
    | 'success'
    | 'error'
    | 'warning'
    | 'info' = s === 'successful'
    ? 'success'
    : s === 'failed' || s === 'error' || s === 'canceled'
    ? 'error'
    : s === 'running' || s === 'pending' || s === 'waiting'
    ? 'info'
    : 'default';
  return <Chip size="small" label={status ?? '-'} color={color} />;
}

async function fetchJson(url: string, init?: RequestInit) {
  const r = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const ct = r.headers.get('content-type') || '';
  const body = ct.includes('json') ? await r.json().catch(() => ({})) : await r.text();
  if (!r.ok) {
    const msg = typeof body === 'string' ? body : JSON.stringify(body);
    throw new Error(`HTTP ${r.status} - ${msg}`);
  }
  return body;
}

// ----------------------- Types (parciais) -----------------------

type AapList<T> = { count?: number; results?: T[] };
type AapProject = { id: number; name: string };
type AapInventory = { id: number; name: string; organization?: number | { id: number; name: string } };
type AapJobTemplate = {
  id: number;
  name: string;
  playbook?: string;
  inventory?: number | null;
  project?: number | null;
  summary_fields?: {
    inventory?: { id: number; name: string } | null;
    project?: { id: number; name: string } | null;
  };
};
type AapJob = {
  id: number;
  name: string;
  status?: string;
  started?: string | null;
  finished?: string | null;
  elapsed?: number;
  inventory?: number | null;
  job_template?: number | null;
  playbook?: string | null;
  summary_fields?: {
    inventory?: { id: number; name: string } | null;
    job_template?: { id: number; name: string } | null;
  };
};

// ----------------------- Drawer Details -----------------------

function KV({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <Box display="flex" justifyContent="space-between" py={0.5}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ ml: 2, textAlign: 'right' }}>
        {value ?? '-'}
      </Typography>
    </Box>
  );
}

function JobDetails({
  job,
  invName,
  jtName,
}: {
  job: AapJob;
  invName?: string;
  jtName?: string;
}) {
  return (
    <Box sx={{ width: 420, p: 2 }}>
      <Typography variant="h6" gutterBottom>
        Job #{job.id}
      </Typography>
      <Divider sx={{ mb: 2 }} />
      <Stack spacing={1}>
        <KV label="Nome" value={job.name} />
        <KV label="Status" value={statusChip(job.status)} />
        <KV label="Iniciado" value={fmtDate(job.started)} />
        <KV label="Finalizado" value={fmtDate(job.finished)} />
        <KV label="Duração" value={durationSec(job.started, job.finished)} />
        <KV label="Playbook" value={job.playbook || '-'} />
        <KV label="Template" value={jtName || job.summary_fields?.job_template?.name || job.job_template || '-'} />
        <KV label="Inventário" value={invName || job.summary_fields?.inventory?.name || job.inventory || '-'} />
      </Stack>
    </Box>
  );
}

function JTDetails({
  jt,
  invName,
  projName,
}: {
  jt: AapJobTemplate;
  invName?: string;
  projName?: string;
}) {
  return (
    <Box sx={{ width: 420, p: 2 }}>
      <Typography variant="h6" gutterBottom>
        Job Template #{jt.id}
      </Typography>
      <Divider sx={{ mb: 2 }} />
      <Stack spacing={1}>
        <KV label="Nome" value={jt.name} />
        <KV label="Playbook" value={jt.playbook || '-'} />
        <KV
          label="Projeto"
          value={projName || jt.summary_fields?.project?.name || jt.project || '-'}
        />
        <KV
          label="Inventário"
          value={invName || jt.summary_fields?.inventory?.name || jt.inventory || '-'}
        />
      </Stack>
    </Box>
  );
}

// ----------------------- Main Component -----------------------

export function EntityAapContent() {
  const { entity } = useEntity();
  const discovery = useApi(discoveryApiRef);

  const [tab, setTab] = React.useState(0);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [project, setProject] = React.useState<AapProject | null>(null);
  const [jobs, setJobs] = React.useState<AapJob[]>([]);
  const [jts, setJts] = React.useState<AapJobTemplate[]>([]);
  const [inventories, setInventories] = React.useState<AapInventory[]>([]);

  const invById = React.useMemo(() => {
    const m = new Map<number, string>();
    inventories.forEach(i => m.set(i.id, i.name));
    return m;
  }, [inventories]);

  const jtById = React.useMemo(() => {
    const m = new Map<number, string>();
    jts.forEach(t => m.set(t.id, t.name));
    return m;
  }, [jts]);

  const [drawer, setDrawer] = React.useState<{
    type: 'job' | 'jt' | null;
    data?: any;
  }>({ type: null });

  const [snack, setSnack] = React.useState<{ open: boolean; msg: string; type: 'success' | 'error' }>({
    open: false,
    msg: '',
    type: 'success',
  });
  const closeSnack = () => setSnack(s => ({ ...s, open: false }));

  const load = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const base = await discovery.getBaseUrl('aap');
      const name = entity.metadata?.name || '';

      // 1) Descobrir projeto pelo nome da entidade (sem _ts)
      const sp = new URLSearchParams({
        name__exact: name,
        page_size: '2',
      });
      let projResp: AapList<AapProject> = await fetchJson(`${base}/resource/projects?${sp.toString()}`);
      if (!projResp?.results?.length) {
        // fallback para name=
        const sp2 = new URLSearchParams({
          name,
          page_size: '2',
        });
        projResp = await fetchJson(`${base}/resource/projects?${sp2.toString()}`);
      }
      const proj = projResp?.results?.[0] || null;
      setProject(proj);

      // 2) Em paralelo: job templates (do projeto), jobs (do projeto), inventories
      const [jtResp, jobsResp, invResp] = await Promise.all([
        proj
          ? fetchJson(
              `${base}/resource/job_templates?${new URLSearchParams({
                project: String(proj.id),
                page_size: '50',
              }).toString()}`,
            )
          : Promise.resolve({ results: [] }),
        proj
          ? fetchJson(
              `${base}/resource/jobs?${new URLSearchParams({
                project: String(proj.id),
                page_size: '50',
                order_by: '-finished',
              }).toString()}`,
            )
          : Promise.resolve({ results: [] }),
        fetchJson(
          `${base}/resource/inventories?${new URLSearchParams({
            page_size: '200',
          }).toString()}`,
        ),
      ]);

      setJts(Array.isArray(jtResp?.results) ? jtResp.results : []);
      setJobs(Array.isArray(jobsResp?.results) ? jobsResp.results : []);
      setInventories(Array.isArray(invResp?.results) ? invResp.results : []);
    } catch (e: any) {
      setError(e?.message ?? 'Falha ao carregar dados do AAP');
    } finally {
      setLoading(false);
    }
  }, [discovery, entity.metadata?.name]);

  React.useEffect(() => {
    load();
  }, [load]);

  // ----------------------- Overview cards -----------------------

  const jobsSuccessful = React.useMemo(
    () => jobs.filter(j => (j.status || '').toLowerCase() === 'successful').length,
    [jobs],
  );
  const jobsFailed = React.useMemo(
    () => jobs.filter(j => ['failed', 'error', 'canceled'].includes((j.status || '').toLowerCase())).length,
    [jobs],
  );
  const lastRun = React.useMemo(() => (jobs.length ? (jobs[0].finished || jobs[0].started) : null), [jobs]);

  // ----------------------- Tables -----------------------

  const jobsColumns = [
    { title: 'ID', field: 'id', width: '6%' },
    { title: 'Nome', field: 'name' },
    {
      title: 'Status',
      field: 'status',
      render: (r: AapJob) => statusChip(r.status),
      width: '10%',
    },
    { title: 'Início', field: 'started', render: (r: AapJob) => fmtDate(r.started), width: '12%' },
    { title: 'Fim', field: 'finished', render: (r: AapJob) => fmtDate(r.finished), width: '12%' },
    {
      title: 'Duração',
      field: 'elapsed',
      render: (r: AapJob) => durationSec(r.started, r.finished),
      width: '10%',
    },
    {
      title: 'Inventário',
      field: 'inventory',
      render: (r: AapJob) => r.summary_fields?.inventory?.name || (r.inventory != null ? invById.get(r.inventory) : '-') || '-',
    },
    {
      title: 'Template',
      field: 'job_template',
      render: (r: AapJob) => r.summary_fields?.job_template?.name || (r.job_template != null ? jtById.get(r.job_template) : '-') || '-',
    },
  ];

  const jtsColumns = [
    { title: 'ID', field: 'id', width: '8%' },
    { title: 'Nome', field: 'name' },
    { title: 'Playbook', field: 'playbook', width: '20%' },
    {
      title: 'Inventário',
      field: 'inventory',
      render: (r: AapJobTemplate) =>
        r.summary_fields?.inventory?.name ||
        (r.inventory != null ? invById.get(r.inventory) : '-') ||
        '-',
      width: '20%',
    },
  ];

  // ----------------------- Render -----------------------

  return (
    <Content>
      <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
        <Box>
          <Typography variant="h5" component="div">
            AAP — {entity.metadata?.name}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {project ? `Projeto #${project.id}: ${project.name}` : 'Projeto não encontrado no AAP'}
          </Typography>
        </Box>
        <Tooltip title="Atualizar">
          <IconButton onClick={() => load()}>
            <RefreshIcon />
          </IconButton>
        </Tooltip>
      </Box>

      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 1 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} aria-label="aap subtabs">
          <Tab label="Overview" />
          <Tab label="Jobs" />
          <Tab label="Job Templates" />
        </Tabs>
      </Box>

      {loading && <Progress />}

      {!loading && error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {!loading && !error && (
        <>
          {/* Overview */}
          {tab === 0 && (
            <Grid container spacing={2}>
              <Grid item xs={12} md={4}>
                <InfoCard title="Job Templates">
                  <Typography variant="h4">{jts.length}</Typography>
                </InfoCard>
              </Grid>
              <Grid item xs={12} md={4}>
                <InfoCard title="Jobs (Successful)">
                  <Typography variant="h4">{jobsSuccessful}</Typography>
                </InfoCard>
              </Grid>
              <Grid item xs={12} md={4}>
                <InfoCard title="Jobs (Failed/Error/Cancel)">
                  <Typography variant="h4">{jobsFailed}</Typography>
                </InfoCard>
              </Grid>

              <Grid item xs={12}>
                <InfoCard title={`Últimos Jobs${lastRun ? ` — última execução: ${fmtDate(lastRun)}` : ''}`}>
                  <Table
                    options={{ paging: true, pageSize: 5 }}
                    columns={jobsColumns as any}
                    data={jobs}
                    onRowClick={(_e, row) => {
                      setDrawer({ type: 'job', data: row });
                    }}
                  />
                </InfoCard>
              </Grid>
            </Grid>
          )}

          {/* Jobs */}
          {tab === 1 && (
            <InfoCard title="Jobs">
              <Table
                options={{ paging: true, pageSize: 10 }}
                columns={jobsColumns as any}
                data={jobs}
                onRowClick={(_e, row) => setDrawer({ type: 'job', data: row })}
              />
            </InfoCard>
          )}

          {/* Job Templates */}
          {tab === 2 && (
            <InfoCard title="Job Templates">
              <Table
                options={{ paging: true, pageSize: 10 }}
                columns={jtsColumns as any}
                data={jts}
                onRowClick={(_e, row) => setDrawer({ type: 'jt', data: row })}
              />
            </InfoCard>
          )}
        </>
      )}

      {/* Drawer lateral */}
      <Drawer
        anchor="right"
        open={!!drawer.type}
        onClose={() => setDrawer({ type: null })}
        PaperProps={{ sx: { width: 440 } }}
      >
        <Box sx={{ p: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="subtitle1">Detalhes</Typography>
          <IconButton onClick={() => setDrawer({ type: null })} size="small">
            <OpenInNewIcon sx={{ opacity: 0 }} />
          </IconButton>
        </Box>
        <Divider />
        {drawer.type === 'job' && drawer.data && (
          <JobDetails
            job={drawer.data as AapJob}
            invName={
              (drawer.data as AapJob).summary_fields?.inventory?.name ||
              ((drawer.data as AapJob).inventory != null
                ? invById.get((drawer.data as AapJob).inventory as number)
                : undefined)
            }
            jtName={
              (drawer.data as AapJob).summary_fields?.job_template?.name ||
              ((drawer.data as AapJob).job_template != null
                ? jtById.get((drawer.data as AapJob).job_template as number)
                : undefined)
            }
          />
        )}
        {drawer.type === 'jt' && drawer.data && (
          <JTDetails
            jt={drawer.data as AapJobTemplate}
            invName={
              (drawer.data as AapJobTemplate).summary_fields?.inventory?.name ||
              ((drawer.data as AapJobTemplate).inventory != null
                ? invById.get((drawer.data as AapJobTemplate).inventory as number)
                : undefined)
            }
            projName={project?.name}
          />
        )}
      </Drawer>

      <Snackbar
        open={snack.open}
        autoHideDuration={3500}
        onClose={closeSnack}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={snack.type} onClose={closeSnack} variant="filled">
          {snack.msg}
        </Alert>
      </Snackbar>
    </Content>
  );
}

export default EntityAapContent;
