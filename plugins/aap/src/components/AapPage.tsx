// plugins/aap/src/components/AapPage.tsx
import React from 'react';
import {
  Content,
  Header,
  Page,
  Progress,
  Table,
} from '@backstage/core-components';
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api';
import {
  Tabs,
  Tab,
  Box,
  IconButton,
  Tooltip,
  Snackbar,
  Alert,
  Stack,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Drawer,
  Typography,
  Button,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import VisibilityIcon from '@mui/icons-material/Visibility';

type AapListResponse<T = any> = {
  count?: number;
  next?: string | null;
  previous?: string | null;
  results?: T[];
};

async function fetchJson(baseUrl: string, path: string, init?: RequestInit) {
  const r = await fetch(`${baseUrl}${path}`, init);
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`HTTP ${r.status} - ${text}`);
  }
  return r.json();
}

function TabPanel(props: { index: number; value: number; children: React.ReactNode }) {
  const { index, value, children } = props;
  return (
    <div role="tabpanel" hidden={value !== index} aria-labelledby={`aap-tab-${index}`}>
      {value === index && <Box sx={{ pt: 2 }}>{children}</Box>}
    </div>
  );
}

const EXPLORER_RESOURCES: { label: string; value: string }[] = [
  { label: 'Jobs', value: 'jobs' },
  { label: 'Job Templates', value: 'job_templates' },
  { label: 'Inventories', value: 'inventories' },
  { label: 'Hosts', value: 'hosts' },
  { label: 'Projects', value: 'projects' },
  { label: 'Organizations', value: 'organizations' },
  { label: 'Users', value: 'users' },
  { label: 'Credentials', value: 'credentials' },
  { label: 'Schedules', value: 'schedules' },
  { label: 'Workflow Jobs', value: 'workflow_jobs' },
  { label: 'Workflow Job Templates', value: 'workflow_job_templates' },
  { label: 'Applications', value: 'applications' },
  { label: 'Tokens', value: 'tokens' },
  { label: 'Instance Groups', value: 'instance_groups' },
  { label: 'Instances', value: 'instances' },
  { label: 'Config', value: 'config' },
  { label: 'Settings', value: 'settings' },
];

function toColumns(rows: any[]) {
  if (!rows || rows.length === 0) return [];
  const sample = rows[0];
  const keys = Object.keys(sample).filter(
    k => !['url', 'related', 'summary_fields', 'results'].includes(k),
  );

  // Preferimos algumas colunas se existirem
  const preferred = ['id', 'name', 'type', 'status', 'inventory', 'organization', 'created', 'modified'];
  const head = preferred.filter(k => keys.includes(k));
  const rest = keys.filter(k => !head.includes(k));
  const top = [...head, ...rest].slice(0, 8);

  return top.map(k => ({
    title: k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
    field: k,
  }));
}

