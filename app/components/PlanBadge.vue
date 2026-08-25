<script setup lang="ts">
/**
 * Tag do plano vigente na topbar do app shell.
 *
 * **Por que existe.** Até aqui o app não mostrava o plano em lugar nenhum: o
 * único reflexo era o card "Publicações do ciclo" do dashboard do hunter
 * (`/vagas/me/usage`), e persona CANDIDATO não tem nem esse card — uma conta
 * candidato em ENTERPRISE via exatamente a mesma tela que uma em FREE. Era o
 * que fazia a troca de plano pelo admin parecer que não tinha efeito, mesmo
 * com o backend aplicando corretamente.
 *
 * **Fonte do dado: `auth.effectivePlan`, não `auth.user.plan`.** O `plan` cru
 * mente — um plano pago com `planStatus != ACTIVE` ou `planExpiresAt` vencido
 * (ou nulo, o estado cosmético do §Bug do plano manual) é tratado como FREE
 * por todo o backend. Mostrar "Enterprise" numa conta que na prática está
 * limitada como FREE seria pior do que não mostrar nada. `effectivePlan`
 * replica o mesmo predicado do backend, e o `usePlanSync()` do layout já o
 * mantém fresco — nenhum request extra aqui.
 */
const auth = useAuthStore()

const PLANO_NOME: Record<string, string> = {
  FREE: 'Gratuito',
  RECRUITER: 'Recruiter',
  TEAM: 'Team',
  ENTERPRISE: 'Enterprise',
}

const label = computed(() => PLANO_NOME[auth.effectivePlan] ?? auth.effectivePlan)
// FREE em cinza (é o estado neutro, não um alerta); pago em verde de marca.
const variant = computed(() => (auth.effectivePlan === 'FREE' ? 'neutral' : 'success'))
</script>

<template>
  <!-- Só depois do fetchMe(): sem isto pisca "Gratuito" em toda conta paga. -->
  <NuxtLink v-if="auth.user" to="/app/conta" class="plan-badge" title="Ver meu plano">
    <UiBadge :variant="variant">{{ label }}</UiBadge>
  </NuxtLink>
</template>

<style scoped>
.plan-badge { text-decoration: none; display: inline-flex; }
/* Em telas estreitas a topbar já briga por espaço com busca/sino/avatar. */
@media (max-width: 640px) { .plan-badge { display: none; } }
</style>
