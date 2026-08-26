<script setup lang="ts">
// F4 — WorkspaceSwitcher completo (design-spec 00 §3.9).
// Substitui o entry-point mínimo anterior (só um item "Consultoria" no menu
// do avatar) por um dropdown próprio na topbar: lista Candidato/Hunter/cada
// Consultoria acessível/Empresa/Admin, conforme o que a conta tem direito, e
// troca o contexto ativo no backend (setActiveContext) ANTES de navegar —
// regra explícita do design-spec ("trocar = navega para a home do workspace
// E persiste contexto no backend ANTES de navegar").
//
// Multi-time: "+ Criar consultoria" agora CRIA de verdade (modal de nome →
// POST /me/teams) quando o plano efetivo permite — ENTERPRISE sempre (N
// times), TEAM só enquanto não possui nenhum. Antes mandava todo mundo pra
// /precos, o que criava o ovo-e-galinha: uma conta Enterprise que nunca
// visitou /app/consultoria não via entrada nenhuma de Consultoria aqui.
import { ChevronDown, User, Briefcase, Building2, Users, ShieldAlert, Plus, Check, X } from 'lucide-vue-next'
import type { AccessibleTeam, Team, TeamMember } from '~/types/team'
import { TEAM_ROLE_LABEL } from '~/types/team'

const auth = useAuthStore()
const api = useApi()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
onClickOutside(root, () => { open.value = false })

const teams = ref<AccessibleTeam[]>([])
async function loadTeams() {
  try {
    teams.value = await api.get<AccessibleTeam[]>('/me/team/accessible')
  }
  catch {
    teams.value = []
  }
}

// ── Convites pendentes ──────────────────────────────────────────────────────
// `GET /me/team/invites/pending` e `POST /me/team/accept/:memberId` existem
// desde o B7 e NUNCA tinham sido chamados pelo front: o único caminho para
// aceitar um convite era o link do e-mail (`/convite/[token]`). Quem não
// recebesse o e-mail — ou clicasse nele logado na conta ERRADA, que o backend
// recusa com 403 — ficava sem nenhuma pista de que havia convite: o time só
// aparece no switcher depois de ACTIVE, e `/me/team/accessible` filtra por
// isso. Era exatamente o sintoma de "aceitei e não aparece".
const pendingInvites = ref<TeamMember[]>([])
async function loadInvites() {
  try {
    pendingInvites.value = await api.get<TeamMember[]>('/me/team/invites/pending')
  }
  catch {
    pendingInvites.value = []
  }
}

async function refreshAll() {
  await Promise.all([loadTeams(), loadInvites()])
}

const respondingTo = ref<string | null>(null)

async function aceitarConvite(invite: TeamMember) {
  respondingTo.value = invite.id
  try {
    await api.post(`/me/team/accept/${invite.id}`)
    await refreshAll()
    toast.success(`Você entrou em "${invite.team?.name ?? 'no time'}".`)
    // Já entra no workspace do time aceito — é o que a pessoa quer fazer a
    // seguir, e evita ter que caçar o time recém-aparecido na lista.
    open.value = false
    await auth.setActiveContext(invite.teamId)
    if (import.meta.client) localStorage.setItem('vp_last_workspace', '/app/consultoria')
    await router.push('/app/consultoria')
  }
  catch (e) {
    const err = e as { message?: string }
    toast.error(err.message || 'Não foi possível aceitar o convite.')
  }
  finally {
    respondingTo.value = null
  }
}

async function recusarConvite(invite: TeamMember) {
  respondingTo.value = invite.id
  try {
    await api.post(`/me/team/invites/${invite.id}/reject`)
    await refreshAll()
    toast.success('Convite recusado.')
  }
  catch (e) {
    const err = e as { message?: string }
    toast.error(err.message || 'Não foi possível recusar o convite.')
  }
  finally {
    respondingTo.value = null
  }
}

onMounted(() => { if (auth.user) refreshAll() })
watch(() => auth.user, (u) => { if (u) refreshAll() })

interface SwitcherItem {
  key: string
  label: string
  to: string
  teamId: string | null
  icon: unknown
}

const items = computed<SwitcherItem[]>(() => {
  const u = auth.user
  if (!u) return []
  const list: SwitcherItem[] = []
  if (u.isCompany) {
    // Conta empresa: persona fixa, sem escolha (mesmo comportamento de F3/escolher-perfil).
    list.push({ key: 'empresa', label: 'Empresa', to: '/app/empresa', teamId: null, icon: Building2 })
  }
  else {
    if (u.personas?.includes('CANDIDATO')) list.push({ key: 'candidato', label: 'Candidato', to: '/app/candidato', teamId: null, icon: User })
    if (u.personas?.includes('HUNTER')) list.push({ key: 'hunter', label: 'Hunter', to: '/app/hunter', teamId: null, icon: Briefcase })
  }
  for (const team of teams.value) {
    list.push({ key: `team-${team.id}`, label: team.name, to: '/app/consultoria', teamId: team.id, icon: Users })
  }
  if (u.role === 'ADMIN') list.push({ key: 'admin', label: 'Admin', to: '/app/admin', teamId: null, icon: ShieldAlert })
  return list
})

