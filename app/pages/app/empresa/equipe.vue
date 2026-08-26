<script setup lang="ts">
// Equipe (Workspace Empresa) — gestão de membros da conta empresa, reusando o
// MESMO sistema de times do backend (/me/team*) via TeamMembersPanel, com
// labels próprios: Proprietário / Admin (=MANAGER) / Recrutador. Reverte a
// decisão antiga "contas empresa não usam times": a empresa agora delega
// administração da conta a outras pessoas.
//
// Gap v1 (documentado, "Empresa delegação v2"): Admins convidados podem
// gerenciar as CANDIDATURAS das vagas do dono (delegação B15 via
// canManageAsTeamLead), mas as páginas /app/empresa/* e os endpoints
// me-as-owner continuam owner-only.
import { EMPRESA_ROLE_LABEL, EMPRESA_ROLE_DESCRIPTION } from '~/types/team'

definePageMeta({ layout: 'app', middleware: 'auth' })
useEmpresaWorkspace()
useSeoMeta({ title: 'Equipe' })

const auth = useAuthStore()
const createName = computed(() =>
  (auth.user?.companyName
    || `Equipe de ${auth.user?.firstName ?? auth.user?.email ?? ''}`).trim())
</script>

<template>
  <TeamMembersPanel
    :labels="EMPRESA_ROLE_LABEL"
    :descriptions="EMPRESA_ROLE_DESCRIPTION"
    :create-name="createName"
    create-label="Criar equipe"
    info-note="Admins podem gerenciar os processos de candidatos das vagas da empresa. O acesso completo ao painel da empresa por membros da equipe chega em breve."
  >
    <template #title><h1>Equipe</h1></template>
  </TeamMembersPanel>
</template>
