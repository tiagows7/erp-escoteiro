import { supabase } from '@/lib/supabase'
import type { FinanceiroScope } from '@/lib/financeiroScope'

export type AtividadeLookup = {
  atividade_id: number
  descricao: string
  local: string | null
  ramo: number | null
  secao: number | null
  patrulha_matilha: number | null
  valor: number
}

function dataBr(value: string | null | undefined): string {
  const iso = String(value ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function horaCurta(value: string | null | undefined): string {
  const hora = String(value ?? '').slice(0, 5)
  return /^\d{2}:\d{2}$/.test(hora) ? hora : ''
}

/** Texto do período para lista e impressão. */
export function formatPeriodoAtividade(row: {
  data_atividade?: string | null
  data_fim?: string | null
  hora_inicio?: string | null
  hora_fim?: string | null
}): string {
  const inicio = dataBr(row.data_atividade)
  if (!inicio) return '—'
  const fimIso = String(row.data_fim ?? '').slice(0, 10)
  const inicioIso = String(row.data_atividade ?? '').slice(0, 10)
  const fim = fimIso && fimIso !== inicioIso ? dataBr(row.data_fim) : ''
  const horaInicio = horaCurta(row.hora_inicio)
  const horaFim = horaCurta(row.hora_fim)
  if (fim) {
    return `${inicio}${horaInicio ? ` ${horaInicio}` : ''} – ${fim}${horaFim ? ` ${horaFim}` : ''}`
  }
  if (horaInicio || horaFim) {
    return `${inicio} ${horaInicio || '—'}${horaFim ? `–${horaFim}` : ''}`
  }
  return inicio
}

export function atividadeLabel(a: AtividadeLookup): string {
  const local = a.local?.trim()
  return local ? `${a.descricao} — ${local}` : a.descricao
}

/** Lista atividades da empresa, opcionalmente filtradas por ramo/seção. */
export async function loadAtividadesLookup(
  empresaId: number,
  opts?: {
    ramo?: number | null
    secao?: number | null
    scope?: FinanceiroScope | null
  },
): Promise<{ data: AtividadeLookup[]; error: string | null }> {
  let query = supabase
    .from('atividades')
    .select(
      'atividade_id, descricao, local, ramo, secao, patrulha_matilha, valor',
    )
    .eq('empresa_id', empresaId)
    .order('created_at', { ascending: false })
    .limit(500)

  const ramo = opts?.scope?.ramo ?? opts?.ramo ?? null
  const secao = opts?.scope?.secao ?? opts?.secao ?? null
  if (ramo != null) {
    // Inclui atividades do grupo todo (sem ramo).
    query = query.or(`ramo.eq.${ramo},ramo.is.null`)
  }
  if (secao != null) {
    query = query.or(`secao.eq.${secao},secao.is.null`)
  }

  const { data, error } = await query
  if (error) return { data: [], error: error.message }
  return { data: (data as AtividadeLookup[]) ?? [], error: null }
}
