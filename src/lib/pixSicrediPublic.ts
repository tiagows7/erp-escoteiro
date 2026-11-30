import { supabase } from '@/lib/supabase'
import type { PixCobrancaResumo } from '@/lib/pixSicredi'

export type PixPublicAcaoInput = {
  kind?: 'acao'
  linkToken: string
  numeros: number[]
  compradorNome: string
  compradorTelefone: string
  valor: number
  descricao: string
}

export type PixPublicEventoInput = {
  kind: 'evento'
  linkToken: string
  nomes: string[]
  tipoIds?: number[]
  /** Paralelo a nomes; '' = sem restrição */
  restricoes?: string[]
  /** Paralelo a nomes: quer participar das atividades */
  participa?: boolean[]
  /** Paralelo a nomes: ramo_id ou null se staff */
  convidadoRamos?: (number | null)[]
  /** Paralelo a nomes: é staff */
  ehStaff?: boolean[]
  /** Paralelo a nomes: informação extra ou '' */
  infosExtra?: string[]
  compradorTelefone: string
  valor: number
  descricao: string
}

export type PixPublicLojaInput = {
  kind: 'loja'
  linkToken: string
  itens: Array<{ produto_id: number; quantidade: number }>
  compradorNome: string
  compradorTelefone: string
  valor: number
  descricao: string
}

export type PixPublicInput =
  | PixPublicAcaoInput
  | PixPublicEventoInput
  | PixPublicLojaInput

function isEventoInput(input: PixPublicInput): input is PixPublicEventoInput {
  return input.kind === 'evento'
}

function isLojaInput(input: PixPublicInput): input is PixPublicLojaInput {
  return input.kind === 'loja'
}

async function readFunctionsError(error: unknown): Promise<string | null> {
  const ctx = (error as { context?: Response })?.context
  if (!ctx || typeof ctx.json !== 'function') return null
  try {
    const body = await ctx.json()
    if (body?.error) return String(body.error)
  } catch {
    /* ignore */
  }
  return null
}

export function pixPublicPaymentKey(input: PixPublicInput): string {
  if (isEventoInput(input)) {
    return [
      'evento',
      input.linkToken,
      input.valor,
      input.nomes.join('|'),
      (input.tipoIds ?? []).join(','),
      (input.restricoes ?? []).join('|'),
      (input.participa ?? []).map((v) => (v ? '1' : '0')).join(''),
      (input.convidadoRamos ?? [])
        .map((v) => (v == null ? 'n' : String(v)))
        .join(','),
      (input.ehStaff ?? []).map((v) => (v ? '1' : '0')).join(''),
      (input.infosExtra ?? []).join('|'),
      input.compradorTelefone.trim(),
    ].join('|')
  }
  if (isLojaInput(input)) {
    return [
      'loja',
      input.linkToken,
      input.valor,
      input.itens
        .map((item) => `${item.produto_id}:${item.quantidade}`)
        .sort()
        .join(','),
      input.compradorNome.trim(),
      input.compradorTelefone.trim(),
    ].join('|')
  }
  return [
    'acao',
    input.linkToken,
    input.valor,
    [...input.numeros].sort((a, b) => a - b).join(','),
    input.compradorNome.trim(),
    input.compradorTelefone.trim(),
  ].join('|')
}

export function pixErroTemporario(message: string): boolean {
  const t = message
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  return (
    t.includes('nao esta disponivel') ||
    t.includes('janela de funcionamento') ||
    t.includes('em manutencao') ||
    t.includes('service unavailable')
  )
}

type PixPublicCreateResult =
  | { ok: true; cobranca: PixCobrancaResumo }
  | { ok: false; error: string; configured?: boolean }

const createInflight = new Map<string, Promise<PixPublicCreateResult>>()

export async function createPixSicrediPublic(
  input: PixPublicInput,
): Promise<PixPublicCreateResult> {
  const key = pixPublicPaymentKey(input)
  const pending = createInflight.get(key)
  if (pending) return pending
  const promise = requestPixSicrediPublic(input).finally(() => {
    createInflight.delete(key)
  })
  createInflight.set(key, promise)
  return promise
}

