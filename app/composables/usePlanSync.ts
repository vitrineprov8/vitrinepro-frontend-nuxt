/**
 * Mantém `auth.user` (plano/status/validade) em dia com o backend enquanto o
 * app está aberto, sem exigir F5 nem novo login.
 *
 * **Por que existe.** `PATCH /admin/users/:id/plan` grava direto na tabela
 * `users`, e todo endpoint que decide limite de plano relê o usuário fresco do
 * banco a cada request (`PlanLimitGuard`, `PlansService`, `cycle.util`). Ou
 * seja: o backend já refletia a troca na hora. O que ficava velho era só a
 * cópia no cliente — `auth.fetchMe()` roda uma única vez, no `onMounted` do
 * `layouts/app.vue`. Com a aba aberta, o usuário continuava vendo o plano
 * antigo (e os widgets derivados dele) até recarregar a página.
 *
 * **Quando re-sincroniza** (nunca em background com a aba escondida — não faz
 * sentido gastar request pra uma tela que ninguém está olhando):
 *  - ao voltar o foco/visibilidade da aba (caso típico: admin troca o plano
 *    numa janela, usuário volta pra outra);
 *  - a cada troca de rota dentro do app;
 *  - a cada `POLL_MS` enquanto a aba estiver visível.
 *
 * `THROTTLE_MS` impede rajada quando os três gatilhos coincidem (voltar o foco
 * já navegando, por exemplo).
 *
 * Quando o plano de fato mudou, além de atualizar o store: `refreshNuxtData()`
 * recarrega os `useAsyncData` da tela (slots do ciclo em `/vagas/me/usage`,
 * KPIs etc. — todos derivam do plano no backend) e um toast avisa o usuário,
 * senão o número muda sozinho na frente dele sem explicação.
 */
const POLL_MS = 60_000
const THROTTLE_MS = 15_000

const PLAN_LABEL: Record<string, string> = {
  FREE: 'Gratuito',
  RECRUITER: 'Recruiter',
  TEAM: 'Recruiter Team',
  ENTERPRISE: 'Recruiter Enterprise',
}

export function usePlanSync() {
  const auth = useAuthStore()
  const toast = useToast()
  const route = useRoute()

  // `import.meta.client` porque o composable é chamado do layout, que também
  // roda no SSR — sem isso, `document`/`setInterval` quebrariam no servidor.
  if (!import.meta.client) return

  let lastSync = 0
  let timer: ReturnType<typeof setInterval> | null = null

  async function sync(force = false) {
    if (!auth.user) return
    if (!force && Date.now() - lastSync < THROTTLE_MS) return
    lastSync = Date.now()

    const mudou = await auth.syncMe()
    if (!mudou) return

    // O plano mudou por fora (admin, pagamento confirmado, expiração): tudo que
    // o backend calcula a partir dele precisa ser relido.
    await refreshNuxtData()
    const label = PLAN_LABEL[auth.effectivePlan] ?? auth.effectivePlan
    toast.info(`Seu plano foi atualizado para ${label}.`)
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') void sync()
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onVisibility)
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') void sync()
    }, POLL_MS)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('focus', onVisibility)
    if (timer) clearInterval(timer)
  })

  watch(() => route.path, () => { void sync() })
}
