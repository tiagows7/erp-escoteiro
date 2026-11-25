import { supabase } from '@/lib/supabase'
import type { AcaoEntreAmigosFaixa } from '@/types/database'

/** O PostgREST do Supabase devolve no máximo 1000 linhas por pedido. */
const PAGE_SIZE = 1000

type PageResult<T> = {
  data: T[] | null
  error: { message: string } | null
}

/** Busca todas as páginas. Sem isso, a contagem por associado ignora o que passa de 1000. */
export async function fetchAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const all: T[] = []
  let from = 0
  for (;;) {
    const { data, error } = await loadPage(from, from + PAGE_SIZE - 1)
    if (error) return { data: [], error }
    const rows = data ?? []
    all.push(...rows)
    if (rows.length < PAGE_SIZE) return { data: all, error: null }
    from += PAGE_SIZE
  }
}

/** Quantos números da faixa já constam como vendidos. */
export function contarVendidosNaFaixa(
  ini: number,
  fim: number,
  vendidos: Set<number>,
): number {
  const inicio = Number(ini)
  const final = Number(fim)
  if (!Number.isFinite(inicio) || !Number.isFinite(final) || final < inicio) {
    return 0
  }
  let total = 0
  for (let n = inicio; n <= final; n += 1) {
    if (vendidos.has(n)) total += 1
  }
  return total
}

/** Faixas se sobrepõem (inclusive). */
export function faixasSobrepoem(
  aIni: number,
  aFim: number,
  bIni: number,
  bFim: number,
): boolean {
  return aIni <= bFim && bIni <= aFim
}

export function faixaDentroDaAcao(
  faixaIni: number,
  faixaFim: number,
  acaoIni: number,
  acaoFim: number,
): boolean {
  return faixaIni >= acaoIni && faixaFim <= acaoFim
}

export function faixaConflitaComOutras(
  ini: number,
  fim: number,
  outras: Pick<AcaoEntreAmigosFaixa, 'numero_inicial' | 'numero_final' | 'faixa_id'>[],
  ignoreFaixaId?: number | null,
): boolean {
  return outras.some((f) => {
    if (ignoreFaixaId != null && f.faixa_id === ignoreFaixaId) return false
    return faixasSobrepoem(ini, fim, f.numero_inicial, f.numero_final)
  })
}

/** Faixas seguidas, pulando intervalos já ocupados, dentro da numeração da ação. */
export function planejarFaixasAutomaticas(
  acaoIni: number,
  acaoFim: number,
  quantidade: number,
  ocupadas: { numero_inicial: number; numero_final: number }[],
  associadoIds: number[],
): { associado_id: number; numero_inicial: number; numero_final: number }[] {
  if (!Number.isInteger(quantidade) || quantidade < 1) return []
  if (!Number.isFinite(acaoIni) || !Number.isFinite(acaoFim) || acaoFim < acaoIni) {
    return []
  }

  const ocupadasOrd = [...ocupadas].sort(
    (a, b) => a.numero_inicial - b.numero_inicial,
  )
  const plano: {
    associado_id: number
    numero_inicial: number
    numero_final: number
  }[] = []
  let cursor = acaoIni

  for (const associadoId of associadoIds) {
    while (cursor <= acaoFim) {
      const bloqueio = ocupadasOrd.find(
        (faixa) =>
          cursor <= faixa.numero_final &&
          cursor + quantidade - 1 >= faixa.numero_inicial,
      )
      if (!bloqueio) break
      cursor = bloqueio.numero_final + 1
    }
    const fim = cursor + quantidade - 1
    if (fim > acaoFim) break
    plano.push({
      associado_id: associadoId,
      numero_inicial: cursor,
      numero_final: fim,
    })
    cursor = fim + 1
  }

  return plano
}

export function numerosDaFaixa(ini: number, fim: number): number[] {
  if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim < ini) return []
  const out: number[] = []
  for (let n = ini; n <= fim; n += 1) out.push(n)
  return out
}

