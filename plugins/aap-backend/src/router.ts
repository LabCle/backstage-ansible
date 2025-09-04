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

export async function createRouter({ logger, config }: Deps): Promise<express.Router> {
  const router = Router();
  router.use(express.json());

  // ⚠️ Sem qualquer validação de credencial para facilitar smoke tests
  // (se quiser endurecer depois, a gente reintroduz o httpAuth aqui)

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
    const r = await aapFetch('api/v2/ping/');
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Jobs
  router.get('/jobs', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`api/v2/jobs/?page=${encodeURIComponent(page)}`);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Job Templates
  router.get('/job-templates', async (req, res) => {
    const page = String(req.query.page ?? '1');
    const r = await aapFetch(`api/v2/job_templates/?page=${encodeURIComponent(page)}`);
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Launch
  router.post('/job-templates/:id/launch', async (req, res) => {
    const id = req.params.id;
    const payload = req.body ?? {};
    const r = await aapFetch(`api/v2/job_templates/${encodeURIComponent(id)}/launch/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  // Inventories
  router.get('/inventories', async (_req, res) => {
    const r = await aapFetch('api/v2/inventories/');
    const body = await r.json().catch(() => ({}));
    res.status(r.status).json(body);
  });

  return router;
}
