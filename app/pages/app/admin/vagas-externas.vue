<script setup lang="ts">
// Vagas externas: liga/desliga por lugar, quantidade, atualização e ocultar uma vaga.
// O público vê essas vagas sempre depois das nossas, com link para o site de origem.
import type { TableColumn } from '~/components/ui/Table.vue'
import type { AdminExternalVaga, ExternalVagaRegion } from '~/types/admin'
import type { PaginatedResult } from '~/types/vaga'

definePageMeta({ layout: 'app', middleware: 'admin' })
useAdminWorkspace()
useSeoMeta({ title: 'Vagas externas — Admin' })

const api = useApi()
const toast = useToast()

// ── Lugares ──────────────────────────────────────────────────────────────────
const { data: regions, error: regionsError, refresh: refreshRegions } = await useAsyncData('admin-ext-regions', () =>
  api.get<ExternalVagaRegion[]>('/admin/external-vagas/regions'))

const limits = reactive<Record<string, string>>({})
watch(regions, (list) => {
  for (const r of list ?? []) limits[r.key] = String(r.maxVagas)
}, { immediate: true })

const anyOn = computed(() => (regions.value ?? []).some(r => r.enabled))
const allOn = computed(() => (regions.value ?? []).every(r => r.enabled))
const busy = ref<string | null>(null) // key do lugar, ou 'all'

function errorMessage(e: unknown, fallback: string) {
  return (e as { message?: string }).message || fallback
}
async function reload() {
  await Promise.all([refreshRegions(), refreshVagas()])
}
async function syncRegion(r: ExternalVagaRegion) {
  const res = await api.post<{ imported: number }>(`/admin/external-vagas/regions/${r.key}/sync`)
  return res.imported
}

async function run(key: string, fallback: string, action: () => Promise<void>) {
  if (busy.value) return
  busy.value = key
  try { await action() }
  catch (e) { toast.error(errorMessage(e, fallback)) }
  finally {
    await reload()
    busy.value = null
  }
}

function toggle(r: ExternalVagaRegion) {
  return run(r.key, 'Não foi possível alterar este lugar.', async () => {
    const enabled = !r.enabled
    await api.patch(`/admin/external-vagas/regions/${r.key}`, { enabled })
    if (!enabled) { toast.success(`${r.label}: vagas externas desligadas.`); return }
    const n = await syncRegion(r)
    toast.success(`${r.label} ligado com ${n} vagas.`)
  })
}

function update(r: ExternalVagaRegion) {
  const maxVagas = Number(limits[r.key])
  if (!Number.isInteger(maxVagas) || maxVagas < 1 || maxVagas > 100) {
    toast.error('A quantidade deve ser de 1 a 100.')
    return
  }
  return run(r.key, 'Não foi possível atualizar as vagas.', async () => {
    if (maxVagas !== r.maxVagas) await api.patch(`/admin/external-vagas/regions/${r.key}`, { maxVagas })
    toast.success(`${r.label}: ${await syncRegion(r)} vagas atualizadas.`)
  })
}

function enableAll() {
  return run('all', 'Nem todos os lugares foram ligados.', async () => {
    for (const r of regions.value ?? []) {
      if (r.enabled) continue
      await api.patch(`/admin/external-vagas/regions/${r.key}`, { enabled: true })
      await syncRegion(r)
      await refreshRegions()
    }
    toast.success('Todos os lugares estão ligados.')
  })
}

const confirmOff = ref(false)
async function disableAll() {
  await run('all', 'Não foi possível desligar.', async () => {
    await api.post('/admin/external-vagas/disable-all')
    toast.success('Todas as vagas externas foram desligadas.')
  })
  confirmOff.value = false
}

// ── Lista ────────────────────────────────────────────────────────────────────
const q = ref('')
const region = ref<string | null>(null)
const page = ref(1)
const regionOptions = computed(() => (regions.value ?? []).map(r => ({ value: r.key, label: r.label })))

const { data: vagas, pending, refresh: refreshVagas } = await useAsyncData('admin-ext-vagas', () =>
  api.get<PaginatedResult<AdminExternalVaga>>('/admin/external-vagas', {
    q: q.value.trim() || undefined,
    region: region.value || undefined,
    page: page.value,
    limit: 20,
  }).catch(() => null),
{ watch: [q, region, page] })
watch([q, region], () => { page.value = 1 })

const columns: TableColumn[] = [
  { key: 'title', label: 'Vaga' },
  { key: 'city', label: 'Local' },
  { key: 'hidden', label: 'Status', align: 'center' },
  { key: 'actions', label: '', align: 'right' },
]

function regionOn(key: string) {
  return !!regions.value?.find(r => r.key === key)?.enabled
}
const savingId = ref<string | null>(null)
async function setHidden(v: AdminExternalVaga) {
  savingId.value = v.id
  try {
    await api.patch(`/admin/external-vagas/${v.id}`, { hidden: !v.hidden })
    toast.success(v.hidden ? 'A vaga voltou a aparecer.' : 'Vaga ocultada.')
    await reload()
  }
  catch (e) { toast.error(errorMessage(e, 'Não foi possível alterar a vaga.')) }
  finally { savingId.value = null }
}

