// Posicionamento de menus/popovers que precisam ESCAPAR de um container com
// overflow (tabelas com `overflow-x: auto`, drawers, cards com scroll).
//
// **Por que isto existe.** Um container de scroll é, por definição, um
// container de recorte: `overflow-x: auto` recorta os descendentes. E tem uma
// pegadinha do CSS Overflow Level 3 que faz o estrago passar despercebido —
// quando um eixo recebe um valor de scroll e o outro fica `visible`, o
// `visible` **computa para `auto`**. Ou seja, `overflow-x: auto` numa tabela
// larga (o padrão correto e necessário para mobile) transforma o eixo
// VERTICAL em scroll também, sem ninguém pedir: o dropdown aberto na última
// linha é cortado embaixo e ainda aparece uma barra de rolagem vertical
// parasita. Declarar `overflow-y: visible` junto NÃO resolve (verificado no
// navegador: continua computando `auto`).
//
// Não existe saída só com CSS dentro do container. A saída é tirar o menu de
// lá: renderizar num `<Teleport to="body">` e posicioná-lo em coordenadas
// `fixed` calculadas a partir do gatilho — o mesmo padrão que
// `pages/app/hunter/candidatos.vue` já usava à mão para o menu de ações.
// Aqui ele vira compartilhado, para `UiSelect`/`UiMultiSelect` ficarem imunes
// em qualquer contexto sem cada tela ter que lembrar disso.
//
// `position: fixed` sozinho (sem teleport) escaparia do recorte na maioria dos
// casos, mas quebra silenciosamente sob qualquer ancestral com
// `transform`/`filter`/`contain` (que passa a ser o bloco contêiner) — e este
// app tem `transform` na sidebar mobile. Teleport não depende disso.

import type { Ref } from 'vue'

interface AnchoredMenuOptions {
  /** Elemento âncora (o gatilho do menu). */
  trigger: Ref<HTMLElement | null>
  /** Estado de abertura controlado pelo componente. */
  open: Ref<boolean>
  /** Espaço entre o gatilho e o menu, em px. */
  gap?: number
  /** Altura mínima aceitável antes de virar o menu para cima. */
  minHeight?: number
}

export function useAnchoredMenu(options: AnchoredMenuOptions) {
  const { trigger, open } = options
  const gap = options.gap ?? 4
  const minHeight = options.minHeight ?? 160

  const menu = ref<HTMLElement | null>(null)
  const style = ref<Record<string, string>>({})

  function update() {
    const el = trigger.value
    if (!el || !open.value || !import.meta.client) return

    const rect = el.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom - gap
    const above = rect.top - gap
    // Só vira para cima quando realmente não cabe embaixo E cabe melhor em
    // cima — senão o menu ficaria pulando de lado a cada reposicionamento.
    const flipUp = below < minHeight && above > below

    style.value = {
      position: 'fixed',
      left: `${Math.round(rect.left)}px`,
      width: `${Math.round(rect.width)}px`,
      maxHeight: `${Math.round(Math.max(minHeight, flipUp ? above : below))}px`,
      ...(flipUp
        ? { bottom: `${Math.round(window.innerHeight - rect.top + gap)}px` }
        : { top: `${Math.round(rect.bottom + gap)}px` }),
    }
  }

  // `capture: true` porque o scroll que importa costuma ser o do container
  // interno (a própria tabela), não o da janela — e eventos de scroll não
  // borbulham.
  function bind() {
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
  }
  function unbind() {
    window.removeEventListener('scroll', update, true)
    window.removeEventListener('resize', update)
  }

  watch(open, async (isOpen) => {
    if (!isOpen) { unbind(); return }
    // 1º frame: posiciona sem saber a altura. 2º: já com o menu medido,
    // decide se precisa virar para cima.
    update()
    await nextTick()
    update()
    bind()
  })

  onBeforeUnmount(unbind)

  return { menu, style, update }
}
