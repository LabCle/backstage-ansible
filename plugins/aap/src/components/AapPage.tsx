// plugins/aap/src/components/AapPage.tsx
import React from 'react';
import {
  Content, Header, Page, Progress, Table, CodeSnippet,
} from '@backstage/core-components';
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api';
import {
  Tabs, Tab, Box, IconButton, Tooltip, Snackbar, Alert, Stack,
  FormControl, InputLabel, Select, MenuItem, TextField, Drawer,
  Typography, Button, Chip, Divider, Accordion, AccordionSummary, AccordionDetails,
  Paper,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

type AapListResponse<T = any> = {
  count?: number; next?: string | null; previous?: string | null; results?: T[];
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
    <div role="tabpanel" hidden={value !== index}>
      {value === index && <Box sx={{ pt: 2 }}>{children}</Box>}
    </div>
  );
}

const EXPLORER_RESOURCES = [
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
] as const;

function toColumns(rows: any[]) {
  if (!rows || rows.length === 0) return [];
  const sample = rows[0];
  const keys = Object.keys(sample).filter(k => !['url', 'related', 'summary_fields', 'results'].includes(k));
  const preferred = [
    'id', 'name', 'type', 'status', 'inventory', 'project', 'organization',
    'created', 'modified', 'started', 'finished', 'last_login',
  ];
  const head = preferred.filter(k => keys.includes(k));
  const rest = keys.filter(k => !head.includes(k));
  const top = [...head, ...rest].slice(0, 8);
  return top.map(k => ({
    title: k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
    field: k,
  }));
}

/* ===== Helpers: nomes amigáveis e formatação de datas ===== */
const DATE_KEYS = /(created|modified|started|finished|last_login|updated|last_updated|completed|launch|timestamp)$/i;

function isIsoLike(val: any) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val);
}

