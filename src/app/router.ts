import { createRouter, createWebHistory } from 'vue-router';
import PageWithSidebar from '@/app/layout/PageWithSidebar.vue';
import { Home } from '@/features/home';
import { Licenses, Settings } from '@/features/settings';
import { GraphView } from '@/features/graph';
import { Templates } from '@/features/templates';
import EditorHost from '@/app/EditorHost.vue';
import { Welcome } from '@/features/workspace';


export const router = createRouter({
  history: createWebHistory(),
  routes: [
    // Create or open a workspace. Outside the sidebar layout, since the sidebar
    // needs an active workspace.
    {
      path: '/welcome',
      component: Welcome
    },
    { 
      path: '/',
      component: PageWithSidebar,
      children: [
        {
          path: '',
          component: Home
        },
        {
          path: '/preferences',
          component: Settings
        },
        // yane's own license, and the third-party licenses: the same page with
        // different texts (see Licenses.vue).
        {
          path: '/preferences/license',
          component: Licenses,
          props: { kind: 'app' }
        },
        {
          path: '/preferences/licenses',
          component: Licenses,
          props: { kind: 'thirdParty' }
        },
        {
          path: '/graph',
          component: GraphView
        },
        {
          path: '/templates',
          component: Templates
        },
        {
          path: '/edit-file/:uuid',
          component: EditorHost,
          props: true
        }
      ]
    },
  ],
})
