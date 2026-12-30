// Pinia store de autenticação — contrato do backend NestJS v1 (auth.controller)
import { defineStore } from 'pinia'
import type { HunterVerificationStatus, VerificationDocument } from '~/types/hunter'

export type PlanTier = 'FREE' | 'RECRUITER' | 'TEAM' | 'ENTERPRISE'
export type WorkspaceKind = 'candidato' | 'hunter' | 'consultoria' | 'empresa' | 'admin'
/** B1 — persona/role de produto (backend `UserPersona`). */
export type Persona = 'CANDIDATO' | 'HUNTER' | 'EMPRESA'

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  username: string | null
  avatarUrl: string | null
  role: 'USER' | 'ADMIN'
  plan: PlanTier
  planStatus: 'NONE' | 'ACTIVE' | 'EXPIRED' | 'PENDING'
  planExpiresAt: string | null
  isCompany: boolean
  companyName: string | null
  isVisible: boolean
  activeContextTeamId: string | null
  bio: string | null
  location: string | null
  phone: string | null
  website: string | null
  profession: string | null
  socialLinks: Record<string, string> | null
  /** T-E08 — capa/banner da página da empresa (reusa o mesmo campo do perfil de candidato/hunter). */
  bannerUrl: string | null
  /** T-E08 — Página da Empresa. */
  companyIndustry: string | null
  companyLogoUrl: string | null
  /** B4 — RN-NOVA-03: preferência de mascaramento de contato de candidatos de hunter. */
  hunterContactRevealStageOrder: number | null
  /** B1 — personas ativas da conta; null/[] em contas antigas pré-migração. */
  personas: Persona[] | null
  /** B5 — chips de especialidade e anos de experiência do hunter. */
  hunterSpecialties: string[] | null
  hunterYearsExperience: number | null
  /** B8 — gate do marketplace: só APPROVED pode trabalhar vagas com fee. */
  verificationStatus: HunterVerificationStatus
  verificationRejectionReason: string | null
  verificationDocs: VerificationDocument[] | null
  verificationLinkedinUrl: string | null
  /** B17 — verificação do e-mail de cadastro (Conta > Dados de acesso). */
  emailVerified: boolean
  /** B11 — dados de cobrança salvos do último checkout (M3), pra prefill. */
  cpfCnpj?: string | null
  billingPostalCode?: string | null
  billingAddressNumber?: string | null
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const loading = ref(false)
  const api = useApi()

  const isAuthenticated = computed(() => !!user.value)
  const isAdmin = computed(() => user.value?.role === 'ADMIN')

  /** Plano efetivo: só vale se ACTIVE e não expirado (RN-PLAN-01) */
  const effectivePlan = computed<PlanTier>(() => {
    const u = user.value
    if (!u) return 'FREE'
    const active = u.planStatus === 'ACTIVE' && u.planExpiresAt && new Date(u.planExpiresAt) > new Date()
    return active ? u.plan : 'FREE'
  })

  async function fetchMe() {
    if (!api.token.value) return
    loading.value = true
    try {
      user.value = await api.get<User>('/profile/me')
    }
    catch {
      user.value = null
    }
    finally {
      loading.value = false
    }
  }

  /** Assinatura do plano — comparável por igualdade pra detectar mudança. */
  function planKey(u: User | null) {
    return u ? `${u.plan}|${u.planStatus}|${u.planExpiresAt ?? ''}` : ''
  }

  /**
   * Re-sincroniza `user` com o backend **sem derrubar a sessão** em erro
   * transitório — é a diferença pro `fetchMe()`, que zera `user` em qualquer
   * falha (correto no boot, péssimo num refresh de fundo: uma oscilação de
   * rede deslogaria a tela).
   *
   * Existe por causa do plano alterado pelo admin (`PATCH /admin/users/:id/plan`):
   * o backend já lê `plan`/`planStatus`/`planExpiresAt` frescos do banco a cada
   * request, mas `auth.user` só era carregado no `onMounted` do layout — com o
   * app aberto, a troca de plano só aparecia depois de F5 ou novo login.
   * `usePlanSync()` chama isto ao focar a aba/trocar de rota; ver lá.
   *
   * Retorna `true` quando o plano mudou desde o último estado conhecido, pra
   * quem chamou decidir se recarrega dados derivados e avisa o usuário.
   */
  async function syncMe(): Promise<boolean> {
    if (!api.token.value || !user.value) return false
    const before = planKey(user.value)
    try {
      const fresh = await api.get<User>('/profile/me')
      user.value = fresh
      return planKey(fresh) !== before
    }
    catch {
      // Silencioso de propósito: 401 real já é tratado no `useApi` (limpa o
      // token e manda pro login); qualquer outro erro aqui não deve virar
      // ruído numa atualização de fundo que o usuário nem pediu.
      return false
    }
  }

  /**
   * B27 — o login pode terminar em dois lugares:
   *  - conta sem 2FA → devolve `access_token`, sessão criada, fim.
   *  - conta com 2FA → devolve `challengeToken` e NENHUM access_token; a
   *    sessão só nasce depois de `verifyTwoFactor()`.
   * O challenge token é deliberadamente mantido fora de `api.token` (o backend
   * rejeita ele em rotas autenticadas) — vive só na memória do componente de
   * login até o 2º passo.
   */
  async function login(email: string, password: string): Promise<
    | { twoFactorRequired: true, challengeToken: string }
    | { twoFactorRequired: false, twoFactorSetupRequired: boolean }
  > {
    const res = await api.post<{
      access_token?: string
      twoFactorRequired?: boolean
      challengeToken?: string
      twoFactorSetupRequired?: boolean
    }>('/auth/login', { email, password })

    if (res.twoFactorRequired && res.challengeToken) {
      return { twoFactorRequired: true, challengeToken: res.challengeToken }
    }

    api.token.value = res.access_token ?? null
    await fetchMe()
    return {
      twoFactorRequired: false,
      twoFactorSetupRequired: !!res.twoFactorSetupRequired,
    }
  }

  /** B27 — 2º passo do login: troca challenge token + código por uma sessão real. */
  async function verifyTwoFactor(challengeToken: string, code: string) {
    const res = await api.post<{
      access_token: string
      usedBackupCode: boolean
      backupCodesRemaining: number
    }>('/auth/2fa/verify', { challengeToken, code })

    api.token.value = res.access_token
    await fetchMe()
    return res
  }

  /** Aplica um token vindo do OAuth (callback) e carrega o usuário.
   *  Usa a MESMA instância de api do store para o token não ficar dessincronizado. */
  async function loginWithToken(token: string) {
    api.token.value = token
    await fetchMe()
    return user.value
  }

  async function register(payload: {
    email: string, password: string, firstName: string, lastName: string
    isCompany?: boolean, companyName?: string, companyIndustry?: string
    /** B1 — persona escolhida no passo 1 do /cadastro. Ignorada se isCompany=true. */
    persona?: 'CANDIDATO' | 'HUNTER'
  }) {
    const res = await api.post<{ access_token: string }>('/auth/register', payload)
    api.token.value = res.access_token
    await fetchMe()
  }

  /**
   * B1 — Ativa uma persona adicional (CANDIDATO/HUNTER) na conta já
   * autenticada — usado no fluxo OAuth (persona é escolhida antes do
   * redirect, mas só pode ser persistida depois que o usuário existe).
   * Idempotente no backend; erros são engolidos (não bloqueia o login).
   */
  async function activatePersona(persona: 'CANDIDATO' | 'HUNTER') {
    try {
      const updated = await api.patch<User>('/profile/me/personas', { persona })
      user.value = updated
    }
    catch {
      // não crítico — o usuário pode ativar a persona depois manualmente
    }
  }

  /**
   * Conclui como empresa um cadastro feito por Google/LinkedIn (/auth/empresa).
   * Lança erro: 403 com `code`/`message` se a conta não pode virar empresa,
   * 409 se já é.
   */
  async function setupCompany(payload: { companyName: string, companyIndustry?: string }) {
    user.value = await api.post<User>('/profile/me/company-setup', payload)
  }

  function logout() {
    api.token.value = null
    user.value = null
    navigateTo('/login')
  }

  /** Troca de contexto ativo ANTES de navegar (regra do WorkspaceSwitcher, 00 §3.9) */
  async function setActiveContext(teamId: string | null) {
    await api.patch('/profile/me/active-context', { teamId })
    if (user.value) user.value.activeContextTeamId = teamId
  }

  /**
   * B2 — Solicita link de redefinição de senha. Backend responde sempre com
   * mensagem genérica (anti-enumeração), independente do e-mail existir.
   */
  async function forgotPassword(email: string) {
    await api.post('/auth/forgot-password', { email })
  }

  /**
   * B2 — Redefine a senha a partir do token emailado.
   * Token expira em 1h (backend); 404/410 = link inválido ou expirado.
   */
  async function resetPassword(token: string, password: string) {
    await api.post(`/auth/reset-password/${token}`, { password })
  }

  /**
   * Conta/Dados de acesso — troca de senha estando logado (exige a atual).
   * Lança erro (401 senha atual errada, 400 nova senha curta) — o front trata.
   */
  async function changePassword(currentPassword: string, newPassword: string) {
    await api.post('/auth/change-password', { currentPassword, newPassword })
  }

  return { user, loading, isAuthenticated, isAdmin, effectivePlan, fetchMe, syncMe, login, verifyTwoFactor, loginWithToken, register, logout, setActiveContext, forgotPassword, resetPassword, changePassword, activatePersona, setupCompany }
})
