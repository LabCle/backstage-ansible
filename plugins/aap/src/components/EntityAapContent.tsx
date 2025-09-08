// plugins/aap/src/components/EntityAapContent.tsx
import React from 'react';
import {
  Content,
  Header,
  Page,
  Progress,
  Table,
} from '@backstage/core-components';
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';

import {
  Box,
  Grid,
  Paper,
  Typography,
  IconButton,
  Chip,
  Button,
  Tooltip,
  Divider,
  Tabs,
  Tab,
} from '@material-ui/core';
import RefreshIcon from '@material-ui/icons/Refresh';
import SyncIcon from '@material-ui/icons/Sync';
import OpenInNewIcon from '@material-ui/icons/OpenInNew';
import Alert from '@material-ui/lab/Alert';

type AapListResponse<T = any> = {
  count?: number;
  next?: string | null;
  previous?: string | null;
  results?: T[];
};

type Job = {
  id: number;
  name: string;
  status?: string;
  started?: string | null;
  finished?: string | null;
  elapsed?: number | null;
  summary_fields?: any;
};

type JobTemplate = {
  id: number;
  name: string;
  playbook?: string | null;
  summary_fields?: any;
};

type Project = {
  id: number;
  name: string;
  scm_type?: string | null;
  scm_url?: string | null;
  scm_branch?: string | null;
  created?: string | null;
  modified?: string | null;
};

type ProjectUpdate = {
  id: number;
  status?: string;
  finished?: string | null;
  scm_revision?: string | null;
};

async function fetchJson(baseUrl: string, path: string, init?: RequestInit) {
  const r = await fetch(`${baseUrl}${path}`, init);
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`HTTP ${r.status} - ${text}`);
  }
  if (r.status === 204) return {};
  return r.json();
}

function formatDate(s?: string | null) {
  if (!s) return '-';
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleString();
  } catch {
    return s;
  }
}

function formatSeconds(n?: number | null) {
  if (n === undefined || n === null) return '-';
  if (n < 60) return `${Math.round(n)}s`;
  const m = Math.floor(n / 60);
  const s = Math.round(n % 60);
  return `${m}m ${s}s`;
}

function TabPanel(props: { value: number; index: number; children: React.ReactNode }) {
  const { value, index, children } = props;
  return (
    <div role="tabpanel" hidden={value !== index} aria-labelledby={`aap-tab-${index}`}>
      {value === index && <Box mt={2}>{children}</Box>}
    </div>
  );
}