// Item "atual": por rota (prefixo mais longo que bate), e no caso de
// Consultoria, desempatando por activeContextTeamId quando há mais de 1 time.
const currentItem = computed(() => {
  const matches = items.value.filter(i => route.path === i.to || route.path.startsWith(`${i.to}/`))
  if (!matches.length) return null
  if (matches.length === 1) return matches[0]
  // route.path === '/app/consultoria' pode bater com vários times na lista —
  // usa o time ativo (activeContextTeamId) pra escolher qual mostrar.
  return matches.find(i => i.teamId === auth.user?.activeContextTeamId) ?? matches[0]
})

async function select(item: SwitcherItem) {
  open.value = false
  if (item.to === route.path && item.teamId === auth.user?.activeContextTeamId) return
  await auth.setActiveContext(item.teamId)
  if (import.meta.client) localStorage.setItem('vp_last_workspace', item.to)
  await router.push(item.to)
}

// ── Criação de consultoria (multi-time) ─────────────────────────────────────
// ENTERPRISE: pode criar sempre (N times). TEAM: só o primeiro. Outros planos
// (ou TEAM que já possui um time): continua indo pra /precos.
const ownedTeamsCount = computed(() =>
  teams.value.filter(t => t.role === 'OWNER').length)
const canCreateTeam = computed(() => {
  if (auth.effectivePlan === 'ENTERPRISE') return true
  return auth.effectivePlan === 'TEAM' && ownedTeamsCount.value === 0
})

const createOpen = ref(false)
const createName = ref('')
const creatingTeam = ref(false)

function criarConsultoria() {
  open.value = false
  if (!canCreateTeam.value) { router.push('/precos'); return }
  createName.value = `Consultoria de ${auth.user?.firstName ?? ''}`.trim()
  createOpen.value = true
}

async function confirmarCriacao() {
  if (!createName.value.trim()) { toast.error('Informe o nome da consultoria.'); return }
  creatingTeam.value = true
  try {
    const team = await api.post<Team>('/me/teams', { name: createName.value.trim() })
    // O backend já ativa o contexto no novo time — sincroniza o user local e
    // a lista do dropdown antes de navegar.
    await auth.fetchMe()
    await refreshAll()
    createOpen.value = false
    if (import.meta.client) localStorage.setItem('vp_last_workspace', '/app/consultoria')
    toast.success(`Consultoria "${team.name}" criada.`)
    await router.push('/app/consultoria')
  }
  catch (e) {
    const err = e as { message?: string, code?: string }
    if (err.code === 'ENTERPRISE_REQUIRED') toast.error('Vários times exigem o plano Enterprise.')
    else toast.error(err.message || 'Não foi possível criar a consultoria.')
  }
  finally {
    creatingTeam.value = false
  }
}
</script>

