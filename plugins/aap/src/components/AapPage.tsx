import React from 'react';
import {
  Content, Header, Page, Progress, Table, CodeSnippet,
} from '@backstage/core-components';
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api';
import {
  Tabs, Tab, Box, IconButton, Tooltip, Snackbar, Alert, Stack,
  FormControl, InputLabel, Select, MenuItem, TextField, Drawer,
  Typography, Button, Chip, Accordion, AccordionSummary, AccordionDetails,
  Paper, Grid, Card, CardContent, Dialog, DialogTitle, DialogContent, DialogActions,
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

/* ========= Helpers de colunas ========= */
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

/* ===== Helpers: datas e nomes amigáveis ===== */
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
    execution_environment: 'execution_environment',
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

/** garante primitivos/strings em células */
function asDisplay(val: any): string | number | boolean {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val
      .map(v => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : JSON.stringify(v)))
      .join(', ');
  }
  try { return JSON.stringify(val); } catch { return String(val); }
}

/** aplica prettyValue + asDisplay em todas as colunas */
function mapRowsPretty(rows: any[]) {
  return rows.map(r => {
    const out: any = {};
    for (const [k, v] of Object.entries(r)) {
      if (['url', 'related', 'summary_fields', 'results'].includes(k)) continue;
      out[k] = asDisplay(prettyValue(r, k, v));
    }
    return out;
  });
}

/* ====== helpers específicos do Activity Stream ====== */
function short(v: any, max = 120) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function summarizeChanges(changes: any): string {
  if (!changes || typeof changes !== 'object') return short(changes);

  // padrão { before: {..}, after: {..} }
  if ('before' in changes || 'after' in changes) {
    const before = changes.before ?? {};
    const after = changes.after ?? {};
    const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).slice(0, 20);
    if (keys.length === 0) return short(changes);
    return keys
      .map(k => `${k}: ${short(before[k])} → ${short(after[k])}`)
      .join('\n');
  }

  // padrão { field: { from, to }, ... }
  const entries = Object.entries(changes);
  const looksDiff = entries.some(([, v]) => v && typeof v === 'object' && ('from' in (v as any) || 'to' in (v as any)));
  if (looksDiff) {
    return entries.slice(0, 20)
      .map(([k, v]) => {
        const from = (v as any)?.from;
        const to = (v as any)?.to;
        return `${k}: ${short(from)} → ${short(to)}`;
      })
      .join('\n');
  }

  // fallback: create/delete — lista campos principais
  return entries.slice(0, 25).map(([k, v]) => `${k}: ${short(v)}`).join('\n');
}

