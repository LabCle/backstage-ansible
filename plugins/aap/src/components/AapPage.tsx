// plugins/aap/src/components/AapPage.tsx
import React from 'react';
import {
  Content,
  Header,
  Page,
  Progress,
  Table,
} from '@backstage/core-components';
import {
  discoveryApiRef,
  useApi,
} from '@backstage/core-plugin-api';
import {
  Tabs,
  Tab,
  Box,
  IconButton,
  Tooltip,
  Snackbar,
  Alert,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';

type AapListResponse<T = any> = {
  count?: number;
  next?: string | null;
  previous?: string | null;
  results?: T[];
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
    <div role="tabpanel" hidden={value !== index} aria-labelledby={`aap-tab-${index}`}>
      {value === index && <Box sx={{ pt: 2 }}>{children}</Box>}
    </div>
  );
}

export const AapPage = () => {
  const discoveryApi = useApi(discoveryApiRef);
  const [tab, setTab] = React.useState(0);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [jobs, setJobs] = React.useState<any[]>([]);
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [inventories, setInventories] = React.useState<any[]>([]);

  const [snack, setSnack] = React.useState<{ open: boolean; msg: string; type: 'success' | 'error' }>({
    open: false,
    msg: '',
    type: 'success',
  });

  const closeSnack = () => setSnack(s => ({ ...s, open: false }));

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const base = await discoveryApi.getBaseUrl('aap'); // -> /api/aap

      const [jobsJson, tmplsJson, invJson] = await Promise.all([
        fetchJson(base, '/jobs') as Promise<AapListResponse>,
        fetchJson(base, '/job-templates') as Promise<AapListResponse>,
        fetchJson(base, '/inventories') as Promise<AapListResponse>,
      ]);

      setJobs(jobsJson?.results ?? []);
      setTemplates(tmplsJson?.results ?? []);
      setInventories(invJson?.results ?? []);
    } catch (e: any) {
      setError(e?.message ?? 'Erro ao carregar dados');
    } finally {
      setLoading(false);
    }
  }, [discoveryApi]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleLaunch(template: any) {
    try {
      const base = await discoveryApi.getBaseUrl('aap');
      // prompt simples para quick test; depois dá pra trocar por dialog bonitinha
      const extraVarsStr = window.prompt(
        `Enviar extra_vars em JSON? (opcional)\nExemplo: {"env":"lab"}`,
        '',
      );
      let body: any = {};
      if (extraVarsStr && extraVarsStr.trim()) {
        try {
          const parsed = JSON.parse(extraVarsStr);
          body = { extra_vars: parsed };
        } catch {
          setSnack({ open: true, msg: 'JSON inválido em extra_vars', type: 'error' });
          return;
        }
      }
      const res = await fetchJson(
        base,
        `/job-templates/${template.id}/launch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      const jobId = (res && (res.job || res.id)) ?? 'desconhecido';
      setSnack({ open: true, msg: `Launch enviado (job ${jobId})`, type: 'success' });
      // recarrega Jobs para aparecer o novo job
      loadData();
    } catch (e: any) {
      setSnack({ open: true, msg: e?.message ?? 'Falha ao lançar job', type: 'error' });
    }
  }

  return (
    <Page themeId="tool">
      <Header
        title="Ansible Automation Platform"
        subtitle="Controller API"
      />
      <Content>
        <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
          <Tabs
            value={tab}
            onChange={(_e, v) => setTab(v)}
            aria-label="Abas do AAP"
          >
            <Tab label="Jobs" id="aap-tab-0" />
            <Tab label="Job Templates" id="aap-tab-1" />
            <Tab label="Inventories" id="aap-tab-2" />
          </Tabs>

          <Box>
            <Tooltip title="Atualizar">
              <IconButton onClick={() => loadData()} aria-label="refresh">
                <RefreshIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {loading ? (
          <Progress />
        ) : error ? (
          <Alert severity="error">{error}</Alert>
        ) : (
          <>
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
                data={jobs}
              />
            </TabPanel>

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
                data={templates}
                actions={[
                  {
                    icon: () => <PlayArrowIcon />,
                    tooltip: 'Launch',
                    onClick: (_evt, rowData) => handleLaunch(rowData as any),
                  },
                ]}
              />
            </TabPanel>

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
                data={inventories}
              />
            </TabPanel>
          </>
        )}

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