function fmtDate(val: string) {
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return new Intl.DateTimeFormat('pt-BR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
}

function prettyFromSummary(obj: any, key: string, val: any) {
  const sf = obj?.summary_fields ?? {};
  const map: Record<string, string> = {
    inventory: 'inventory',
    project: 'project',
    organization: 'organization',
    job_template: 'job_template',
    unified_job_template: 'unified_job_template',
    credential: 'credential',
    created_by: 'created_by',
    modified_by: 'modified_by',
  };
  const sfKey = map[key];
  const name = sfKey && sf[sfKey]?.name;
  if (name && (typeof val === 'number' || typeof val === 'string')) {
    return `${name} (${val})`;
  }
  return val;
}

function prettyValue(obj: any, key: string, val: any) {
  let out = prettyFromSummary(obj, key, val);
  if (typeof out === 'string' && (DATE_KEYS.test(key) || isIsoLike(out))) {
    out = fmtDate(out);
  }
  return out;
}

function mapRowsPretty(rows: any[]) {
  return rows.map(r => {
    const copy: any = { ...r };
    Object.keys(copy).forEach(k => {
      copy[k] = prettyValue(r, k, copy[k]);
    });
    return copy;
  });
}

/** ========= GenericDetail com cartões e datas simples ========= */
function GenericDetail({ baseUrl, resource, item }: { baseUrl: string; resource: string; item: any }) {
  const [tab, setTab] = React.useState(0);
  const [children, setChildren] = React.useState<Record<string, { loading: boolean; error: string | null; data: any }>>({});

  // Overview — pares simples (+ nomes/datas)
  const overviewPairs = React.useMemo(() => {
    const pairs = Object.entries(item || {})
      .filter(([k]) => !['related', 'summary_fields', 'url', 'results'].includes(k))
      .filter(([_, v]) => ['string', 'number', 'boolean'].includes(typeof v))
      .slice(0, 16)
      .map(([k, v]) => [k, prettyValue(item, k, v)] as const);
    return pairs;
  }, [item]);

  // Related — usa links reais do AAP
  const related: Record<string, string> = item?.related ?? {};
  const relatedKeys = Object.keys(related).filter(k => typeof related[k] === 'string');

  function cleanRelatedPath(raw: string) {
    return raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
  }

  async function loadChild(child: string) {
    setChildren(s => ({ ...s, [child]: { loading: true, error: null, data: s[child]?.data } }));
    try {
      const relUrl = String(related[child] ?? '');
      const path = cleanRelatedPath(relUrl); // /api/v2/...
      const data = await fetchJson(baseUrl, `/follow?path=${encodeURIComponent(path)}`);
      setChildren(s => ({ ...s, [child]: { loading: false, error: null, data } }));
    } catch (e: any) {
      setChildren(s => ({ ...s, [child]: { loading: false, error: e?.message ?? 'Erro ao carregar', data: null } }));
    }
  }

  function isPaged(d: any) { return d && typeof d === 'object' && Array.isArray(d.results); }
  function isText(d: any) { return d && typeof d === 'object' && typeof d.text === 'string'; }
  function isResourceObject(d: any) { return d && typeof d === 'object' && ('id' in d) && (('type' in d) || ('url' in d)); }

  function KeyValue({ label, value }: { label: string; value: any }) {
    return (
      <Stack direction="row" spacing={2}>
        <Box sx={{ minWidth: 220 }}><Typography variant="subtitle2">{label}</Typography></Box>
        <Typography variant="body2">{String(value)}</Typography>
      </Stack>
    );
  }

  function ResourceCard({ data }: { data: any }) {
    const chips: string[] = [];
    if (data?.id !== undefined) chips.push(`ID: ${data.id}`);
    if (data?.type) chips.push(`Type: ${data.type}`);
    if (data?.status) chips.push(`Status: ${data.status}`);
    if (data?.summary_fields?.organization?.name) chips.push(`Org: ${data.summary_fields.organization.name}`);

    const keysPref = [
      'name', 'description', 'job_type', 'inventory', 'project', 'organization',
      'playbook', 'scm_branch', 'scm_url', 'created', 'modified', 'started', 'finished', 'last_login',
    ];
    const show = keysPref
      .filter(k => data?.[k] !== undefined)
      .map(k => [k, prettyValue(data, k, data[k])] as const);

    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: 'wrap' }}>
          {chips.map(c => <Chip key={c} label={c} size="small" />)}
        </Stack>
        {show.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Sem campos relevantes.</Typography>
        ) : (
          <Stack spacing={1}>
            {show.map(([k, v]) => <KeyValue key={k} label={k} value={v} />)}
          </Stack>
        )}
      </Paper>
    );
  }

  function renderChildData(d: any) {
    if (isPaged(d)) {
      const rows = mapRowsPretty(d.results || []);
      return (
        <Table
          title=""
          options={{ paging: false, search: false, toolbar: false }}
          columns={toColumns(rows)}
          data={rows}
        />
      );
    }
    if (Array.isArray(d)) {
      return <CodeSnippet text={d.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n')} language="yaml" showCopyButton />;
    }
    if (isText(d)) {
      return <CodeSnippet text={d.text} language="bash" showCopyButton />;
    }
    if (isResourceObject(d)) {
      return <ResourceCard data={d} />;
    }
    return <CodeSnippet text={JSON.stringify(d ?? {}, null, 2)} language="json" showCopyButton />;
  }

  const headerChips: string[] = [];
  if (item?.id !== undefined) headerChips.push(`ID: ${item.id}`);
  if (item?.type) headerChips.push(`Type: ${item.type}`);
  if (item?.status) headerChips.push(`Status: ${item.status}`);
  if (item?.summary_fields?.organization?.name) headerChips.push(`Org: ${item.summary_fields.organization.name}`);

  return (
    <Box sx={{ width: '100%', p: 2 }}>
      <Typography variant="h6" gutterBottom>
        Detalhe — {item?.name ?? `${resource} #${item?.id ?? ''}`}
      </Typography>

      <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }}>
        {headerChips.map(c => <Chip key={c} label={c} size="small" />)}
      </Stack>

      <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
        <Tab label="Overview" />
        <Tab label="Related" />
        <Tab label="Raw JSON" />
      </Tabs>

      <Box sx={{ mt: 2 }}>
        {tab === 0 && (
          <Paper variant="outlined" sx={{ p: 2 }}>
            {overviewPairs.length === 0 ? (
              <Typography variant="body2">Sem campos simples para exibir.</Typography>
            ) : (
              <Stack spacing={1}>
                {overviewPairs.map(([k, v]) => <KeyValue key={k} label={k} value={v} />)}
              </Stack>
            )}
          </Paper>
        )}

        {tab === 1 && (
          relatedKeys.length === 0 ? <Typography variant="body2">Sem relacionamentos conhecidos.</Typography> :
            <Box>
              {relatedKeys.map(child => {
                const st = children[child];
                return (
                  <Accordion
                    key={child}
                    onChange={(_, expanded) => expanded && !st?.data && !st?.loading && loadChild(child)}
                  >
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography sx={{ textTransform: 'capitalize' }}>{child.replace(/_/g, ' ')}</Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      {st?.loading ? <Progress /> :
                        st?.error ? <Alert severity="error">{st.error}</Alert> :
                          st?.data ? renderChildData(st.data) :
                            <Button variant="outlined" onClick={() => loadChild(child)}>Carregar</Button>}
                    </AccordionDetails>
                  </Accordion>
                );
              })}
            </Box>
        )}

        {tab === 2 && (<pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(item, null, 2)}</pre>)}
      </Box>
    </Box>
  );
}

