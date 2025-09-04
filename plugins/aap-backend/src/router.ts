// plugins/aap-backend/src/router.ts
import express from 'express';
import Router from 'express-promise-router';
import https from 'https';
import fetch from 'node-fetch';
import { LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';

type Deps = {
  logger: LoggerService;
  config: Config;
};

function normalize(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

// ✅ Whitelist de recursos do AAP que permitiremos no Explorer
// (adicione aqui quando quiser suportar mais endpoints)
const RESOURCES: Record<string, string> = {
  // básicos já usados no plugin
  jobs: 'api/v2/jobs/',
  job_templates: 'api/v2/job_templates/',
  inventories: 'api/v2/inventories/',

  // comuns do AAP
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

  // leitura geral
  config: 'api/v2/config/',
  settings: 'api/v2/settings/',
  ping: 'api/v2/ping/',
};

export async function createRouter({ logger, config }: Deps): Promise<express.Router> {
  const router = Router();
  router.use(express.json());

  // Config do AAP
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

  // Health do plugin
  router.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // Ping do Controller
  router.get('/ping', async (_req, res) => {
    const r = await aapFetch(RESOURCES.ping);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // ====== Rotas específicas que já usávamos ======

  // Jobs
  router.get('/jobs', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`${RESOURCES.jobs}?page=${encodeURIComponent(page)}`);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Job Templates
  router.get('/job-templates', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`${RESOURCES.job_templates}?page=${encodeURIComponent(page)}`);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Launch
  router.post('/job-templates/:id/launch', async (req, res) => {
    const id = req.params.id;
    const payload = req.body ?? {};
    const r = await aapFetch(`${RESOURCES.job_templates}${encodeURIComponent(id)}/launch/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Inventories
  router.get('/inventories', async (_req, res) => {
    const r = await aapFetch(RESOURCES.inventories);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // ====== Explorer genérico e seguro (whitelist) ======

  // Lista
  router.get('/resource/:name', async (req, res) => {
    const name = String(req.params.name);
    const basePath = RESOURCES[name];
    if (!basePath) {
      return res.status(400).json({ error: `Unsupported resource: ${name}` });
    }

    // Repassa query string (page, page_size, search, ordering, etc)
    const searchParams = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (Array.isArray(v)) v.forEach(x => searchParams.append(k, String(x)));
      else if (v !== undefined) searchParams.set(k, String(v));
    }
    const qs = searchParams.toString();
    const path = `${basePath}${qs ? `?${qs}` : ''}`;

    const r = await aapFetch(path);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Detalhe
  router.get('/resource/:name/:id', async (req, res) => {
    const name = String(req.params.name);
    const id = String(req.params.id);
    const basePath = RESOURCES[name];
    if (!basePath) {
      return res.status(400).json({ error: `Unsupported resource: ${name}` });
    }
    const r = await aapFetch(`${basePath}${encodeURIComponent(id)}/`);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  return router;
}
