type Valor = number | string | null | undefined

/**
 * Faixa salarial para exibição, ou null quando não informada ("a combinar").
 * O backend manda decimal como string ("0.00"), e zero também é "não informado".
 */
export function faixaSalarial(salaryMin: Valor, salaryMax: Valor): string | null {
  const min = Number(salaryMin) || null
  const max = Number(salaryMax) || null
  const fmt = (n: number) =>
    n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
  if (min != null && max != null) return `${fmt(min)} – ${fmt(max)}`
  const unico = min ?? max
  return unico != null ? fmt(unico) : null
}