export const EntityAapContent = () => {
  const discoveryApi = useApi(discoveryApiRef);
  const { entity } = useEntity();
  const projectName = entity?.metadata?.name ?? '';

  // abas
  const [tab, setTab] = React.useState(0);

  // carregamento
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // dados
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [templates, setTemplates] = React.useState<JobTemplate[]>([]);
  const [project, setProject] = React.useState<Project | null>(null);
  const [projectId, setProjectId] = React.useState<number | null>(null);
  const [playbooks, setPlaybooks] = React.useState<string[]>([]);
  const [lastUpdate, setLastUpdate] = React.useState<ProjectUpdate | null>(null);

  const successfulCount = React.useMemo(
    () => jobs.filter(j => (j.status ?? '').toLowerCase() === 'successful').length,
    [jobs],
  );
  const failedCount = React.useMemo(
    () => jobs.filter(j => {
      const s = (j.status ?? '').toLowerCase();
      return s === 'failed' || s === 'error' || s === 'canceled';
    }).length,
    [jobs],
  );

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const base = await discoveryApi.getBaseUrl('aap');

      // Summary por nome do projeto (resolve id e filtra jobs/templates)
      const summary = await fetchJson(
        base,
        `/entity/summary?project=${encodeURIComponent(projectName)}`,
      );

      const pid: number | null = summary?.project ?? null;
      setProjectId(pid);
      setJobs(Array.isArray(summary?.jobs) ? summary.jobs : []);
      setTemplates(Array.isArray(summary?.job_templates) ? summary.job_templates : []);

      if (pid) {
        // Project completo
        const prj = (await fetchJson(base, `/resource/projects/${pid}`)) as Project;
        setProject(prj);

        // Última atualização
        const upd = (await fetchJson(
          base,
          `/resource/projects/${pid}/updates?order_by=-id&page_size=1`,
        )) as AapListResponse<ProjectUpdate>;
        setLastUpdate(
          Array.isArray(upd?.results) && upd.results.length ? upd.results[0] : null,
        );

        // Playbooks
        const pbs = (await fetchJson(base, `/resource/projects/${pid}/playbooks`)) as string[];
        setPlaybooks(Array.isArray(pbs) ? pbs : []);
      } else {
        setProject(null);
        setLastUpdate(null);
        setPlaybooks([]);
      }
    } catch (e: any) {
      setError(e?.message ?? 'Falha ao carregar informações do AAP');
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectName]);

  async function handleSyncProject() {
    if (!projectId) return;
    try {
      const base = await discoveryApi.getBaseUrl('aap');
      await fetchJson(base, `/follow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: `/api/v2/projects/${projectId}/update/`,
          method: 'POST',
          body: {},
        }),
      });
      // Recarrega para refletir o novo update
      await loadAll();
    } catch (e: any) {
      setError(e?.message ?? 'Falha ao iniciar sincronização do projeto');
    }
  }

  return (
    <Page themeId="tool">
      <Header title="AAP" subtitle={projectName || 'Projeto'} />
      <Content>
        {/* Barra de abas + refresh geral */}
        <Box display="flex" alignItems="center" justifyContent="space-between">
          <Tabs
            value={tab}
            onChange={(_e, v) => setTab(v)}
            aria-label="Abas do AAP do componente"
          >
            <Tab id="aap-tab-0" label="Overview" />
            <Tab id="aap-tab-1" label="Jobs" />
            <Tab id="aap-tab-2" label="Job Templates" />
          </Tabs>

          <Tooltip title="Recarregar dados">
            <span>
              <IconButton onClick={() => loadAll()} disabled={loading}>
                <RefreshIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Box>

        {loading ? (
          <Progress />
        ) : error ? (
          <Alert severity="error">{error}</Alert>
        ) : (
          <>
            {/* ============ OVERVIEW ============ */}
            <TabPanel value={tab} index={0}>
              <Grid container spacing={3}>
                {/* Cards de resumo */}
                <Grid item xs={12} md={4}>
                  <Paper style={{ padding: 16 }}>
                    <Typography variant="h6">Job Templates</Typography>
                    <Typography variant="h3" style={{ marginTop: 12 }}>
                      {templates?.length ?? 0}
                    </Typography>
                  </Paper>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Paper style={{ padding: 16 }}>
                    <Typography variant="h6">Jobs (Successful)</Typography>
                    <Typography variant="h3" style={{ marginTop: 12 }}>
                      {successfulCount}
                    </Typography>
                  </Paper>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Paper style={{ padding: 16 }}>
                    <Typography variant="h6">Jobs (Failed/Error/Cancel)</Typography>
                    <Typography variant="h3" style={{ marginTop: 12 }}>
                      {failedCount}
                    </Typography>
                  </Paper>
                </Grid>

                {/* Projeto */}
                <Grid item xs={12} md={7}>
                  <Paper style={{ padding: 16 }}>
                    <Typography variant="h6">Projeto</Typography>
                    <Divider style={{ margin: '8px 0 16px' }} />
                    <Grid container spacing={1}>
                      <Grid item xs={5}><Typography color="textSecondary">ID</Typography></Grid>
                      <Grid item xs={7}><Typography>{project?.id ?? '-'}</Typography></Grid>

                      <Grid item xs={5}><Typography color="textSecondary">Nome</Typography></Grid>
                      <Grid item xs={7}><Typography>{project?.name ?? projectName ?? '-'}</Typography></Grid>

                      <Grid item xs={5}><Typography color="textSecondary">SCM Type</Typography></Grid>
                      <Grid item xs={7}><Typography>{project?.scm_type ?? '-'}</Typography></Grid>

                      <Grid item xs={5}><Typography color="textSecondary">Branch</Typography></Grid>
                      <Grid item xs={7}><Typography>{project?.scm_branch ?? '-'}</Typography></Grid>

                      <Grid item xs={5}><Typography color="textSecondary">Criado</Typography></Grid>
                      <Grid item xs={7}><Typography>{formatDate(project?.created)}</Typography></Grid>

                      <Grid item xs={5}><Typography color="textSecondary">Modificado</Typography></Grid>
                      <Grid item xs={7}><Typography>{formatDate(project?.modified)}</Typography></Grid>

                      <Grid item xs={5}><Typography color="textSecondary">SCM URL</Typography></Grid>
                      <Grid item xs={7}>
                        {project?.scm_url ? (
                          <Button
                            size="small"
                            color="primary"
                            endIcon={<OpenInNewIcon />}
                            href={project.scm_url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {project.scm_url}
                          </Button>
                        ) : (
                          <Typography>-</Typography>
                        )}
                      </Grid>
                    </Grid>
                  </Paper>
                </Grid>

                {/* SCM / Update */}
                <Grid item xs={12} md={5}>
                  <Paper style={{ padding: 16 }}>
                    <Box display="flex" alignItems="center" justifyContent="space-between">
                      <Typography variant="h6">SCM / Update</Typography>
                      <Tooltip title="Sincronizar projeto agora">
                        <span>
                          <Button
                            startIcon={<SyncIcon />}
                            variant="outlined"
                            color="primary"
                            onClick={handleSyncProject}
                            disabled={!projectId}
                          >
                            Sync
                          </Button>
                        </span>
                      </Tooltip>
                    </Box>
                    <Divider style={{ margin: '8px 0 16px' }} />
                    <Grid container spacing={1}>
                      <Grid item xs={6}>
                        <Typography color="textSecondary">Último status</Typography>
                        <Typography>{lastUpdate?.status ?? '-'}</Typography>
                      </Grid>
                      <Grid item xs={6}>
                        <Typography color="textSecondary">Finalizado</Typography>
                        <Typography>{formatDate(lastUpdate?.finished)}</Typography>
                      </Grid>
                      <Grid item xs={12}>
                        <Typography color="textSecondary">Revisão (commit)</Typography>
                        <Typography style={{ wordBreak: 'break-all' }}>
                          {lastUpdate?.scm_revision ?? '-'}
                        </Typography>
                      </Grid>
                    </Grid>
                  </Paper>
                </Grid>

                {/* Playbooks */}
                <Grid item xs={12}>
                  <Paper style={{ padding: 16 }}>
                    <Typography variant="h6">Playbooks</Typography>
                    <Divider style={{ margin: '8px 0 16px' }} />
                    {playbooks.length ? (
                      <Box display="flex" flexWrap="wrap" gridGap={8}>
                        {playbooks.map(pb => (
                          <Chip key={pb} label={pb} />
                        ))}
                      </Box>
                    ) : (
                      <Typography color="textSecondary">Nenhum playbook encontrado.</Typography>
                    )}
                  </Paper>
                </Grid>
              </Grid>
            </TabPanel>

            {/* ============ JOBS ============ */}
            <TabPanel value={tab} index={1}>
              <Box display="flex" alignItems="center" justifyContent="flex-end" mb={1}>
                <Tooltip title="Recarregar lista de Jobs">
                  <span>
                    <IconButton onClick={() => loadAll()}><RefreshIcon /></IconButton>
                  </span>
                </Tooltip>
              </Box>
              <Table
                options={{ paging: true, pageSize: 8 }}
                columns={[
                  { title: 'ID', field: 'id' },
                  { title: 'Nome', field: 'name' },
                  {
                    title: 'Status',
                    field: 'status',
                    render: (row: any) => {
                      const s = (row.status ?? '').toLowerCase();
                      const color =
                        s === 'successful' ? 'green'
                        : s === 'failed' || s === 'error' ? 'crimson'
                        : s === 'canceled' ? '#888'
                        : undefined;
                      return (
                        <Chip size="small" label={row.status ?? '-'} style={color ? { background: color, color: 'white' } : {}} />
                      );
                    },
                  },
                  { title: 'Início', field: 'started', render: (r: any) => formatDate(r.started) },
                  { title: 'Fim', field: 'finished', render: (r: any) => formatDate(r.finished) },
                  { title: 'Duração', field: 'elapsed', render: (r: any) => formatSeconds(r.elapsed) },
                  {
                    title: 'Inventário',
                    field: 'inventory',
                    render: (r: any) => r?.summary_fields?.inventory?.name ?? r?.inventory ?? '-',
                  },
                  {
                    title: 'Template',
                    field: 'template',
                    render: (r: any) => r?.summary_fields?.job_template?.name ?? '-',
                  },
                ]}
                data={jobs}
              />
            </TabPanel>

            {/* ============ JOB TEMPLATES ============ */}
            <TabPanel value={tab} index={2}>
              <Box display="flex" alignItems="center" justifyContent="flex-end" mb={1}>
                <Tooltip title="Recarregar lista de Templates">
                  <span>
                    <IconButton onClick={() => loadAll()}><RefreshIcon /></IconButton>
                  </span>
                </Tooltip>
              </Box>
              <Table
                options={{ paging: true, pageSize: 8 }}
                columns={[
                  { title: 'ID', field: 'id' },
                  { title: 'Nome', field: 'name' },
                  { title: 'Playbook', field: 'playbook' },
                  {
                    title: 'Inventário',
                    field: 'inventory',
                    render: (r: any) => r?.summary_fields?.inventory?.name ?? r?.inventory ?? '-',
                  },
                  {
                    title: 'EE',
                    field: 'ee',
                    render: (r: any) => r?.summary_fields?.execution_environment?.name ?? '-',
                  },
                ]}
                data={templates}
              />
            </TabPanel>
          </>
        )}
      </Content>
    </Page>
  );
};
