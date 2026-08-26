import { expect, test } from '@playwright/test'
import { ACCOUNTS, BACKEND_URL, BASE_URL } from './fixtures/accounts'

/**
 * Multi-time (ENTERPRISE) — regressões travadas aqui.
 *
 * Este spec NÃO usa storageState: ele cria contas descartáveis do zero via
 * `POST /auth/register`, porque o roteiro depende de estados que nenhuma conta
 * de QA fixa tem (uma conta ENTERPRISE **sem nenhum time** para reproduzir o
 * ovo-e-galinha do switcher, e dois times do mesmo dono para provar o
 * isolamento). No fim, tudo o que criou é apagado.
 *
 * Requer um ADMIN no banco de teste para conceder o plano ENTERPRISE
 * (`E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD`, default: a conta admin de dev).
 * Sem ele o spec é pulado em vez de falhar — não faz sentido quebrar a suite
 * de quem rodar sem credencial de admin.
 */

const API = BACKEND_URL
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? ACCOUNTS.admin.email
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? ACCOUNTS.admin.password
const PASS = 'Teste@123456'

interface Ctx { token: string, id: string, email: string }

async function api(path: string, init: RequestInit & { token?: string } = {}) {
  const { token, ...rest } = init
  const r = await fetch(API + path, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(rest.headers ?? {}),
    },
  })
  let json: unknown = null
  try { json = await r.json() } catch { /* 204 sem corpo */ }
  return { status: r.status, json: json as Record<string, any> }
}

/** Registro com retry: o throttle de auth é 5/60s por IP (ver e2e/README.md). */
async function register(email: string, firstName: string, extra: Record<string, unknown> = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASS, firstName, lastName: 'E2E', ...extra }),
    })
    if (r.status < 300) return { token: r.json.access_token as string, id: r.json.user.id as string, email }
    if (r.status !== 429) throw new Error(`register ${email} falhou: ${r.status} ${JSON.stringify(r.json)}`)
    await new Promise((res) => setTimeout(res, 15_000))
  }
  throw new Error(`register ${email}: throttle nao liberou`)
}

