<script setup lang="ts">
// /auth/empresa — último passo do cadastro como empresa via Google/LinkedIn.
// O provedor não informa o nome da empresa, então a conta chega aqui sem
// persona e só vira empresa em POST /profile/me/company-setup. O backend decide
// quem pode converter: quem já tinha conta neste e-mail vê o motivo da recusa.
import type { ApiError } from '~/composables/useApi'

definePageMeta({ layout: 'auth', middleware: 'auth' })
useSeoMeta({ title: 'Dados da empresa', robots: 'noindex' })

const auth = useAuthStore()
const api = useApi()

type Status = 'loading' | 'form' | 'blocked' | 'error'
const status = ref<Status>('loading')
const blockedMessage = ref('')

const companyName = ref('')
const companyIndustry = ref<string | null>(null)
const nameError = ref('')
const formError = ref('')
const saving = ref(false)

/** A escolha feita no /cadastro já foi resolvida; não reabrir esta tela. */
function clearChoice() {
  localStorage.removeItem('vp_persona_choice')
}

function goToCompany() {
  clearChoice()
  return navigateTo('/app/empresa', { replace: true })
}

function block(message: string) {
  clearChoice()
  blockedMessage.value = message
  status.value = 'blocked'
}

async function load() {
  status.value = 'loading'
  try {
    if (!auth.user) await auth.fetchMe()
    const res = await api.get<{ eligible: boolean, reason: string | null, message: string | null }>('/profile/me/company-setup')
    if (res.reason === 'ALREADY_COMPANY') return goToCompany()
    if (!res.eligible) return block(res.message ?? 'Esta conta não pode virar conta empresa.')
    status.value = 'form'
  }
  catch {
    status.value = 'error'
  }
}

onMounted(load)

async function submit() {
  formError.value = ''
  nameError.value = companyName.value.trim() ? '' : 'Nome da empresa é obrigatório'
  if (nameError.value) return

  saving.value = true
  try {
    await auth.setupCompany({
      companyName: companyName.value.trim(),
      companyIndustry: companyIndustry.value ?? undefined,
    })
    await goToCompany()
  }
  catch (e) {
    const err = e as ApiError
    if (err.code === 'ALREADY_COMPANY') {
      await auth.fetchMe()
      await goToCompany()
    }
    else if (err.status === 403) block(err.message)
    else formError.value = 'Não foi possível salvar os dados da empresa. Tente novamente.'
  }
  finally {
    saving.value = false
  }
}

function useOtherProfile() {
  clearChoice()
  return navigateTo('/app/escolher-perfil')
}
</script>

<template>
  <div class="setup">
    <div v-if="status === 'loading'" class="skeleton setup__skeleton" />

    <template v-else-if="status === 'form'">
      <h2>Falta só a sua empresa</h2>
      <p class="text-secondary">Com esses dados sua conta de empresa fica pronta para publicar vagas.</p>

      <div v-if="formError" class="setup__alert" role="alert">{{ formError }}</div>

      <form class="setup__form" @submit.prevent="submit">
        <UiInput v-model="companyName" label="Nome da empresa" required :maxlength="255" :error="nameError" autocomplete="organization" />
        <UiSelect v-model="companyIndustry" label="Setor de atuação" :options="setoresEmpresa" placeholder="Selecionar setor" />
        <UiButton type="submit" block :loading="saving">Criar conta de empresa</UiButton>
      </form>

      <button type="button" class="setup__link" @click="useOtherProfile">Não sou empresa, escolher outro perfil</button>
    </template>

    <template v-else-if="status === 'blocked'">
      <h2>Não dá para usar esta conta como empresa</h2>
      <p class="text-secondary" role="alert">{{ blockedMessage }}</p>
      <UiButton block class="setup__action" @click="navigateTo('/app')">Continuar na minha conta</UiButton>
    </template>

    <template v-else>
      <h2>Não foi possível carregar</h2>
      <p class="text-secondary" role="alert">Confira sua conexão e tente novamente.</p>
      <UiButton block class="setup__action" @click="load">Tentar novamente</UiButton>
    </template>
  </div>
</template>

<style scoped>
.setup h2 { margin-bottom: var(--sp-1); }
.setup__skeleton { height: 240px; }
.setup__form { display: flex; flex-direction: column; gap: var(--sp-4); margin-top: var(--sp-6); }
.setup__action { margin-top: var(--sp-5); }
.setup__alert {
  margin-top: var(--sp-4); padding: var(--sp-3) var(--sp-4);
  background: var(--red-100); color: var(--red-500);
  border-radius: var(--radius-input); font-size: var(--text-14);
}
.setup__link {
  display: block; margin: var(--sp-5) auto 0; padding: 0; background: none; border: none;
  color: var(--ink-500); font-size: var(--text-13); cursor: pointer;
}
.setup__link:hover { color: var(--ink-900); }
</style>
