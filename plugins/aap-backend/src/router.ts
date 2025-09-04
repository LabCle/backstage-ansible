// plugins/aap-backend/src/router.ts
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
    job_events: 'api/v2/jobs/{id}/job_events/',
    stdout: 'api/v2/jobs/{id}/stdout/',
  },
};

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

  if (!token) {
    logger.warn('AAP token não configurado (aap.controllerToken ou env AAP_CONTROLLER_TOKEN).');
  }

  const httpsAgent = new https.Agent({ rejectUnauthorized });

  async function aapFetch(path: string, init?: any) {
    const url = path.startsWith('http')
      ? path
      : `${controllerUrl}${path.replace(/^\/+/, '')}`;
    const res = await fetch(url, {
      agent: httpsAgent,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      ...init,
    });
    return res;
  }

  // health
  router.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // ping
  router.get('/ping', async (_req, res) => {
    const r = await aapFetch(RESOURCES.ping);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  // exemplos fixos
  router.get('/jobs', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`${RESOURCES.jobs}?page=${encodeURIComponent(page)}`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.get('/job-templates', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`${RESOURCES.job_templates}?page=${encodeURIComponent(page)}`);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.post('/job-templates/:id/launch', async (req, res) => {
    const id = req.params.id;
    const r = await aapFetch(`${RESOURCES.job_templates}${encodeURIComponent(id)}/launch/`, {
      method: 'POST',
      body: JSON.stringify(req.body ?? {}),
    });
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  router.get('/inventories', async (_req, res) => {
    const r = await aapFetch(RESOURCES.inventories);
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  // explorer: lista e detalhe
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

  // explorer: children conhecidos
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
    const path = tpl.replace('{id}', encodeURIComponent(id)) + (sp.toString() ? `?${sp.toString()}` : '');

    const r = await aapFetch(path);
    const contentType = r.headers.get('content-type') ?? '';
    let body: any;
    try {
      if (contentType.includes('application/json')) body = await r.json();
      else body = { text: await r.text() };
    } catch {
      body = {};
    }
    res.status(r.status).json(body ?? {});
  });

  // NOVO: seguir um link do AAP (por exemplo, related.inventory = "/api/v2/inventories/2/")
  // Segurança: só permite paths que começam com "api/v2/" (com ou sem barra inicial)
  router.get('/follow', async (req, res) => {
    const raw = String(req.query.path || '');
    const path = raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
    if (!/^api\/v2\/[a-z0-9_\/\-]+\/?$/i.test(path)) {
      return res.status(400).json({ error: 'Invalid or unsupported follow path' });
    }
    const r = await aapFetch(path);
    const contentType = r.headers.get('content-type') ?? '';
    let body: any;
    try {
      if (contentType.includes('application/json')) body = await r.json();
      else body = { text: await r.text() };
    } catch {
      body = {};
    }
    res.status(r.status).json(body ?? {});
  });

  // ação: SCM update de projeto
  router.post('/resource/projects/:id/update', async (req, res) => {
    const id = String(req.params.id);
    const r = await aapFetch(`api/v2/projects/${encodeURIComponent(id)}/update/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    res.status(r.status).json(await r.json().catch(() => ({})));
  });

  return router;
}