function fmt(d: string | null) {
  return d
    ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : 'nunca'
}
</script>

<template>
  <div class="ext">
    <header class="ext__header">
      <div>
        <h1>Vagas externas</h1>
        <p class="ext__sub">
          Vagas da Gupy que levam ao site original. Aparecem sempre depois das vagas da FechaVaga e se atualizam todo dia.
        </p>
      </div>
      <div class="ext__all">
        <UiButton v-if="!allOn" variant="secondary" :loading="busy === 'all' && !confirmOff" :disabled="!!busy" @click="enableAll">
          Ligar todas
        </UiButton>
        <UiButton v-if="anyOn" variant="danger" :disabled="!!busy" @click="confirmOff = true">Desligar todas</UiButton>
      </div>
    </header>

    <p v-if="regionsError" class="ext__error">Não foi possível carregar os lugares. Recarregue a página.</p>

    <div class="ext__regions">
      <UiCard v-for="r in regions ?? []" :key="r.key">
        <div class="ext__region-head">
          <h2>{{ r.label }}</h2>
          <UiBadge :variant="r.enabled ? 'success' : 'neutral'">{{ r.enabled ? 'Ligado' : 'Desligado' }}</UiBadge>
        </div>
        <p class="ext__meta">{{ r.count }} vagas · atualizado: {{ fmt(r.lastSyncedAt) }}</p>
        <UiInput v-model="limits[r.key]" type="number" label="Quantidade máxima" inputmode="numeric" />
        <div class="ext__region-actions">
          <UiButton
            size="sm" :variant="r.enabled ? 'danger' : 'primary'"
            :loading="busy === r.key" :disabled="!!busy" @click="toggle(r)"
          >
            {{ r.enabled ? 'Desligar' : 'Ligar' }}
          </UiButton>
          <UiButton v-if="r.enabled" size="sm" variant="secondary" :disabled="!!busy" @click="update(r)">
            Salvar e atualizar
          </UiButton>
        </div>
      </UiCard>
    </div>

    <div class="ext__filters">
      <UiInput v-model="q" placeholder="Buscar por cargo ou empresa" />
      <UiSelect v-model="region" :options="regionOptions" placeholder="Todos os lugares" />
    </div>

    <UiTable
      :columns="columns" :rows="(vagas?.data ?? []) as unknown as Record<string, unknown>[]"
      :loading="pending" empty-title="Nenhuma vaga externa"
    >
      <template #cell-title="{ row }">
        <strong>{{ row.title }}</strong>
        <a :href="row.url as string" target="_blank" rel="noopener nofollow" class="ext__link">{{ row.companyName }} ↗</a>
      </template>
      <template #cell-city="{ row }">{{ row.city }}, {{ row.state }}</template>
      <template #cell-hidden="{ row }">
        <UiBadge v-if="row.hidden" variant="warning">Oculta</UiBadge>
        <UiBadge v-else-if="!regionOn(row.region as string)" variant="neutral">Desligada</UiBadge>
        <UiBadge v-else variant="success">Visível</UiBadge>
      </template>
      <template #cell-actions="{ row }">
        <UiButton
          size="sm" :variant="row.hidden ? 'secondary' : 'ghost'"
          :loading="savingId === row.id" @click="setHidden(row as unknown as AdminExternalVaga)"
        >
          {{ row.hidden ? 'Mostrar' : 'Ocultar' }}
        </UiButton>
      </template>
    </UiTable>

    <UiPagination
      v-if="vagas && vagas.lastPage > 1"
      :page="page" :last-page="vagas.lastPage" :total="vagas.total"
      @update:page="page = $event"
    />

    <UiConfirmDialog
      :open="confirmOff" title="Desligar todas as vagas externas?"
      description="Elas somem do site na hora. As vagas da FechaVaga não mudam, e você pode ligar de novo quando quiser."
      confirm-label="Desligar todas" variant="danger" :loading="busy === 'all'"
      @confirm="disableAll" @cancel="confirmOff = false" @close="confirmOff = false"
    />
  </div>
</template>

<style scoped>
.ext__header { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--sp-4); margin-bottom: var(--sp-5); }
.ext__header h1 { font-size: var(--text-22); }
.ext__sub { font-size: var(--text-13); color: var(--ink-500); margin-top: var(--sp-1); }
.ext__all { display: flex; gap: var(--sp-2); flex-shrink: 0; }
.ext__error { color: var(--red-500); margin-bottom: var(--sp-4); }
.ext__regions { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: var(--sp-4); margin-bottom: var(--sp-8); }
.ext__region-head { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); }
.ext__region-head h2 { font-size: var(--text-16); }
.ext__meta { font-size: var(--text-12); color: var(--ink-500); margin: var(--sp-1) 0 var(--sp-4); }
.ext__region-actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-4); }
.ext__filters { display: grid; grid-template-columns: 1.6fr 1fr; gap: var(--sp-3); margin-bottom: var(--sp-4); }
.ext__link { display: block; font-size: var(--text-12); color: var(--brand-600); }
@media (max-width: 700px) {
  .ext__header { flex-direction: column; }
  .ext__filters { grid-template-columns: 1fr; }
}
</style>