<template>
  <div v-if="auth.user && items.length" ref="root" class="wsw">
    <button class="wsw__trigger" aria-haspopup="menu" :aria-expanded="open" @click="open = !open">
      <component :is="currentItem?.icon ?? User" :size="16" />
      <span class="wsw__label">{{ currentItem?.label ?? 'Workspace' }}</span>
      <!-- Sem este ponto, um convite pendente é invisível: o time só entra na
           lista depois de aceito. -->
      <span v-if="pendingInvites.length" class="wsw__dot" :title="`${pendingInvites.length} convite(s) pendente(s)`" />
      <ChevronDown :size="14" class="wsw__chevron" :class="{ 'wsw__chevron--open': open }" />
    </button>
    <div v-if="open" class="wsw__menu" role="menu">
      <button
        v-for="item in items" :key="item.key" class="wsw__item"
        :class="{ 'wsw__item--active': item.key === currentItem?.key }"
        role="menuitem" @click="select(item)"
      >
        <component :is="item.icon" :size="16" />
        <span>{{ item.label }}</span>
      </button>

      <!-- Convites pendentes: aceitar/recusar sem depender do link do e-mail -->
      <template v-if="pendingInvites.length">
        <div class="wsw__divider" />
        <p class="wsw__section">Convites pendentes</p>
        <div v-for="inv in pendingInvites" :key="inv.id" class="wsw__invite">
          <div class="wsw__invite-info">
            <span class="wsw__invite-team">{{ inv.team?.name ?? 'Time' }}</span>
            <span class="wsw__invite-role">{{ TEAM_ROLE_LABEL[inv.role] }}</span>
          </div>
          <div class="wsw__invite-actions">
            <button
              class="wsw__invite-btn wsw__invite-btn--ok" :disabled="respondingTo === inv.id"
              title="Aceitar convite" @click="aceitarConvite(inv)"
            >
              <Check :size="14" />
            </button>
            <button
              class="wsw__invite-btn" :disabled="respondingTo === inv.id"
              title="Recusar convite" @click="recusarConvite(inv)"
            >
              <X :size="14" />
            </button>
          </div>
        </div>
      </template>

      <div class="wsw__divider" />
      <button class="wsw__item wsw__item--muted" role="menuitem" @click="criarConsultoria">
        <Plus :size="16" /> <span>Criar consultoria</span>
      </button>
    </div>

    <!-- Multi-time: modal de criação real (POST /me/teams) -->
    <UiModal :open="createOpen" title="Criar consultoria" size="md" @close="createOpen = false">
      <div class="wsw__form">
        <UiInput v-model="createName" label="Nome da consultoria" required placeholder="Ex.: Minha Consultoria" @keyup.enter="confirmarCriacao" />
        <p class="wsw__hint">Você será o proprietário e poderá convidar gerentes e recrutadores em Membros.</p>
      </div>
      <template #footer>
        <UiButton variant="ghost" @click="createOpen = false">Cancelar</UiButton>
        <UiButton :loading="creatingTeam" @click="confirmarCriacao">Criar</UiButton>
      </template>
    </UiModal>
  </div>
</template>

<style scoped>
.wsw { position: relative; }
.wsw__trigger {
  display: flex; align-items: center; gap: var(--sp-2); background: var(--ink-100); border: none;
  border-radius: var(--radius-input); padding: var(--sp-2) var(--sp-3); cursor: pointer; color: var(--ink-900);
  font-size: var(--text-13); font-weight: 600; max-width: 180px;
}
.wsw__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wsw__chevron { color: var(--ink-500); transition: transform var(--t-fast); flex-shrink: 0; }
.wsw__chevron--open { transform: rotate(180deg); }
.wsw__menu {
  position: absolute; top: calc(100% + 8px); left: 0; z-index: 50; min-width: 220px;
  background: var(--white); border: 1px solid var(--ink-100); border-radius: var(--radius-input);
  box-shadow: var(--shadow-md); padding: var(--sp-1); display: flex; flex-direction: column;
}
.wsw__item {
  display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3);
  border-radius: var(--radius-input); font-size: var(--text-14); color: var(--ink-900);
  background: none; border: none; text-align: left; width: 100%; cursor: pointer;
}
.wsw__item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wsw__item:hover { background: var(--ink-100); }
.wsw__item--active { background: var(--brand-100); color: var(--brand-700); font-weight: 600; }
.wsw__item--muted { color: var(--ink-500); }
.wsw__divider { height: 1px; background: var(--ink-100); margin: var(--sp-1) 0; }
.wsw__dot {
  width: 8px; height: 8px; border-radius: var(--radius-full);
  background: var(--brand-600); flex-shrink: 0;
}
.wsw__section {
  font-size: var(--text-11); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;
  color: var(--ink-500); padding: var(--sp-1) var(--sp-3); margin: 0;
}
.wsw__invite {
  display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3);
}
.wsw__invite-info { display: flex; flex-direction: column; min-width: 0; }
.wsw__invite-team {
  font-size: var(--text-14); color: var(--ink-900); font-weight: 500;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.wsw__invite-role { font-size: var(--text-11); color: var(--ink-500); }
.wsw__invite-actions { display: flex; gap: var(--sp-1); flex-shrink: 0; }
.wsw__invite-btn {
  width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid var(--ink-100); border-radius: var(--radius-input);
  background: var(--white); color: var(--ink-500); cursor: pointer;
}
.wsw__invite-btn:hover:not(:disabled) { background: var(--ink-100); color: var(--ink-900); }
.wsw__invite-btn--ok { color: var(--brand-700); border-color: var(--brand-200, #bbf7d0); }
.wsw__invite-btn--ok:hover:not(:disabled) { background: var(--brand-100); }
.wsw__invite-btn:disabled { opacity: 0.5; cursor: default; }

.wsw__form { display: flex; flex-direction: column; gap: var(--sp-4); }
.wsw__hint { font-size: var(--text-12); color: var(--ink-500); margin: 0; }
@media (max-width: 768px) {
  .wsw__label { display: none; }
}
</style>