export const AapPage = () => {
  const discoveryApi = useApi(discoveryApiRef);
  const [tab, setTab] = React.useState(0);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [jobs, setJobs] = React.useState<any[]>([]);
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [inventories, setInventories] = React.useState<any[]>([]);

  const [snack, setSnack] = React.useState<{ open: boolean; msg: string; type: 'success' | 'error' }>({
    open: false,
    msg: '',
    type: 'success',
  });

  // Explorer state
  const [resName, setResName] = React.useState<string>('projects');
  const [search, setSearch] = React.useState<string>('');
  const [expLoading, setExpLoading] = React.useState(false);
  const [expError, setExpError] = React.useState<string | null>(null);
  const [expRows, setExpRows] = React.useState<any[]>([]);
  const [expCount, setExpCount] = React.useState<number | undefined>(undefined);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [detailJson, setDetailJson] = React.useState<any>(null);

  const closeSnack = () => setSnack(s => ({ ...s, open: false }));

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const base = await discoveryApi.getBaseUrl('aap'); // -> /api/aap

      const [jobsJson, tmplsJson, invJson] = await Promise.all([
        fetchJson(base, '/jobs') as Promise<AapListResponse>,
        fetchJson(base, '/job-templates') as Promise<AapListResponse>,
        fetchJson(base, '/inventories') as Promise<AapListResponse>,
      ]);

      setJobs(jobsJson?.results ?? []);
      setTemplates(tmplsJson?.results ?? []);
      setInventories(invJson?.results ?? []);
    } catch (e: any) {
      setError(e?.message ?? 'Erro ao carregar dados');
    } finally {
      setLoading(false);
    }
  }, [discoveryApi]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleLaunch(template: any) {
    try {
      const base = await discoveryApi.getBaseUrl('aap');
      const extraVarsStr = window.prompt(
        `Enviar extra_vars em JSON? (opcional)\nExemplo: {"env":"lab"}`,
        '',
      );
      let body: any = {};
      if (extraVarsStr && extraVarsStr.trim()) {
        try {
          const parsed = JSON.parse(extraVarsStr);
          body = { extra_vars: parsed };
        } catch {
          setSnack({ open: true, msg: 'JSON inválido em extra_vars', type: 'error' });
          return;
        }
      }
      const res = await fetchJson(
        base,
        `/job-templates/${template.id}/launch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      const jobId = (res && (res.job || res.id)) ?? 'desconhecido';
      setSnack({ open: true, msg: `Launch enviado (job ${jobId})`, type: 'success' });
      loadData();
    } catch (e: any) {
      setSnack({ open: true, msg: e?.message ?? 'Falha ao lançar job', type: 'error' });
    }
  }

  async function loadExplorer() {
    try {
      setExpLoading(true);
      setExpError(null);
      const base = await discoveryApi.getBaseUrl('aap');
      const q = new URLSearchParams();
      if (search.trim()) q.set('search', search.trim());
      // você pode expor mais parâmetros aqui (page, page_size, ordering, etc.)
      const data = (await fetchJson(
        base,
        `/resource/${resName}${q.toString() ? `?${q.toString()}` : ''}`,
      )) as AapListResponse;
      const rows = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data as any[] : []);
      setExpRows(rows);
      setExpCount((data as any)?.count);
    } catch (e: any) {
      setExpError(e?.message ?? 'Erro ao listar recurso');
    } finally {
      setExpLoading(false);
    }
  }

  React.useEffect(() => {
    // carrega Explorer quando muda o recurso
    if (tab === 3) loadExplorer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, resName]);

  async function openDetail(row: any) {
    try {
      const base = await discoveryApi.getBaseUrl('aap');
      if (!row?.id) {
        setDetailJson(row ?? {});
        setDetailOpen(true);
        return;
      }
      const data = await fetchJson(base, `/resource/${resName}/${row.id}`);
      setDetailJson(data);
      setDetailOpen(true);
    } catch (e: any) {
      setDetailJson({ error: e?.message ?? 'Falha ao obter detalhe', row });
      setDetailOpen(true);
    }
  }

  return (
    <Page themeId="tool">
      <Header title="Ansible Automation Platform" subtitle="Controller API" />
      <Content>
        <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
          <Tabs value={tab} onChange={(_e, v) => setTab(v)} aria-label="Abas do AAP">
            <Tab label="Jobs" id="aap-tab-0" />
            <Tab label="Job Templates" id="aap-tab-1" />
            <Tab label="Inventories" id="aap-tab-2" />
            <Tab label="Explorer" id="aap-tab-3" />
          </Tabs>

          <Box>
            <Tooltip title="Atualizar">
              <IconButton
                onClick={() => (tab === 3 ? loadExplorer() : loadData())}
                aria-label="refresh"
              >
                <RefreshIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {tab !== 3 ? (
          // === Abas “fixas”
          loading ? (
            <Progress />
          ) : error ? (
            <Alert severity="error">{error}</Alert>
          ) : (
            <>
              <TabPanel value={tab} index={0}>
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
              </TabPanel>

              <TabPanel value={tab} index={1}>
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
                  actions={[
                    {
                      icon: () => <PlayArrowIcon />,
                      tooltip: 'Launch',
                      onClick: (_evt, rowData) => handleLaunch(rowData as any),
                    },
                  ]}
                />
              </TabPanel>

              <TabPanel value={tab} index={2}>
                <Table
                  title="Inventories"
                  options={{ paging: true, pageSize: 5 }}
                  columns={[
                    { title: 'ID', field: 'id' },
                    { title: 'Nome', field: 'name' },
                    { title: 'Organização', field: 'organization' },
                    { title: 'Descrição', field: 'description' },
                  ]}
                  data={inventories}
                />
              </TabPanel>
            </>
          )
        ) : (
          // === Aba “Explorer”
          <>
            <Stack direction="row" spacing={2} alignItems="center" mb={2}>
              <FormControl size="small" sx={{ minWidth: 240 }}>
                <InputLabel id="aap-res-label">Recurso</InputLabel>
                <Select
                  labelId="aap-res-label"
                  label="Recurso"
                  value={resName}
                  onChange={e => setResName(String(e.target.value))}
                >
                  {EXPLORER_RESOURCES.map(r => (
                    <MenuItem key={r.value} value={r.value}>
                      {r.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <TextField
                size="small"
                label="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && loadExplorer()}
              />
              <Button variant="outlined" onClick={loadExplorer}>
                Buscar
              </Button>
            </Stack>

            {expLoading ? (
              <Progress />
            ) : expError ? (
              <Alert severity="error">{expError}</Alert>
            ) : (
              <Table
                title={`Explorer — ${EXPLORER_RESOURCES.find(r => r.value === resName)?.label ?? resName}${
                  expCount !== undefined ? ` (count: ${expCount})` : ''
                }`}
                options={{ paging: true, pageSize: 10 }}
                columns={toColumns(expRows)}
                data={expRows}
                actions={[
                  {
                    icon: () => <VisibilityIcon />,
                    tooltip: 'Ver JSON',
                    onClick: (_evt, rowData) => openDetail(rowData as any),
                  },
                ]}
              />
            )}

            <Drawer anchor="right" open={detailOpen} onClose={() => setDetailOpen(false)}>
              <Box sx={{ width: 560, p: 2 }}>
                <Typography variant="h6" gutterBottom>
                  Detalhe — {EXPLORER_RESOURCES.find(r => r.value === resName)?.label ?? resName}
                </Typography>
                <pre style={{ whiteSpace: 'pre-wrap' }}>
                  {JSON.stringify(detailJson, null, 2)}
                </pre>
              </Box>
            </Drawer>
          </>
        )}

        <Snackbar
          open={snack.open}
          autoHideDuration={4000}
          onClose={closeSnack}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert severity={snack.type} onClose={closeSnack} variant="filled">
            {snack.msg}
          </Alert>
        </Snackbar>
      </Content>
    </Page>
  );
};
