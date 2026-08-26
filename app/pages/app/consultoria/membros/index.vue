<script setup lang="ts">
// T-T06 — Membros (Workspace Consultoria). A tabela + convite + troca de
// papel + remoção agora vivem no componente compartilhado
// components/team/TeamMembersPanel.vue (reusado pela página "Equipe" do
// workspace Empresa com labels próprios). Labels padrão da consultoria:
// Proprietário/Gerente/Recrutador (TEAM_ROLE_LABEL de types/team.ts).
definePageMeta({ layout: 'app', middleware: 'auth' })
useConsultoriaWorkspace()
useSeoMeta({ title: 'Membros' })

const auth = useAuthStore()
const createName = computed(() =>
  `Consultoria de ${auth.user?.firstName ?? auth.user?.email ?? ''}`.trim())
</script>

<template>
  <TeamMembersPanel :create-name="createName" create-label="Criar consultoria">
    <template #title><h1>Membros</h1></template>
  </TeamMembersPanel>
</template>