test.describe('Multi-time (ENTERPRISE)', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(180_000)

  const stamp = Date.now()
  const mail = (n: string) => `e2e-mt-${n}-${stamp}@getnada.com`

  let adminToken = ''
  let owner: Ctx
  let teamA = ''
  let teamB = ''
  const created: string[] = []

  test.beforeAll(async () => {
    const login = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    })
    test.skip(login.status !== 200, 'sem conta ADMIN disponivel para conceder plano ENTERPRISE')
    adminToken = login.json.access_token as string

    owner = await register(mail('owner'), 'MtOwner', { persona: 'HUNTER' })
    created.push(owner.id)

    const grant = await api(`/admin/users/${owner.id}/plan`, {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ plan: 'ENTERPRISE', reason: 'E2E multi-time (conta descartavel)' }),
    })
    expect(grant.status, 'concessao de plano ENTERPRISE').toBe(200)
  })

  test.afterAll(async () => {
    // Limpeza: anonimiza as contas descartaveis (DELETE /admin/users/:id).
    if (!adminToken) return
    for (const id of created) {
      await api(`/admin/users/${id}`, {
        method: 'DELETE',
        token: adminToken,
        body: JSON.stringify({ reason: 'Limpeza automatica do E2E multi-time' }),
      }).catch(() => null)
    }
  })

  test('conta ENTERPRISE nova comeca sem time e o switcher oferece criar', async ({ page }) => {
    const accessible = await api('/me/team/accessible', { token: owner.token })
    expect(accessible.json as unknown as unknown[]).toEqual([])

    // Sessao montada direto pelo cookie que a app le (useApi.ts) — a conta e
    // descartavel e nao esta no storageState do setup.
    await page.context().addCookies([{ name: 'vp_token', value: owner.token, url: BASE_URL }])
    await page.goto('/app/hunter')
    await page.waitForTimeout(1500)
    await page.click('.wsw__trigger')
    // O ovo-e-galinha do F-multiteam: sem esta opcao, uma conta ENTERPRISE que
    // nunca visitou /app/consultoria nao tinha NENHUM caminho ate um time.
    await expect(page.locator('.wsw__menu')).toContainText('Criar consultoria')
  })

  test('ENTERPRISE cria 2 times; TEAM e barrado no segundo', async () => {
    const a = await api('/me/teams', { method: 'POST', token: owner.token, body: JSON.stringify({ name: 'MT Alpha' }) })
    expect(a.status).toBe(201)
    teamA = a.json.id as string

    const b = await api('/me/teams', { method: 'POST', token: owner.token, body: JSON.stringify({ name: 'MT Beta' }) })
    expect(b.status, 'ENTERPRISE pode ter N times').toBe(201)
    teamB = b.json.id as string

    // GET /me/team/accessible usava findOne e capava a lista de times possuidos em 1.
    const accessible = await api('/me/team/accessible', { token: owner.token })
    expect((accessible.json as unknown as unknown[]).length).toBe(2)

    // Rebaixa para TEAM: o terceiro time deve ser recusado com ENTERPRISE_REQUIRED.
    await api(`/admin/users/${owner.id}/plan`, {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ plan: 'TEAM', reason: 'E2E: validar gate de multi-time' }),
    })
    const c = await api('/me/teams', { method: 'POST', token: owner.token, body: JSON.stringify({ name: 'MT Gama' }) })
    expect(c.status).toBe(403)
    expect(c.json.code).toBe('ENTERPRISE_REQUIRED')

    await api(`/admin/users/${owner.id}/plan`, {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ plan: 'ENTERPRISE', reason: 'E2E: restaurar plano' }),
    })
  })

  test('cliente e vaga do time A nao vazam para o time B', async () => {
    const ctx = (teamId: string) =>
      api('/profile/me/active-context', { method: 'PATCH', token: owner.token, body: JSON.stringify({ teamId }) })

    await ctx(teamA)
    const cli = await api('/companies', { method: 'POST', token: owner.token, body: JSON.stringify({ name: 'Cliente MT Alpha' }) })
    expect(cli.status).toBe(201)
    expect(cli.json.teamId, 'Company.teamId carimbado com o time ativo').toBe(teamA)

    const vaga = await api('/vagas', {
      method: 'POST',
      token: owner.token,
      body: JSON.stringify({
        title: 'Vaga MT Alpha',
        description: 'Vaga de teste do time Alpha para validar o isolamento entre times.',
        companyId: cli.json.id,
      }),
    })
    expect(vaga.status).toBe(201)
    expect(vaga.json.teamId, 'Vaga.teamId carimbado com o time ativo').toBe(teamA)

    await ctx(teamB)
    const clientesB = await api('/companies', { token: owner.token })
    expect(clientesB.json as unknown as unknown[], 'carteira do time B deve estar vazia').toEqual([])

    const vagasB = await api('/vagas/me', { token: owner.token })
    const itens = (vagasB.json.data ?? vagasB.json.items ?? []) as { title: string }[]
    // Antes de `Vaga.teamId`, o predicado caia em `createdById IN (membros)` —
    // que nao desempata entre os N times de um mesmo dono, e a vaga do time A
    // aparecia no time B.
    expect(itens.some((v) => v.title === 'Vaga MT Alpha')).toBe(false)

    const stats = await api('/stats/consultoria', { token: owner.token })
    expect(stats.json.vagasAtivas, 'dashboard segue o contexto do switcher').toBe(0)
  })

  test('convite vai para o time ATUANTE, nao para o primeiro time', async () => {
    await api('/profile/me/active-context', { method: 'PATCH', token: owner.token, body: JSON.stringify({ teamId: teamB }) })

    const convidado = mail('rec')
    const inv = await api('/me/team/invite', {
      method: 'POST',
      token: owner.token,
      body: JSON.stringify({ email: convidado, role: 'RECRUITER' }),
    })
    expect(inv.status).toBe(201)

    const membrosB = await api('/me/team/members', { token: owner.token })
    const emailsB = (membrosB.json as unknown as { invitedEmail: string | null }[]).map((m) => m.invitedEmail)
    expect(emailsB).toContain(convidado)

    await api('/profile/me/active-context', { method: 'PATCH', token: owner.token, body: JSON.stringify({ teamId: teamA }) })
    const membrosA = await api('/me/team/members', { token: owner.token })
    const emailsA = (membrosA.json as unknown as { invitedEmail: string | null }[]).map((m) => m.invitedEmail)
    expect(emailsA, 'o convite nao pode aparecer no outro time').not.toContain(convidado)
  })
})