async function requestPixSicrediPublic(
  input: PixPublicInput,
): Promise<PixPublicCreateResult> {
  const body = isEventoInput(input)
    ? {
        action: 'create_public_evento',
        link_token: input.linkToken,
        nomes: input.nomes,
        tipo_ids: input.tipoIds ?? null,
        restricoes_alimentares: input.restricoes ?? null,
        participa_atividades: input.participa ?? null,
        convidado_ramos: input.convidadoRamos ?? null,
        eh_staffs: input.ehStaff ?? null,
        infos_extra: input.infosExtra ?? null,
        comprador_telefone: input.compradorTelefone,
        descricao: input.descricao,
      }
    : isLojaInput(input)
      ? {
          action: 'create_public_loja',
          link_token: input.linkToken,
          itens: input.itens,
          comprador_nome: input.compradorNome,
          comprador_telefone: input.compradorTelefone,
        }
    : {
        action: 'create_public',
        link_token: input.linkToken,
        numeros: input.numeros,
        comprador_nome: input.compradorNome,
        comprador_telefone: input.compradorTelefone,
        descricao: input.descricao,
      }

  const { data, error } = await supabase.functions.invoke('pix-sicredi', {
    body,
  })

  if (error) {
    const fromBody = await readFunctionsError(error)
    return {
      ok: false,
      error: fromBody || error.message,
      configured: false,
    }
  }

  if (data?.error) {
    return {
      ok: false,
      error: String(data.error),
      configured: data.configured !== false,
    }
  }

  if (!data?.cobranca?.id) {
    return { ok: false, error: 'Resposta inválida ao criar cobrança PIX.' }
  }

  return { ok: true, cobranca: data.cobranca as PixCobrancaResumo }
}

/** @deprecated use createPixSicrediPublic */
export async function createPixSicrediPublicAcao(
  input: PixPublicAcaoInput,
): Promise<
  | { ok: true; cobranca: PixCobrancaResumo }
  | { ok: false; error: string; configured?: boolean }
> {
  return createPixSicrediPublic(input)
}

export type EventoConvitePagoPublic = {
  numero: number
  nome: string
  tipo_label: string | null
  valor_unitario: number | null
}

function parseConvitesPago(raw: unknown): EventoConvitePagoPublic[] {
  if (!Array.isArray(raw)) return []
  const out: EventoConvitePagoPublic[] = []
  for (const item of raw) {
    const row = item as {
      numero?: unknown
      nome?: unknown
      tipo_label?: unknown
      valor_unitario?: unknown
    }
    const numero = Number(row.numero)
    if (!Number.isFinite(numero)) continue
    const valor =
      row.valor_unitario != null && Number.isFinite(Number(row.valor_unitario))
        ? Number(row.valor_unitario)
        : null
    out.push({
      numero,
      nome: String(row.nome ?? '').trim(),
      tipo_label:
        row.tipo_label != null && String(row.tipo_label).trim()
          ? String(row.tipo_label).trim()
          : null,
      valor_unitario: valor,
    })
  }
  return out
}

export async function checkPixSicrediPublicStatus(
  cobrancaId: number,
  linkToken: string,
): Promise<
  | {
      ok: true
      paid: boolean
      baixado: boolean
      cobranca: PixCobrancaResumo
      convites: EventoConvitePagoPublic[]
    }
  | { ok: false; error: string }
> {
  const { data, error } = await supabase.functions.invoke('pix-sicredi', {
    body: {
      action: 'status_public',
      cobranca_id: cobrancaId,
      link_token: linkToken,
    },
  })

  if (error) {
    const fromBody = await readFunctionsError(error)
    return { ok: false, error: fromBody || error.message }
  }

  if (data?.error) {
    return { ok: false, error: String(data.error) }
  }

  return {
    ok: true,
    paid: !!data?.paid,
    baixado: !!data?.baixado,
    cobranca: data.cobranca as PixCobrancaResumo,
    convites: parseConvitesPago(data?.convites),
  }
}
