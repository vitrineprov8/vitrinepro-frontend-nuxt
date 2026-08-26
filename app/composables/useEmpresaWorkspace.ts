// Navegação do app shell (layout 'app') para o workspace da Empresa (Fase 3,
// design-spec 05_WORKSPACE_EMPRESA.md). Mesmo padrão do useHunterWorkspace.ts.
// Faturas (T-E07) — cobrança real do fee via Asaas (B11 + B25 já prontos).
// Equipe — gestão de membros da conta empresa (mesmo backend /me/team*,
// labels Proprietário/Admin/Recrutador); visível só com plano efetivo
// TEAM/ENTERPRISE (o backend bloqueia com PLAN_TIER_REQUIRED de todo jeito).
import type { NavItem } from './useHunterWorkspace'

export function useEmpresaWorkspace() {
  const nav = useState<NavItem[]>('workspace-nav')
  const label = useState<string>('workspace-label')
  const auth = useAuthStore()

  // REATIVO de propósito: `auth.fetchMe()` só roda no onMounted do
  // layouts/app.vue, DEPOIS do setup desta página. Com uma atribuição única, o
  // item "Equipe" era decidido enquanto `auth.user` ainda era null (plano
  // efetivo = FREE) e nunca mais reaparecia. O watchEffect recalcula a nav
  // quando o usuário (e portanto o plano) chega — e também numa troca de plano
  // detectada pelo usePlanSync().
  watchEffect(() => {
    const items: NavItem[] = [
      { label: 'Início', to: '/app/empresa' },
      { label: 'Minhas Vagas', to: '/app/empresa/vagas' },
      { label: 'Candidatos', to: '/app/empresa/candidatos' },
      { label: 'Hunters', to: '/app/empresa/hunters' },
      { label: 'Faturas', to: '/app/empresa/faturas' },
      { label: 'Página da Empresa', to: '/app/empresa/pagina' },
      { label: 'Configurações', to: '/app/empresa/config' },
    ]
    if (auth.effectivePlan === 'TEAM' || auth.effectivePlan === 'ENTERPRISE') {
      // Depois de "Hunters", antes de "Faturas"
      items.splice(4, 0, { label: 'Equipe', to: '/app/empresa/equipe' })
    }
    nav.value = items
  })
  label.value = 'Empresa'
}