/** Data local YYYY-MM-DD (fuso do navegador). */
export function hojeLocalISO(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDateBR(value: string | null | undefined): string {
  if (!value) return '—'
  const [y, m, d] = String(value).slice(0, 10).split('-')
  if (!y || !m || !d) return String(value)
  return `${d}/${m}/${y}`
}

/** Prazo de vendas passou (depois do dia limite, inclusive o dia limite ainda vende). */
export function isAcaoPrazoVendasExpirado(
  dataLimiteVenda: string | null | undefined,
  hoje = hojeLocalISO(),
): boolean {
  if (!dataLimiteVenda) return false
  return String(dataLimiteVenda).slice(0, 10) < hoje
}

export function isAcaoTodosVendidos(
  numeroInicial: number,
  numeroFinal: number,
  qtdeVendidos: number,
): boolean {
  const total = numeroFinal - numeroInicial + 1
  return total > 0 && qtdeVendidos >= total
}

/** Vendas bloqueadas: encerrada, prazo expirado ou todos vendidos. */
export function isAcaoVendasBloqueadas(input: {
  encerrado_em?: string | null
  data_limite_venda?: string | null
  numero_inicial?: number
  numero_final?: number
  qtde_vendidos?: number
}): boolean {
  if (input.encerrado_em) return true
  if (isAcaoPrazoVendasExpirado(input.data_limite_venda)) return true
  if (
    input.numero_inicial != null &&
    input.numero_final != null &&
    input.qtde_vendidos != null &&
    isAcaoTodosVendidos(
      input.numero_inicial,
      input.numero_final,
      input.qtde_vendidos,
    )
  ) {
    return true
  }
  return false
}

/** Pode sortear apenas se ainda não houver ganhador(es). */
export function podeSortearAcao(input: {
  encerrado_em?: string | null
  data_limite_venda?: string | null
  numero_inicial?: number
  numero_final?: number
  qtde_vendidos?: number
  numero_sorteado?: number | null
  numeros_sorteados?: number[] | null
}): boolean {
  const jaSorteou =
    input.numero_sorteado != null ||
    (Array.isArray(input.numeros_sorteados) &&
      input.numeros_sorteados.length > 0)
  if (jaSorteou) return false
  if ((input.qtde_vendidos ?? 0) < 1) return false
  return isAcaoVendasBloqueadas(input)
}

export type SorteioGanhadorResult = {
  premio: number
  numero: number
  nome: string
  telefone: string
}

export async function executarSorteioAcao(
  acaoId: number,
): Promise<SorteioGanhadorResult[]> {
  const { data, error } = await supabase.rpc('acao_amigos_sortear', {
    p_acao_id: acaoId,
    p_refazer: false,
  })
  const rows = Array.isArray(data) ? data : data ? [data] : []
  if (error || rows.length === 0 || !rows[0]?.ok) {
    throw new Error(
      error?.message ??
        String(rows[0]?.mensagem ?? 'Não foi possível realizar o sorteio.'),
    )
  }
  return rows
    .filter((row) => row?.ok && row.numero_sorteado != null)
    .map((row) => ({
      premio: Number(row.premio ?? 1),
      numero: Number(row.numero_sorteado),
      nome: String(row.comprador_nome ?? ''),
      telefone: String(row.comprador_telefone ?? ''),
    }))
    .sort((a, b) => a.premio - b.premio)
}

/** Dinheiro / PIX direto — RPC (associado não tem INSERT direto após RLS 071). */
export async function venderAcaoEntreAmigos(input: {
  acaoId: number
  numeros: number[]
  compradorNome: string
  compradorTelefone: string
  formaPagamento: 'dinheiro' | 'pix_direto'
}): Promise<{ ok: boolean; mensagem: string; numerosSalvos: number[] }> {
  const { data, error } = await supabase.rpc('acao_amigos_vender', {
    p_acao_id: input.acaoId,
    p_numeros: input.numeros,
    p_comprador_nome: input.compradorNome,
    p_comprador_telefone: input.compradorTelefone,
    p_forma_pagamento: input.formaPagamento,
  })
  if (error) {
    return { ok: false, mensagem: error.message, numerosSalvos: [] }
  }
  const row = Array.isArray(data) ? data[0] : data
  return {
    ok: !!row?.ok,
    mensagem: String(row?.mensagem ?? 'Não foi possível registrar a venda.'),
    numerosSalvos: Array.isArray(row?.numeros_salvos)
      ? row.numeros_salvos.map((n: unknown) => Number(n))
      : [],
  }
}
