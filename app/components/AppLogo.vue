<script setup lang="ts">
// Logo FechaVaga (ícone + nome). `light` = versão para fundo escuro.
withDefaults(defineProps<{ light?: boolean, height?: number }>(), { light: false, height: 28 })
</script>

<template>
  <img
    class="app-logo"
    :src="light ? '/logo-fechavaga-light.png' : '/logo-fechavaga.png'"
    alt="FechaVaga"
    width="724"
    height="120"
    :style="{ height: `${height}px` }"
  >
</template>

<style scoped>
.app-logo { display: block; width: auto; max-width: none; flex-shrink: 0; }
</style>
