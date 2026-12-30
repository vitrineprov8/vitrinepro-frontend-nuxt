// Regras do marketplace exibidas na UI. Espelham o backend
// (placements/placement.entity.ts e vagas/dto/create-vaga.dto.ts).

/** Parte padrão da plataforma sobre o fee. O admin pode negociar outra por empresa. */
export const PLATFORM_SHARE_PERCENT = 10
export const HUNTER_SHARE_PERCENT = 100 - PLATFORM_SHARE_PERCENT

/** Garantia de reposição (dias), definida em cada vaga. */
export const GUARANTEE_DAYS_DEFAULT = 90
export const GUARANTEE_DAYS_MIN = 1
export const GUARANTEE_DAYS_MAX = 180

/** "1 dia", "90 dias". */
export function diasLabel(n: number): string {
  return `${n} ${n === 1 ? 'dia' : 'dias'}`
}
