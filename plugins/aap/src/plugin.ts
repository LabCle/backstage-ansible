// plugins/aap/src/plugin.ts
import {
  createPlugin,
  createRouteRef,
  createRoutableExtension,
} from '@backstage/core-plugin-api';

export const aapRouteRef = createRouteRef({ id: 'aap-root' });

export const aapPlugin = createPlugin({
  id: 'aap',
  routes: {
    root: aapRouteRef,
  },
});

export const AapPage = aapPlugin.provide(
  createRoutableExtension({
    name: 'AapPage',
    component: () => import('./components/AapPage').then(m => m.AapPage),
    mountPoint: aapRouteRef,
  }),
);