/** ==================== Página principal ==================== */
export const AapPage = () => {
  const discoveryApi = useApi(discoveryApiRef);
  const [aapBase, setAapBase] = React.useState<string>('');

  const [tab, setTab] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [jobs, setJobs] = React.useState<any[]>([]);
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [inventories, setInventories] = React.useState<any[]>([]);

  const [snack, setSnack] = React.useState<{ open: boolean; msg: string; type: 'success' | 'error' }>({ open: false, msg: '', type: 'success' });

  const [resName, setResName] = React.useState<string>('projects');
  const [search, setSearch] = React.useState<string>('');
  const [expLoading, setExpLoading] = React.useState(false);
  const [expError, setExpError] = React.useState<string | null>(null);
  const [expRows, setExpRows] = React.useState<any[]>([]);
  const [expCount, setExpCount] = React.useState<number | undefined>(undefined);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [detailJson, setDetailJson] = React.useState<any>(null);

  const closeSnack = () => setSnack(s => ({ ...s, open: false }));

  React.useEffect(() => { (async () => setAapBase(await discoveryApi.getBaseUrl('aap')))(); }, [discoveryApi]);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true); setError(null);
      const base = await discoveryApi.getBaseUrl('aap');
      const [jobsJson, tmplsJson, invJson] = await Promise.all([
        fetchJson(base, '/jobs') as Promise<AapListResponse>,
        fetchJson(base, '/job-templates') as Promise<AapListResponse>,
        fetchJson(base, '/inventories') as Promise<AapListResponse>,
      ]);
      setJobs(jobsJson?.results ?? []);
      setTemplates(tmplsJson?.results ?? []);
      setInventories(invJson?.results ?? []);
    } catch (e: any) { setError(e?.message ?? 'Erro ao carregar dados'); }
    finally { setLoading(false); }
  }, [discoveryApi]);

  React.useEffect(() => { loadData(); }, [loadData]);

  async function handleLaunch(template: any) {
    try {
      const base = await discoveryApi.getBaseUrl('aap');
      const extraVarsStr = window.prompt('Enviar extra_vars em JSON? (opcional)\nEx.: {"env":"lab"}', '');
      let body: any = {};
      if (extraVarsStr && extraVarsStr.trim()) {
        try { body = { extra_vars: JSON.parse(extraVarsStr) }; }
        catch { setSnack({ open: true, msg: 'JSON inválido em extra_vars', type: 'error' }); return; }
      }
      const res = await fetchJson(base, `/job-templates/${template.id}/launch`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const jobId = (res && (res.job || res.id)) ?? 'desconhecido';
      setSnack({ open: true, msg: `Launch enviado (job ${jobId})`, type: 'success' });
      loadData();
    } catch (e: any) {
      setSnack({ open: true, msg: e?.message ?? 'Falha ao lançar job', type: 'error' });
    }
  }

  async function loadExplorer() {
    try {
      setExpLoading(true); setExpError(null);
      const base = await discoveryApi.getBaseUrl('aap');
      const q = new URLSearchParams(); if (search.trim()) q.set('search', search.trim());
      const data = await fetchJson(base, `/resource/${resName}${q.toString() ? `?${q.toString()}` : ''}`) as AapListResponse;
      const rows = Array.isArray(data?.results) ? data.results : Array.isArray(data) ? (data as any[]) : [];
      setExpRows(rows); setExpCount((data as any)?.count);
    } catch (e: any) { setExpError(e?.message ?? 'Erro ao listar recurso'); }
    finally { setExpLoading(false); }
  }
  React.useEffect(() => { if (tab === 3) loadExplorer(); /* eslint-disable-next-line */ }, [tab, resName]);

  async function openDetail(row: any) {
    const base = await discoveryApi.getBaseUrl('aap');
    const data = row?.id ? await fetchJson(base, `/resource/${resName}/${row.id}`) : row ?? {};
    setDetailJson(data); setDetailOpen(true);
  }

  return (
    <Page themeId="tool">
      <Header title="Ansible Automation Platform" subtitle="Controller API" />
      <Content>
        <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
          <Tabs value={tab} onChange={(_e, v) => setTab(v)} aria-label="Abas do AAP">
            <Tab label="Jobs" /><Tab label="Job Templates" /><Tab label="Inventories" /><Tab label="Explorer" />
          </Tabs>
          <Box>
            <Tooltip title="Atualizar">
              <IconButton onClick={() => (tab === 3 ? loadExplorer() : loadData())}><RefreshIcon /></IconButton>
            </Tooltip>
          </Box>
        </Box>

        {tab !== 3 ? (
          loading ? <Progress /> : error ? <Alert severity="error">{error}</Alert> : (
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
                  data={mapRowsPretty(jobs)}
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
                  data={mapRowsPretty(templates)}
                  actions={[{
                    icon: () => <PlayArrowIcon />,
                    tooltip: 'Launch',
                    onClick: (_e, row) => handleLaunch(row as any),
                  }]}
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
                  data={mapRowsPretty(inventories)}
                />
              </TabPanel>
            </>
          )
        ) : (
          <>
            <Stack direction="row" spacing={2} alignItems="center" mb={2}>
              <FormControl size="small" sx={{ minWidth: 240 }}>
                <InputLabel id="aap-res-label">Recurso</InputLabel>
                <Select labelId="aap-res-label" label="Recurso" value={resName} onChange={e => setResName(String(e.target.value))}>
                  {EXPLORER_RESOURCES.map(r => (<MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>))}
                </Select>
              </FormControl>
              <TextField size="small" label="search" value={search}
                         onChange={e => setSearch(e.target.value)}
                         onKeyDown={e => e.key === 'Enter' && loadExplorer()} />
              <Button variant="outlined" onClick={loadExplorer}>Buscar</Button>
            </Stack>

            {expLoading ? <Progress /> : expError ? <Alert severity="error">{expError}</Alert> : (
              <Table
                title={`Explorer — ${EXPLORER_RESOURCES.find(r => r.value === resName)?.label ?? resName}${expCount !== undefined ? ` (count: ${expCount})` : ''}`}
                options={{ paging: true, pageSize: 10 }}
                columns={toColumns(mapRowsPretty(expRows))}
                data={mapRowsPretty(expRows)}
                actions={[{
                  icon: () => <VisibilityIcon />,
                  tooltip: 'Ver detalhes',
                  onClick: (_e, row) => openDetail(row as any),
                }]}
              />
            )}
          </>
        )}

        {/* Drawer mais largo e responsivo */}
        <Drawer
          anchor="right"
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
          PaperProps={{ sx: { width: { xs: '100%', sm: 760, md: 920, lg: 1080 } } }}
        >
          {detailJson ? <GenericDetail baseUrl={aapBase} resource={resName} item={detailJson} /> : null}
        </Drawer>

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
