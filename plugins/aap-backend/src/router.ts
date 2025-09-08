import express from 'express';
import Router from 'express-promise-router';
import https from 'https';
import fetch from 'node-fetch';
import { LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';

type Deps = { logger: LoggerService; config: Config };

function normalize(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

/** Mapa de recursos raiz do AAP Controller */
const RESOURCES: Record<string, string> = {
  jobs: 'api/v2/jobs/',
  job_templates: 'api/v2/job_templates/',
  inventories: 'api/v2/inventories/',
  hosts: 'api/v2/hosts/',
  projects: 'api/v2/projects/',
  organizations: 'api/v2/organizations/',
  users: 'api/v2/users/',
  credentials: 'api/v2/credentials/',
  schedules: 'api/v2/schedules/',
  workflow_jobs: 'api/v2/workflow_jobs/',
  workflow_job_templates: 'api/v2/workflow_job_templates/',
  applications: 'api/v2/applications/',
  tokens: 'api/v2/tokens/',
  instance_groups: 'api/v2/instance_groups/',
  instances: 'api/v2/instances/',
  config: 'api/v2/config/',
  settings: 'api/v2/settings/',
  ping: 'api/v2/ping/',
  metrics: 'api/v2/metrics/',
};

/** Sub-recursos (children) por tipo */
const CHILDREN: Record<string, Record<string, string>> = {
  inventories: {
    hosts: 'api/v2/inventories/{id}/hosts/',
    groups: 'api/v2/inventories/{id}/groups/',
    variable_data: 'api/v2/inventories/{id}/variable_data/',
    job_templates: 'api/v2/inventories/{id}/job_templates/',
  },
  projects: {
    updates: 'api/v2/projects/{id}/project_updates/',
    playbooks: 'api/v2/projects/{id}/playbooks/',
    schedules: 'api/v2/projects/{id}/schedules/',
  },
  job_templates: {
    jobs: 'api/v2/job_templates/{id}/jobs/',
    schedules: 'api/v2/job_templates/{id}/schedules/',
    survey_spec: 'api/v2/job_templates/{id}/survey_spec/',
  },
  hosts: {
    groups: 'api/v2/hosts/{id}/groups/',
    variable_data: 'api/v2/hosts/{id}/variable_data/',
  },
  jobs: {
    project: 'api/v2/jobs/{id}/project/',
    organization: 'api/v2/jobs/{id}/organization/',
    inventory: 'api/v2/jobs/{id}/inventory/',
    unified_job_template: 'api/v2/jobs/{id}/unified_job_template/',
    credentials: 'api/v2/jobs/{id}/credentials/',
    execution_environment: 'api/v2/jobs/{id}/execution_environment/',
    job_events: 'api/v2/jobs/{id}/job_events/',
    job_host_summaries: 'api/v2/jobs/{id}/job_host_summaries/',
    activity_stream: 'api/v2/jobs/{id}/activity_stream/',
    notifications: 'api/v2/jobs/{id}/notifications/',
    create_schedule: 'api/v2/jobs/{id}/create_schedule/',
    job_template: 'api/v2/jobs/{id}/job_template/',
    cancel: 'api/v2/jobs/{id}/cancel/',
    relaunch: 'api/v2/jobs/{id}/relaunch/',
    stdout: 'api/v2/jobs/{id}/stdout/',
  },
};

/** Campos permitidos para order_by por recurso (sem o sinal '-') */
const ORDER_BY_WHITELIST: Record<string, string[]> = {
  jobs: ['id', 'created', 'modified', 'started', 'finished', 'status', 'name', 'elapsed', 'project', 'inventory'],
  workflow_jobs: ['id', 'created', 'modified', 'started', 'finished', 'status', 'name', 'elapsed'],
  job_templates: ['id', 'name', 'created', 'modified', 'project', 'inventory'],
  projects: ['id', 'name', 'created', 'modified'],
  inventories: ['id', 'name', 'created', 'modified'],
  hosts: ['id', 'name', 'created', 'modified'],
};

/** Monta a query string, removendo _ts e validando order_by por recurso */
function buildSearchParams(resourceName: string, queryObj: Record<string, unknown>): string {
  const sp = new URLSearchParams();

  for (const [rawK, v] of Object.entries(queryObj)) {
    const k = String(rawK);

    // 1) ignora chaves "de sistema"/cache buster
    if (k === '_ts' || k === '_') continue;

    // 2) valida 'order_by'
    if (k === 'order_by') {
      if (typeof v !== 'string') continue;
      const field = v.startsWith('-') ? v.slice(1) : v;
      const allow = ORDER_BY_WHITELIST[resourceName];
      if (allow && allow.includes(field)) {
        sp.set('order_by', v);
      }
      // se não estiver na whitelist, simplesmente ignora
      continue;
    }

    // 3) adiciona os demais como vieram
    if (Array.isArray(v)) {
      v.forEach(x => sp.append(k, String(x)));
    } else if (v !== undefined && v !== null) {
      sp.set(k, String(v));
    }
  }

  return sp.toString();
}

export async function createRouter({ logger, config }: Deps): Promise<express.Router> {
  const router = Router();
  router.use(express.json());

  const controllerUrl = normalize(config.getString('aap.controllerUrl'));
  const token =
    config.getOptionalString('aap.controllerToken') ??
    process.env.AAP_CONTROLLER_TOKEN ??
    '';
  const rejectUnauthorized =
    config.getOptionalBoolean('aap.tls.rejectUnauthorized') ?? true;

  // Suporte a fallback Basic Auth para /metrics (quando o Bearer não serve)
  const username = config.getOptionalString('aap.username') ?? process.env.AAP_USERNAME ?? '';
  const password = config.getOptionalString('aap.password') ?? process.env.AAP_PASSWORD ?? '';
  const basicAuthHeader =
    username && password ? 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64') : undefined;

  if (!token) {
    logger.warn('AAP token não configurado (aap.controllerToken ou env AAP_CONTROLLER_TOKEN).');
  }

  const httpsAgent = new https.Agent({ rejectUnauthorized });

  async function aapFetch(path: string, init?: any) {
    const url = path.startsWith('http') ? path : `${controllerUrl}${path.replace(/^\/+/, '')}`;
    const res = await fetch(url, {
      agent: httpsAgent,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
      ...init,
    });
    return res;
  }

  // ---------- Debug ----------
  router.get('/whoami', async (_req, res) => {
    const r = await aapFetch('api/v2/me/');
    const body = await r.text().catch(() => '');
    const ct = r.headers.get('content-type') ?? '';
    res.status(r.status).type(ct || 'application/json').send(body);
  });

  // ---------- Básicos ----------
  router.get('/health', (_req, res) => res.json({ status: 'ok' }));

  router.get('/ping', async (_req, res) => {
    const r = await aapFetch(RESOURCES.ping);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  // Atalhos úteis
  router.get('/jobs', async (req, res) => {
    const q = buildSearchParams('jobs', req.query as any);
    const r = await aapFetch(`${RESOURCES.jobs}${q ? `?${q}` : ''}`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.get('/job-templates', async (req, res) => {
    const q = buildSearchParams('job_templates', req.query as any);
    const r = await aapFetch(`${RESOURCES.job_templates}${q ? `?${q}` : ''}`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.post('/job-templates/:id/launch', async (req, res) => {
    const id = req.params.id;
    const r = await aapFetch(`${RESOURCES.job_templates}${encodeURIComponent(id)}/launch/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body ?? {}),
    });
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.get('/inventories', async (req, res) => {
    const q = buildSearchParams('inventories', req.query as any);
    const r = await aapFetch(`${RESOURCES.inventories}${q ? `?${q}` : ''}`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  // ---------- Explorer genérico ----------
  router.get('/resource/:name', async (req, res) => {
    const name = String(req.params.name);
    const basePath = RESOURCES[name];
    if (!basePath) return res.status(400).json({ error: `Unsupported resource: ${name}` });

    const q = buildSearchParams(name, req.query as any);
    const r = await aapFetch(`${basePath}${q ? `?${q}` : ''}`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.get('/resource/:name/:id', async (req, res) => {
    const name = String(req.params.name);
    const id = String(req.params.id);
    const basePath = RESOURCES[name];
    if (!basePath) return res.status(400).json({ error: `Unsupported resource: ${name}` });

    const r = await aapFetch(`${basePath}${encodeURIComponent(id)}/`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.get('/resource/:name/:id/:child', async (req, res) => {
    const name = String(req.params.name);
    const id = String(req.params.id);
    const child = String(req.params.child);

    const tpl = CHILDREN[name]?.[child];
    if (!tpl) return res.status(400).json({ error: `Unsupported child: ${name}/${child}` });

    const q = buildSearchParams(name, req.query as any);
    let path = tpl.replace('{id}', encodeURIComponent(id)) + (q ? `?${q}` : '');

    // stdout: forçar texto
    if (/\/stdout\/?$/.test(path) && !/[?&]format=/.test(path)) {
      path += (path.includes('?') ? '&' : '?') + 'format=txt';
    }

    const r = await aapFetch(path);
    const contentType = r.headers.get('content-type') ?? '';
    let body: any;
    try {
      if (contentType.includes('application/json') || contentType.includes('text/json')) body = await r.json();
      else body = { text: await r.text() };
    } catch {
      body = {};
    }
    res.status(r.status).json(body ?? {});
  });

  // ---------- Follow GET/POST (segue qualquer related api/v2/...) ----------
  function sanitizeFollowPath(raw: string): string {
    // tira host se vier absoluto e garante que começa com /api/v2
    const rel = raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
    if (!/^api\/v2\/.+/i.test(rel)) {
      throw new Error('Invalid or unsupported follow path');
    }
    let path = '/' + rel;
    // stdout: texto
    if (/\/stdout\/?$/.test(path) && !/[?&]format=/.test(path)) {
      path += (path.includes('?') ? '&' : '?') + 'format=txt';
    }
    return path;
  }

  async function doFollow(path: string, init?: RequestInit) {
    const full = new URL(path, controllerUrl).toString();
    const headers = {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    };
    return fetch(full, { agent: httpsAgent, headers, ...init });
  }

  router.get('/follow', async (req, res) => {
    try {
      const raw = String(req.query.path || '');
      const path = sanitizeFollowPath(raw);
      const r = await doFollow(path);
      const ct = r.headers.get('content-type') ?? '';
      let body: any;
      try {
        if (ct.includes('application/json') || ct.includes('text/json')) body = await r.json();
        else body = { text: await r.text() };
      } catch {
        body = {};
      }
      res.status(r.status).json(body ?? {});
    } catch (e: any) {
      res.status(400).json({ error: e?.message ?? 'Invalid follow path' });
    }
  });

  router.post('/follow', async (req, res) => {
    try {
      const raw = String(req.body?.path || '');
      const method = String(req.body?.method || 'POST').toUpperCase();
      const bodyObj = req.body?.body ?? {};
      const path = sanitizeFollowPath(raw);

      const r = await doFollow(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: (method === 'GET' || method === 'HEAD') ? undefined : JSON.stringify(bodyObj),
      });
      const ct = r.headers.get('content-type') ?? '';
      let body: any;
      try {
        if (ct.includes('application/json') || ct.includes('text/json')) body = await r.json();
        else body = { text: await r.text() };
      } catch {
        body = {};
      }
      res.status(r.status).json(body ?? {});
    } catch (e: any) {
      res.status(400).json({ error: e?.message ?? 'Invalid follow path' });
    }
  });

  // ---------- Métricas ----------
  function parsePrometheusText(text: string) {
    type Sample = { labels: Record<string, string>; value: number; ts?: number };
    type Metric = { name: string; help?: string; type?: string; samples: Sample[] };
    const metrics: Record<string, Metric> = {};
    const help: Record<string, string> = {};
    const type: Record<string, string> = {};
    const lines = text.split(/\r?\n/);
    const reSample = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+([-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)(?:\s+(\d+))?$/;

    function parseLabels(s: string): Record<string, string> {
      const out: Record<string, string> = {};
      if (!s) return out;
      const inner = s.slice(1, -1);
      let i = 0, cur = '', inQ = false, esc = false;
      const parts: string[] = [];
      while (i < inner.length) {
        const ch = inner[i++];
        if (esc) { cur += ch; esc = false; continue; }
        if (ch === '"') { cur += ch; inQ = !inQ; continue; }
        if (ch === '\\') { cur += ch; esc = true; continue; }
        if (ch === ',' && !inQ) { parts.push(cur); cur = ''; continue; }
        cur += ch;
      }
      if (cur) parts.push(cur);
      for (const p of parts) {
        const m = p.match(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"(.*)"\s*$/);
        if (m) {
          const val = m[2].replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
          out[m[1]] = val;
        }
      }
      return out;
    }

    for (const line of lines) {
      if (!line || line.startsWith('# HELP')) {
        const m = line.match(/^#\s+HELP\s+([a-zA-Z_:][a-zA-Z0-9_:]*)\s+(.+)$/);
        if (m) help[m[1]] = m[2];
        continue;
      }
      if (line.startsWith('# TYPE')) {
        const m = line.match(/^#\s+TYPE\s+([a-zA-Z_:][a-zA-Z0-9_:]*)\s+([a-zA-Z_]+)$/);
        if (m) type[m[1]] = m[2];
        continue;
      }
      const sm = line.match(reSample);
      if (!sm) continue;
      const name = sm[1];
      const labels = parseLabels(sm[2] ?? '');
      const value = Number(sm[3]);
      const ts = sm[4] ? Number(sm[4]) : undefined;

      if (!metrics[name]) metrics[name] = { name, help: help[name], type: type[name], samples: [] };
      metrics[name].samples.push({ labels, value, ts });
    }

    return Object.values(metrics);
  }

  async function fetchMetricsWithFallback() {
    let r = await aapFetch(RESOURCES.metrics, {
      headers: { Accept: 'text/plain; version=0.0.4' },
    });
    if (r.status === 401) {
      r = await aapFetch(RESOURCES.metrics); // sem Accept
    }
    if (r.status === 401 && basicAuthHeader) {
      r = await fetch(`${controllerUrl}${RESOURCES.metrics}`, {
        agent: httpsAgent,
        headers: { Authorization: basicAuthHeader, Accept: 'text/plain; version=0.0.4' },
      });
    }
    return r;
  }

  router.get('/metrics/raw', async (_req, res) => {
    const r = await fetchMetricsWithFallback();
    const txt = await r.text().catch(() => '');
    res.setHeader('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(r.status).send(txt);
  });

  router.get('/metrics', async (_req, res) => {
    const r = await fetchMetricsWithFallback();
    const txt = await r.text().catch(() => '');
    const parsed = parsePrometheusText(txt);
    res.status(r.status).json({ metrics: parsed });
  });

  // ---------- (Opcional) Summary por projeto (nome ou id) ----------
  router.get('/entity/summary', async (req, res) => {
    try {
      const projectInput = String(req.query.project ?? '').trim();
      if (!projectInput) return res.status(400).json({ error: 'Missing project (name or id)' });

      // resolve ID do projeto
      let projectId: number | null = null;
      if (/^\d+$/.test(projectInput)) {
        projectId = Number(projectInput);
      } else {
        const q = new URLSearchParams({ name__exact: projectInput, page_size: '2' }).toString();
        const pr = await aapFetch(`${RESOURCES.projects}?${q}`);
        const pj = await pr.json().catch(() => ({}));
        projectId = pj?.results?.[0]?.id ?? null;
      }
      if (!projectId) return res.status(404).json({ error: 'Project not found' });

      // busca agregada
      const [jobsR, jtsR] = await Promise.all([
        aapFetch(`${RESOURCES.jobs}?${new URLSearchParams({
          project: String(projectId),
          page_size: '50',
          order_by: '-finished',
        }).toString()}`),
        aapFetch(`${RESOURCES.job_templates}?${new URLSearchParams({
          project: String(projectId),
          page_size: '100',
        }).toString()}`),
      ]);

      const jobs = await jobsR.json().catch(() => ({}));
      const jts = await jtsR.json().catch(() => ({}));

      res.json({
        project: projectId,
        counts: {
          jobs: jobs?.count ?? (Array.isArray(jobs?.results) ? jobs.results.length : 0),
          job_templates: jts?.count ?? (Array.isArray(jts?.results) ? jts.results.length : 0),
        },
        jobs: jobs?.results ?? [],
        job_templates: jts?.results ?? [],
      });
    } catch (e: any) {
      res.status(500).json({ error: e?.message ?? 'summary failed' });
    }
  });

  return router;
}
