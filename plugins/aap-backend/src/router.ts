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

async function toJson(res: any) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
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

  const username =
    config.getOptionalString('aap.username') ?? process.env.AAP_USERNAME ?? '';
  const password =
    config.getOptionalString('aap.password') ?? process.env.AAP_PASSWORD ?? '';
  const basicAuthHeader =
    username && password ? 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64') : undefined;

  if (!token) {
    logger.warn('AAP token não configurado (aap.controllerToken ou env AAP_CONTROLLER_TOKEN).');
  }

  const httpsAgent = new https.Agent({ rejectUnauthorized });

  async function aapFetch(path: string, init?: any) {
    const url = path.startsWith('http')
      ? path
      : `${controllerUrl}${path.replace(/^\/+/, '')}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    };
    return fetch(url, { agent: httpsAgent as any, headers, ...init });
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
    res.status(r.status).json(await toJson(r));
  });

  router.get('/jobs', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`${RESOURCES.jobs}?page=${encodeURIComponent(page)}`);
    res.status(r.status).json(await toJson(r));
  });

  router.get('/job-templates', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`${RESOURCES.job_templates}?page=${encodeURIComponent(page)}`);
    res.status(r.status).json(await toJson(r));
  });

  router.post('/job-templates/:id/launch', async (req, res) => {
    const id = req.params.id;
    const r = await aapFetch(`${RESOURCES.job_templates}${encodeURIComponent(id)}/launch/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body ?? {}),
    });
    res.status(r.status).json(await toJson(r));
  });

  router.get('/inventories', async (_req, res) => {
    const r = await aapFetch(RESOURCES.inventories);
    res.status(r.status).json(await toJson(r));
  });

  // ---------- Explorer genérico ----------
  router.get('/resource/:name', async (req, res) => {
    const name = String(req.params.name);
    const basePath = RESOURCES[name];
    if (!basePath) return res.status(400).json({ error: `Unsupported resource: ${name}` });

    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (Array.isArray(v)) v.forEach(x => sp.append(k, String(x)));
      else if (v !== undefined) sp.set(k, String(v));
    }
    const r = await aapFetch(`${basePath}${sp.toString() ? `?${sp.toString()}` : ''}`);
    res.status(r.status).json(await toJson(r));
  });

  router.get('/resource/:name/:id', async (req, res) => {
    const name = String(req.params.name);
    const id = String(req.params.id);
    const basePath = RESOURCES[name];
    if (!basePath) return res.status(400).json({ error: `Unsupported resource: ${name}` });

    const r = await aapFetch(`${basePath}${encodeURIComponent(id)}/`);
    res.status(r.status).json(await toJson(r));
  });

  router.get('/resource/:name/:id/:child', async (req, res) => {
    const name = String(req.params.name);
    const id = String(req.params.id);
    const child = String(req.params.child);

    const tpl = CHILDREN[name]?.[child];
    if (!tpl) return res.status(400).json({ error: `Unsupported child: ${name}/${child}` });

    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (Array.isArray(v)) v.forEach(x => sp.append(k, String(x)));
      else if (v !== undefined) sp.set(k, String(v));
    }
    let path = tpl.replace('{id}', encodeURIComponent(id)) + (sp.toString() ? `?${sp.toString()}` : '');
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

  // ---------- Aggregator usado pela aba AAP ----------
  async function handleProjectSummary(req: express.Request, res: express.Response) {
    try {
      const projectName = String(req.query.project ?? '').trim();
      if (!projectName) {
        return res.status(400).json({ error: 'Missing query param "project"' });
      }

      // 1) Projeto por nome (exato)
      const projRes = await aapFetch(`${RESOURCES.projects}?name=${encodeURIComponent(projectName)}`);
      const projJson: any = await toJson(projRes);
      if (!projRes.ok || !projJson?.results?.length) {
        return res.status(404).json({ error: `Project "${projectName}" not found` });
      }
      const project = projJson.results[0];
      const projectId = project.id;

      // 2) Templates do projeto
      const tmplsRes = await aapFetch(`${RESOURCES.job_templates}?project=${encodeURIComponent(projectId)}&page_size=200`);
      const tmplsJson: any = await toJson(tmplsRes);
      const templates = tmplsJson?.results ?? [];

      // 3) Jobs recentes do projeto
      const jobsRes = await aapFetch(`${RESOURCES.jobs}?project=${encodeURIComponent(projectId)}&order_by=-finished&page_size=20`);
      const jobsJson: any = await toJson(jobsRes);
      const jobs = jobsJson?.results ?? [];

      // 4) Inventories referenciados nos templates
      const invIds = Array.from(new Set(templates.map((t: any) => t.inventory).filter(Boolean)));
      const inventories: any[] = [];
      for (const id of invIds) {
        const invRes = await aapFetch(`${RESOURCES.inventories}${encodeURIComponent(id)}/`);
        if (invRes.ok) inventories.push(await toJson(invRes));
      }

      res.json({ project, templates, jobs, inventories });
    } catch (e: any) {
      res.status(500).json({ error: 'Failed to build project summary', detail: String(e) });
    }
  }

  // Caminhos aceitos para o agregador:
  router.get('/project-summary', handleProjectSummary);
  router.get('/entity/summary', handleProjectSummary); // <- alias usado pela sua aba

  // ---------- Follow GET/POST ----------
  function sanitizeFollowPath(raw: string): string {
    const rel = raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
    if (!/^api\/v2\/.+/i.test(rel)) {
      throw new Error('Invalid or unsupported follow path');
    }
    let path = '/' + rel;
    if (/\/stdout\/?$/.test(path) && !/[?&]format=/.test(path)) {
      path += (path.includes('?') ? '&' : '?') + 'format=txt';
    }
    return path;
  }

  async function doFollow(path: string, init?: any) {
    const full = new URL(path, controllerUrl).toString();
    const headers = { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) };
    return fetch(full, { agent: httpsAgent as any, headers, ...init });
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
      } catch { body = {}; }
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
      } catch { body = {}; }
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
    let r = await aapFetch(RESOURCES.metrics, { headers: { Accept: 'text/plain; version=0.0.4' } });
    if (r.status === 401) r = await aapFetch(RESOURCES.metrics);
    if (r.status === 401 && basicAuthHeader) {
      r = await fetch(`${controllerUrl}${RESOURCES.metrics}`, {
        agent: httpsAgent as any,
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

  return router;
}