/** ========= Drawer de detalhes ========= */
function GenericDetail({ baseUrl, resource, item }: { baseUrl: string; resource: string; item: any }) {
  const [tab, setTab] = React.useState(0);
  const [children, setChildren] = React.useState<Record<string, { loading: boolean; error: string | null; data: any }>>({});
  const [actionMsg, setActionMsg] = React.useState<string | null>(null);
  const [actionErr, setActionErr] = React.useState<string | null>(null);
  const [scheduleDialog, setScheduleDialog] = React.useState<{ open: boolean; path?: string }>({ open: false });

  const overviewPairs = React.useMemo(() => {
    const pairs = Object.entries(item || {})
      .filter(([k]) => !['related', 'summary_fields', 'url', 'results'].includes(k))
      .filter(([_, v]) => ['string', 'number', 'boolean'].includes(typeof v))
      .slice(0, 16)
      .map(([k, v]) => [k, prettyValue(item, k, v)] as const);
    return pairs;
  }, [item]);

  // >>> única declaração de `related` (mantida)
  const related: Record<string, string> = item?.related ?? {};
  const relatedKeys = Object.keys(related).filter(k => typeof related[k] === 'string');

  function cleanRelatedPath(raw: string) {
    return raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
  }

  async function loadChild(child: string) {
    setChildren(s => ({ ...s, [child]: { loading: true, error: null, data: s[child]?.data } }));
    try {
      let relUrl = String(related[child] ?? '');
      if (/\/stdout\/?$/.test(relUrl) && !/[?&]format=/.test(relUrl)) {
        relUrl += (relUrl.includes('?') ? '&' : '?') + 'format=txt';
      }
      const path = cleanRelatedPath(relUrl);
      const data = await fetchJson(baseUrl, `/follow?path=${encodeURIComponent(path)}`);
      setChildren(s => ({ ...s, [child]: { loading: false, error: null, data } }));
    } catch (e: any) {
      setChildren(s => ({ ...s, [child]: { loading: false, error: e?.message ?? 'Erro ao carregar', data: null } }));
    }
  }

  async function postAction(rawPath: string, body?: any, method: 'POST'|'GET'|'PATCH'|'PUT' = 'POST') {
    setActionMsg(null); setActionErr(null);
    try {
      const result = await fetchJson(baseUrl, `/follow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: cleanRelatedPath(rawPath), method, body: body ?? {} }),
      });
      setActionMsg(`Ação enviada com sucesso`);
      return result;
    } catch (e: any) {
      setActionErr(e?.message ?? 'Falha ao executar ação');
      return null;
    }
  }

  function isPaged(d: any) { return d && typeof d === 'object' && Array.isArray(d.results); }
  function isText(d: any) { return d && typeof d === 'object' && typeof d.text === 'string'; }
  function isResourceObject(d: any) { return d && typeof d === 'object' && ('id' in d) && (('type' in d) || ('url' in d)); }

  function KeyValue({ label, value }: { label: string; value: any }) {
    return (
      <Stack direction="row" spacing={2}>
        <Box sx={{ minWidth: 220 }}><Typography variant="subtitle2">{label}</Typography></Box>
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{String(value)}</Typography>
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

  function renderChildData(child: string, d: any) {
    // Cancel
    if (child === 'cancel' && d && typeof d === 'object') {
      const can = d.can_cancel !== false;
      return (
        <Stack spacing={2}>
          <Stack direction="row" spacing={1}>
            <Chip label={`can_cancel: ${String(!!can)}`} color={can ? 'success' : 'default'} size="small" />
          </Stack>
          <Button
            variant="contained"
            color="warning"
            disabled={!can}
            onClick={async () => { await postAction(related.cancel); }}
          >
            Cancelar Job
          </Button>
          <CodeSnippet text={JSON.stringify(d, null, 2)} language="json" showCopyButton />
        </Stack>
      );
    }

    // Relaunch
    if (child === 'relaunch' && d && typeof d === 'object') {
      return (
        <Stack spacing={2}>
          <Typography variant="body2">Relançar este job com as mesmas opções.</Typography>
          <Button
            variant="contained"
            onClick={async () => { await postAction(related.relaunch); }}
          >
            Relançar
          </Button>
          <CodeSnippet text={JSON.stringify(d, null, 2)} language="json" showCopyButton />
        </Stack>
      );
    }

    // Create Schedule
    if (child === 'create_schedule' && d && typeof d === 'object') {
      const can = d.can_schedule !== false;
      return (
        <Stack spacing={2}>
          <Stack direction="row" spacing={1}>
            <Chip label={`can_schedule: ${String(!!can)}`} color={can ? 'success' : 'default'} size="small" />
          </Stack>
          <Typography variant="body2">Prompts:</Typography>
          <CodeSnippet text={JSON.stringify(d.prompts ?? {}, null, 2)} language="json" showCopyButton />
          {related.job_template ? (
            <Button variant="outlined" disabled={!can}
              onClick={() => setScheduleDialog({ open: true, path: related.job_template.replace(/\/+$/, '') + '/schedules/' })}>
              Criar agendamento simples (exemplo)
            </Button>
          ) : null}
        </Stack>
      );
    }

    // STDOUT (texto)
    if (child === 'stdout') {
      if (isText(d)) return <CodeSnippet text={d.text} language="bash" showCopyButton />;
      return <CodeSnippet text={JSON.stringify(d ?? {}, null, 2)} language="json" showCopyButton />;
    }

    // === Activity Stream (layout custom) ===
    if (child === 'activity_stream') {
      const rows = (isPaged(d) ? d.results : Array.isArray(d) ? d : [d]).map((ev: any) => ({
        id: ev.id,
        type: ev.object1 || ev.object_type || ev.type || '',
        timestamp: ev.timestamp ? fmtDate(ev.timestamp) :
                   ev.created ? fmtDate(ev.created) :
                   ev.modified ? fmtDate(ev.modified) : '',
        operation: ev.operation || '',
        changes: summarizeChanges(ev.changes),
        object1: ev.object1 ?? '',
        object2: ev.object2 ?? '',
        object_association: ev.object_association ?? '',
      }));

      return (
        <Table
          title=""
          options={{ paging: true, pageSize: 8, search: false, toolbar: false }}
          columns={[
            { title: 'ID', field: 'id', width: '80px' },
            { title: 'Type', field: 'type' },
            { title: 'Timestamp', field: 'timestamp' },
            { title: 'Operation', field: 'operation' },
            {
              title: 'Changes',
              field: 'changes',
              render: (row: any) => (
                <Box sx={{ whiteSpace: 'pre-wrap', fontFamily: 'monospace', maxWidth: 420 }}>
                  {row.changes}
                </Box>
              ),
            },
            { title: 'Object1', field: 'object1' },
            { title: 'Object2', field: 'object2' },
            { title: 'Object Association', field: 'object_association' },
          ]}
          data={rows}
        />
      );
    }

    // Demais formatos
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
          <>
            {relatedKeys.length === 0 ? (
              <Typography variant="body2">Sem relacionamentos conhecidos.</Typography>
            ) : (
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
                            st?.data ? renderChildData(child, st.data) :
                              <Button variant="outlined" onClick={() => loadChild(child)}>Carregar</Button>}
                      </AccordionDetails>
                    </Accordion>
                  );
                })}
              </Box>
            )}
          </>
        )}

        {tab === 2 && (<pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(item, null, 2)}</pre>)}
      </Box>

      {/* Dialog simples para criar um schedule de exemplo */}
      <Dialog open={scheduleDialog.open} onClose={() => setScheduleDialog({ open: false })} fullWidth maxWidth="sm">
        <DialogTitle>Novo agendamento (exemplo)</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 1 }}>
            Este exemplo cria um agendamento diário às 09:00 (UTC) para o Job Template.
          </Typography>
          <CodeSnippet
            language="json"
            text={JSON.stringify({
              name: 'Daily 09:00',
              rrule: 'DTSTART:20250101T090000Z RRULE:FREQ=DAILY;INTERVAL=1',
              enabled: true,
            }, null, 2)}
            showCopyButton
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setScheduleDialog({ open: false })}>Fechar</Button>
          <Button
            variant="contained"
            onClick={async () => {
              if (!scheduleDialog.path) return;
              await postAction(scheduleDialog.path, {
                name: 'Daily 09:00',
                rrule: 'DTSTART:20250101T090000Z RRULE:FREQ=DAILY;INTERVAL=1',
                enabled: true,
              }, 'POST');
              setScheduleDialog({ open: false });
            }}
          >
            Criar
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

/* ==================== MÉTRICAS – UI ==================== */
type PromMetric = {
  name: string;
  help?: string;
  type?: string;
  samples: { labels: Record<string,string>; value: number; ts?: number }[];
};

function StatCard({ title, value, help }: { title: string; value?: number|string; help?: string }) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="subtitle2" color="text.secondary">{title}</Typography>
        <Typography variant="h5" sx={{ mt: .5 }}>{value ?? '—'}</Typography>
        {help ? <Typography variant="caption" color="text.secondary">{help}</Typography> : null}
      </CardContent>
    </Card>
  );
}

function pickFirstMetric(metrics: PromMetric[], candidates: string[]): PromMetric | undefined {
  const set = new Set(metrics.map(m => m.name));
  for (const c of candidates) if (set.has(c)) return metrics.find(m => m.name === c);
  return metrics.find(m => candidates.some(cc => m.name.includes(cc)));
}

function MetricsTab({ baseUrl }: { baseUrl: string }) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string|null>(null);
  const [metrics, setMetrics] = React.useState<PromMetric[]>([]);
  const [filter, setFilter] = React.useState('');
  const [selected, setSelected] = React.useState<PromMetric | null>(null);

  React.useEffect(() => { (async () => {
    try {
      setLoading(true); setError(null);
      const data = await fetchJson(baseUrl, '/metrics');
      setMetrics((data?.metrics ?? []) as PromMetric[]);
    } catch (e:any) {
      setError(e?.message ?? 'Falha ao carregar métricas');
    } finally {
      setLoading(false);
    }
  })(); }, [baseUrl]);

  const totals = React.useMemo(() => {
    const names = (keys: string[]) => pickFirstMetric(metrics, keys);
    return {
      organizations: names(['awx_organizations_total','aap_organizations_total']),
      users:         names(['awx_users_total','aap_users_total']),
      teams:         names(['awx_teams_total','aap_teams_total']),
      inventories:   names(['awx_inventories_total','aap_inventories_total']),
      projects:      names(['awx_projects_total','aap_projects_total']),
      job_templates: names(['awx_job_templates_total','aap_job_templates_total']),
      hosts:         names(['awx_hosts_total','aap_hosts_total']),
    };
  }, [metrics]);

  const kpis = React.useMemo(() => {
    const status = metrics.find(m => m.name === 'awx_status_total');
    const sum = (s: string) =>
      status?.samples?.filter(x => x.labels.status === s).reduce((a,b)=>a+b.value,0) ?? 0;
    const ok = sum('successful');
    const fail = sum('failed') + sum('error') + sum('canceled');
    const total = ok + fail;
    const successRate = total > 0 ? Math.round((ok / total) * 100) : undefined;

    const running = metrics.find(m => m.name === 'awx_running_jobs_total')?.samples?.[0]?.value;
    const pending = metrics.find(m => m.name === 'awx_pending_jobs_total')?.samples?.[0]?.value;
    return { successRate, running, pending };
  }, [metrics]);

  const instRows = React.useMemo(() => {
    const cap = metrics.find(m => m.name === 'awx_instance_capacity')?.samples ?? [];
    const cons = metrics.find(m => m.name === 'awx_instance_consumed_capacity')?.samples ?? [];
    const rem  = metrics.find(m => m.name === 'awx_instance_remaining_capacity')?.samples ?? [];
    const byKey = (s: {labels:Record<string,string>,value:number}[]) =>
      Object.fromEntries(s.map(x => {
        const key = x.labels.hostname || x.labels.node || x.labels.instance_uuid;
        return [key, x];
      }));
    const cMap = byKey(cap), uMap = byKey(cons), rMap = byKey(rem);
    const keys = Array.from(new Set([...Object.keys(cMap), ...Object.keys(uMap), ...Object.keys(rMap)]));
    return keys.map(k => {
      const c = cMap[k], u = uMap[k], r = rMap[k];
      const hostname = (c?.labels.hostname) || (u?.labels.hostname) || (r?.labels.hostname) || k;
      const uuid = (c?.labels.instance_uuid) || (u?.labels.instance_uuid) || (r?.labels.instance_uuid) || '-';
      const node_type = (c?.labels.node_type) || (u?.labels.node_type) || (r?.labels.node_type) || '-';
      const capacity = c?.value ?? 0;
      const consumed = u?.value ?? (capacity && r ? capacity - r.value : 0);
      const remaining = r?.value ?? Math.max(capacity - consumed, 0);
      const usedPct = capacity ? Math.min(100, Math.round((consumed / capacity) * 100)) : 0;
      return { node: hostname, instance_uuid: uuid, node_type, capacity, consumed, remaining, usedPct };
    }).sort((a,b)=>a.node.localeCompare(b.node));
  }, [metrics]);

  const listFiltered = React.useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return metrics;
    return metrics.filter(m => m.name.toLowerCase().includes(f));
  }, [metrics, filter]);

  return (
    <Box>
      {loading ? <Progress/> : error ? <Alert severity="error">{error}</Alert> : (
        <>
          <Typography variant="h6" sx={{ mb: 1 }}>Highlights</Typography>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Organizations" value={totals.organizations?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Users" value={totals.users?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Teams" value={totals.teams?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Inventories" value={totals.inventories?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Projects" value={totals.projects?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Job Templates" value={totals.job_templates?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Hosts" value={totals.hosts?.samples?.[0]?.value} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Success rate (%)" value={kpis.successRate ?? '—'} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Running jobs" value={kpis.running ?? '—'} /></Grid>
            <Grid item xs={12} sm={6} md={3}><StatCard title="Pending jobs" value={kpis.pending ?? '—'} /></Grid>
          </Grid>

          {instRows.length ? (
            <Box sx={{ mb: 3 }}>
              <Typography variant="h6" sx={{ mb: 1 }}>Instance Capacity</Typography>
              <Table
                title=""
                options={{
                  paging: false, search: false, toolbar: false,
                  rowStyle: (rowData: any) => {
                    const p = rowData.usedPct ?? 0;
                    if (p >= 90) return { backgroundColor: 'rgba(244, 67, 54, 0.12)' };
                    if (p >= 80) return { backgroundColor: 'rgba(255, 152, 0, 0.12)' };
                    return {};
                  },
                }}
                columns={[
                  { title: 'Node', field: 'node' },
                  { title: 'Instance UUID', field: 'instance_uuid' },
                  { title: 'Node Type', field: 'node_type' },
                  { title: 'Capacity', field: 'capacity' },
                  { title: 'Consumed', field: 'consumed' },
                  { title: 'Remaining', field: 'remaining' },
                  { title: 'Used %', field: 'usedPct' },
                ]}
                data={instRows}
              />
            </Box>
          ) : null}

          <Typography variant="h6" sx={{ mb: 1 }}>Metrics Explorer</Typography>
          <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
            <TextField size="small" label="filtrar por nome" value={filter} onChange={e=>setFilter(e.target.value)} />
            <Button variant="outlined" href={`${baseUrl}/metrics/raw`} target="_blank" rel="noreferrer">Ver texto bruto</Button>
          </Stack>
          <Grid container spacing={2}>
            <Grid item xs={12} md={5}>
              <Paper variant="outlined" sx={{ p: 1 }}>
                <Table
                  title=""
                  options={{ paging: true, pageSize: 10, search: false, toolbar: false }}
                  columns={[{ title: 'Name', field: 'name' }, { title: 'Type', field: 'type' }, { title: 'Samples', field: 'samplesCount' }]}
                  data={listFiltered.map(m => ({ name: m.name, type: m.type ?? '-', samplesCount: m.samples.length }))}
                  actions={[{
                    icon: () => <VisibilityIcon />,
                    tooltip: 'Ver amostras',
                    onClick: (_e, row) => {
                      const m = metrics.find(x => x.name === (row as any).name) ?? null;
                      setSelected(m);
                    },
                  }]}
                />
              </Paper>
            </Grid>
            <Grid item xs={12} md={7}>
              <Paper variant="outlined" sx={{ p: 2, minHeight: 280 }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>
                  {selected ? `${selected.name} ${selected.type ? `(${selected.type})` : ''}` : 'Selecione uma métrica à esquerda'}
                </Typography>
                {!selected ? null : (
                  <Table
                    title=""
                    options={{ paging: true, pageSize: 8, search: false, toolbar: false }}
                    columns={[
                      ...Array.from(new Set(selected.samples.flatMap(s => Object.keys(s.labels)))).map(k => ({ title: k, field: k })),
                      { title: 'value', field: 'value' },
                      { title: 'ts', field: 'ts' },
                    ]}
                    data={selected.samples.map(s => ({
                      ...s.labels, value: s.value, ts: s.ts ? fmtDate(new Date(s.ts).toISOString()) : '',
                    }))}
                  />
                )}
              </Paper>
            </Grid>
          </Grid>
        </>
      )}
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
            <Tab label="Jobs" />
            <Tab label="Job Templates" />
            <Tab label="Inventories" />
            <Tab label="Explorer" />
            <Tab label="Metrics" />
          </Tabs>
          <Box>
            <Tooltip title="Atualizar">
              <IconButton onClick={() => (tab === 3 ? loadExplorer() : loadData())}><RefreshIcon /></IconButton>
            </Tooltip>
          </Box>
        </Box>

        {tab === 0 && (
          loading ? <Progress /> : error ? <Alert severity="error">{error}</Alert> : (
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
          )
        )}

        {tab === 1 && (
          loading ? <Progress /> : error ? <Alert severity="error">{error}</Alert> : (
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
          )
        )}

        {tab === 2 && (
          loading ? <Progress /> : error ? <Alert severity="error">{error}</Alert> : (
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
          )
        )}

        {tab === 3 && (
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

        {tab === 4 && <MetricsTab baseUrl={aapBase}/>}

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
