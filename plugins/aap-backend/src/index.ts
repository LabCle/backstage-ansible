// plugins/aap-backend/src/index.ts
import { createBackendPlugin, coreServices } from '@backstage/backend-plugin-api';
import { createRouter } from './router';

export default createBackendPlugin({
  pluginId: 'aap',
  register(env) {
    env.registerInit({
      deps: {
        http: coreServices.httpRouter,
        logger: coreServices.logger,
        config: coreServices.rootConfig,
      },
      async init({ http, logger, config }) {
        http.use(await createRouter({ logger, config }));
        logger.info('aap-backend registrado em /api/aap (sem auth para smoke test)');
      },
    });
  },
});
