import { createDevApp } from '@backstage/dev-utils';
import { aapPlugin, AapPage } from '../src/plugin';

createDevApp()
  .registerPlugin(aapPlugin)
  .addPage({
    element: <AapPage />,
    title: 'Root Page',
    path: '/aap',
  })
  .render();
