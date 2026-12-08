import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import {
  importAssociadosFromPaxtuExcel,
  type ImportAssociadosResult,
} from '@/lib/importAssociadosPaxtu'
import { AddIcon } from '@/components/AddIcon'
import { AlertMessage } from '@/components/AlertMessage'
import { RegistroProvisorioBadge } from '@/components/RegistroProvisorioBadge'
import { WaitingOverlay } from '@/components/WaitingOverlay'
import { useToast } from '@/contexts/ToastContext'
import { useFlashSuccess } from '@/hooks/useFlashSuccess'
import { categoriaEhBeneficiario } from '@/lib/categoriaAssociado'
import { RECEITA_ORIGEM } from '@/lib/receitas'
import type { Associado, Ramo } from '@/types/database'

type SecaoLite = { secao_id: number; nome: string; ramo: number | null }
type PatrulhaLite = {
  secaonome_id: number
  nome: string
  secao: number | null
  ramo: number | null
}

type AssembleiaPessoa = {
  associado_id: number
  registro: number | null
  nome: string
  ramo: string
  secao: string
}

type AssembleiaLista = {
  geradaEm: string
  beneficiarios: AssembleiaPessoa[]
  voluntarios: AssembleiaPessoa[]
}

function hojeIso() {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function sortNome(a: AssembleiaPessoa, b: AssembleiaPessoa) {
  return a.nome.localeCompare(b.nome, 'pt-BR')
}

function AssembleiaTabela({ pessoas }: { pessoas: AssembleiaPessoa[] }) {
  if (pessoas.length === 0) {
    return <p>Nenhum nome nesta lista.</p>
  }
  return (
    <table>
      <thead>
        <tr>
          <th>Registro</th>
          <th>Nome</th>
          <th>Ramo</th>
          <th>Seção</th>
          <th className="lista-assembleia-assinatura">Assinatura</th>
        </tr>
      </thead>
      <tbody>
        {pessoas.map((pessoa) => (
          <tr key={pessoa.associado_id}>
            <td>{pessoa.registro ?? '—'}</td>
            <td>{pessoa.nome}</td>
            <td>{pessoa.ramo}</td>
            <td>{pessoa.secao}</td>
            <td />
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function idadeFromNascimento(value: string | null | undefined): string {
  if (!value) return '—'
  const birth = new Date(`${value.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(birth.getTime())) return '—'

  const today = new Date()
  let years = today.getFullYear() - birth.getFullYear()
  let months = today.getMonth() - birth.getMonth()
  let days = today.getDate() - birth.getDate()

  if (days < 0) months -= 1
  if (months < 0) {
    years -= 1
    months += 12
  }

  if (years < 0) return '—'
  return `${years}a ${months}m`
}

function ExcelIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#1D6F42"
        d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"
      />
      <path fill="#145A32" d="M14 2v6h6" />
      <path
        fill="#fff"
        d="M8.2 17.2 10.1 14l-1.8-3.2h1.5l1.1 2.1 1.1-2.1h1.5L11.7 14l1.9 3.2h-1.5l-1.2-2.2-1.2 2.2H8.2z"
      />
    </svg>
  )
}

export function AssociadosPage() {
  const { empresa, hasPermission } = useAuth()
  const canWrite = hasPermission('associados.write')
  const empresaId = empresa?.id
  useFlashSuccess()
  const toast = useToast()

  const [rows, setRows] = useState<Associado[]>([])
  const [ramos, setRamos] = useState<Ramo[]>([])
  const [secoes, setSecoes] = useState<SecaoLite[]>([])
  const [patrulhas, setPatrulhas] = useState<PatrulhaLite[]>([])
  const [q, setQ] = useState('')
  const [filtroRamo, setFiltroRamo] = useState('')
  const [filtroSecao, setFiltroSecao] = useState('')
  const [filtroPatrulha, setFiltroPatrulha] = useState('')
  const [filtroAtivo, setFiltroAtivo] = useState<'todos' | 'ativos' | 'inativos'>(
    'ativos',
  )
  const [loading, setLoading] = useState(false)
  const [consultaTick, setConsultaTick] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<ImportAssociadosResult | null>(
    null,
  )
  const [reloadToken, setReloadToken] = useState(0)
  const [page, setPage] = useState(1)
  const pageSize = 20
  const [printingAssembleia, setPrintingAssembleia] = useState(false)
  const [assembleia, setAssembleia] = useState<AssembleiaLista | null>(null)
  const printAssembleiaRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!empresaId) return
    void Promise.all([
      supabase.from('ramos').select('ramo_id, nome, idade_inicio, idade_fim').order('ramo_id'),
      supabase
        .from('secao')
        .select('secao_id, nome, ramo')
        .eq('empresa_id', empresaId)
        .order('nome'),
      supabase
        .from('secao_nome')
        .select('secaonome_id, nome, secao, ramo')
        .eq('empresa_id', empresaId)
        .order('nome'),
    ]).then(([r, s, p]) => {
      setRamos((r.data as Ramo[]) ?? [])
      setSecoes((s.data as SecaoLite[]) ?? [])
      setPatrulhas((p.data as PatrulhaLite[]) ?? [])
    })
  }, [empresaId])

  const secoesFiltradas = useMemo(() => {
    if (!filtroRamo) return secoes
    return secoes.filter((s) => s.ramo === Number(filtroRamo))
  }, [secoes, filtroRamo])

  const patrulhasFiltradas = useMemo(() => {
    let list = patrulhas
    if (filtroRamo) list = list.filter((p) => p.ramo === Number(filtroRamo))
    if (filtroSecao) list = list.filter((p) => p.secao === Number(filtroSecao))
    return list
  }, [patrulhas, filtroRamo, filtroSecao])

  useEffect(() => {
    if (!empresaId) {
      setRows([])
      setLoading(false)
      return
    }
    // Só consulta após clicar em Consultar (evita tráfego ao abrir / ao digitar).
    if (consultaTick <= 0) {
      setRows([])
      setLoading(false)
      setError(null)
      return
    }

    let mounted = true
    void (async () => {
      setLoading(true)
      setPage(1)
      let query = supabase
        .from('associados')
        .select(
          'associado_id, registro, registro_identificador, nome, data_nascimento, celular, responsavel_fonecelular, email, ativo, registro_provisorio, ramo, secao, patrulha_matilha, empresa_id',
        )
        .eq('empresa_id', empresaId)
        .order('nome')
        .limit(500)

      const term = q.trim()
      if (term) {
        if (/^\d+$/.test(term)) {
          query = query.eq('registro', Number(term))
        } else {
          query = query.ilike('nome', `%${term}%`)
        }
      }
      if (filtroRamo) query = query.eq('ramo', Number(filtroRamo))
      if (filtroSecao) query = query.eq('secao', Number(filtroSecao))
      if (filtroPatrulha) {
        query = query.eq('patrulha_matilha', Number(filtroPatrulha))
      }
      if (filtroAtivo === 'ativos') query = query.eq('ativo', true)
      if (filtroAtivo === 'inativos') query = query.eq('ativo', false)

      const { data, error: queryError } = await query
      if (!mounted) return

      if (queryError) {
        setError(queryError.message)
        setRows([])
      } else {
        setError(null)
        setRows((data as Associado[]) ?? [])
      }
      setLoading(false)
    })()

    return () => {
      mounted = false
    }
    // Critérios lidos no clique; não reconsultar a cada tecla/filtro.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- consultaTick/reloadToken
  }, [empresaId, consultaTick, reloadToken])

  async function handleImportFile(file: File | null) {
    if (!file || !empresaId) return
    const confirmed = await toast.confirm({
      title: 'Importar Excel?',
      message:
        'Deseja importar os associados deste arquivo?\n\n' +
        'Registros já cadastrados neste grupo serão ignorados (não atualiza).\n' +
        'Beneficiários receberão o tipo de mensalidade do cadastro (se houver).\n' +
        'Também serão criados logins (nº registro / senha = data de nascimento sem barras, ' +
        'ou o próprio registro se não houver data) ' +
        'com acesso a Dashboard, Portal da Transparência, Conquistas e Atividades.',
      confirmLabel: 'Sim, importar',
      cancelLabel: 'Não',
    })
    if (!confirmed) {
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setImporting(true)
    setImportResult(null)
    setError(null)
    try {
      const buffer = await file.arrayBuffer()
      const result = await importAssociadosFromPaxtuExcel(
        supabase,
        empresaId,
        buffer,
      )
      setImportResult(result)
      setReloadToken((n) => n + 1)
      const extra = [
        result.updated > 0
          ? `${result.updated} validade(s) atualizada(s)`
          : '',
        result.skipped > 0
          ? `${result.skipped} já cadastrado(s) ignorado(s)`
          : '',
        result.createdLookups > 0
          ? `${result.createdLookups} cadastro(s) auxiliar(es)`
          : '',
        result.createdUsers > 0
          ? `${result.createdUsers} usuário(s) criado(s)`
          : '',
        result.usersFailed > 0
          ? `${result.usersFailed} login(s) com falha`
          : '',
      ]
        .filter(Boolean)
        .join(', ')
      const extraMsg = extra ? ` ${extra}.` : ''
      if (result.failed.length === 0 && result.usersFailed === 0) {
        toast.success(
          'Importação concluída',
          `${result.inserted} novo(s)${
            result.updated > 0
              ? `, ${result.updated} validade(s) atualizada(s)`
              : ''
          }${
            result.skipped > 0
              ? `, ${result.skipped} já cadastrado(s) ignorado(s)`
              : ''
          }.${extraMsg}`,
        )
      } else {
        toast.error(
          'Importação com pendências',
          `${result.failed.length} linha(s) / ${result.usersFailed} login(s) com falha.${extraMsg}`,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível importar o arquivo Excel.',
      )
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  useEffect(() => {
    if (!printAssembleiaRef.current || !assembleia) return
    printAssembleiaRef.current = false
    document.body.classList.add('print-lista-assembleia')
    const cleanup = () => {
      document.body.classList.remove('print-lista-assembleia')
      window.removeEventListener('afterprint', cleanup)
    }
    window.addEventListener('afterprint', cleanup)
    window.print()
  }, [assembleia])

  async function imprimirListaAssembleia() {
    if (!empresaId || printingAssembleia) return
    setPrintingAssembleia(true)
    setError(null)
    try {
      const hoje = hojeIso()
      const [catRes, assocRes, atrasoRes] = await Promise.all([
        supabase.from('categoria').select('categoria_id, nome'),
        supabase
          .from('associados')
          .select('associado_id, registro, nome, categoria, isento, ramo, secao, ativo')
          .eq('empresa_id', empresaId)
          .or('ativo.is.null,ativo.eq.true')
          .order('nome')
          .limit(5000),
        supabase
          .from('receitas')
          .select('associado_id')
          .eq('empresa_id', empresaId)
          .eq('receita_origem', RECEITA_ORIGEM.MENSALIDADE)
          .gt('receita_saldo', 0)
          .lt('receita_vencimento', hoje)
          .not('associado_id', 'is', null)
          .limit(5000),
      ])

      if (catRes.error) throw new Error(catRes.error.message)
      if (assocRes.error) throw new Error(assocRes.error.message)
      if (atrasoRes.error) throw new Error(atrasoRes.error.message)

      const catMap = new Map(
        ((catRes.data ?? []) as { categoria_id: number; nome: string }[]).map(
          (c) => [c.categoria_id, c.nome],
        ),
      )
      const atrasados = new Set(
        ((atrasoRes.data ?? []) as { associado_id: number | null }[])
          .map((r) => r.associado_id)
          .filter((id): id is number => id != null),
      )

      const beneficiarios: AssembleiaPessoa[] = []
      const voluntarios: AssembleiaPessoa[] = []

      type Row = {
        associado_id: number
        registro: number | null
        nome: string | null
        categoria: number | null
        isento: boolean | null
        ramo: number | null
        secao: number | null
      }

      for (const row of (assocRes.data as Row[]) ?? []) {
        const catNome =
          row.categoria != null ? (catMap.get(row.categoria) ?? null) : null
        const pessoa: AssembleiaPessoa = {
          associado_id: row.associado_id,
          registro: row.registro,
          nome: row.nome?.trim() || `Associado #${row.associado_id}`,
          ramo:
            row.ramo != null
              ? (ramos.find((r) => r.ramo_id === row.ramo)?.nome ??
                `Ramo ${row.ramo}`)
              : '—',
          secao:
            row.secao != null
              ? (secoes.find((s) => s.secao_id === row.secao)?.nome ??
                `Seção ${row.secao}`)
              : '—',
        }
        if (categoriaEhBeneficiario(catNome)) {
          const emDia = row.isento === true || !atrasados.has(row.associado_id)
          if (emDia) beneficiarios.push(pessoa)
        } else {
          voluntarios.push(pessoa)
        }
      }

      beneficiarios.sort(sortNome)
      voluntarios.sort(sortNome)
      printAssembleiaRef.current = true
      setAssembleia({
        geradaEm: new Date().toLocaleString('pt-BR'),
        beneficiarios,
        voluntarios,
      })
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível montar a lista de assembleia.',
      )
    } finally {
      setPrintingAssembleia(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const pageSafe = Math.min(page, totalPages)
  const pageRows = useMemo(() => {
    const start = (pageSafe - 1) * pageSize
    return rows.slice(start, start + pageSize)
  }, [rows, pageSafe, pageSize])

  const ramoMap = useMemo(
    () => new Map(ramos.map((item) => [item.ramo_id, item.nome])),
    [ramos],
  )
  const secaoMap = useMemo(
    () => new Map(secoes.map((item) => [item.secao_id, item.nome])),
    [secoes],
  )
  const patrulhaMap = useMemo(
    () => new Map(patrulhas.map((item) => [item.secaonome_id, item.nome])),
    [patrulhas],
  )

  if (!empresaId) {
    return (
      <section className="panel">
        <p className="muted">
          Seu usuário precisa estar vinculado a um grupo escoteiro.
        </p>
      </section>
    )
  }

  return (
    <>
      <header className="page-header no-print">
        <div>
          <h2>Associados</h2>
          <p>
            Membros do grupo <strong>{empresa?.nome}</strong>
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-soft"
            disabled={printingAssembleia || importing}
            onClick={() => void imprimirListaAssembleia()}
          >
            {printingAssembleia ? 'Montando lista…' : 'Lista assembleia'}
          </button>
          {canWrite ? (
            <div className="page-header-actions actions-pair">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                hidden
                onChange={(e) =>
                  void handleImportFile(e.target.files?.[0] ?? null)
                }
              />
              <button
                type="button"
                className="btn btn-excel btn-with-icon"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
              >
                <ExcelIcon />
                {importing ? 'Importando…' : 'Importar Excel'}
              </button>
              <Link
                className="btn btn-primary btn-with-icon"
                to="/associados/novo"
              >
                <AddIcon />
                Novo associado
              </Link>
            </div>
          ) : null}
        </div>
      </header>

      <WaitingOverlay
        open={importing || printingAssembleia}
        title={
          printingAssembleia
            ? 'Montando lista de assembleia'
            : 'Aguarde — importação em andamento'
        }
        message={
          printingAssembleia
            ? 'Separando beneficiários com mensalidade em dia e voluntários…'
            : 'Lendo o arquivo Excel e gravando os associados. Isso pode levar alguns instantes…'
        }
      />

      {assembleia ? (
        <section className="print-only lista-assembleia-print">
          <h2>Lista de assembleia</h2>
          <p>
            <strong>{empresa?.nome}</strong>
            {' · '}
            {assembleia.geradaEm}
          </p>
          <p>
            Beneficiários ativos com mensalidade em dia (isentos ou sem título
            vencido em aberto) e todos os voluntários ativos.
          </p>

          <h3>Beneficiários ({assembleia.beneficiarios.length})</h3>
          <AssembleiaTabela pessoas={assembleia.beneficiarios} />

          <h3>Voluntários ({assembleia.voluntarios.length})</h3>
          <AssembleiaTabela pessoas={assembleia.voluntarios} />
        </section>
      ) : null}

      <section className="panel no-print">
        <div className="toolbar filtros-associados">
          <input
            className="input"
            placeholder="Buscar por nome ou registro…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                setConsultaTick((n) => n + 1)
              }
            }}
          />
          <select
            className="select"
            value={filtroRamo}
            onChange={(e) => {
              setFiltroRamo(e.target.value)
              setFiltroSecao('')
              setFiltroPatrulha('')
            }}
          >
            <option value="">Todos os ramos</option>
            {ramos.map((ramo) => (
              <option key={ramo.ramo_id} value={ramo.ramo_id}>
                {ramo.nome}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={filtroSecao}
            onChange={(e) => {
              setFiltroSecao(e.target.value)
              setFiltroPatrulha('')
            }}
          >
            <option value="">Todas as seções</option>
            {secoesFiltradas.map((secao) => (
              <option key={secao.secao_id} value={secao.secao_id}>
                {secao.nome}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={filtroPatrulha}
            onChange={(e) => setFiltroPatrulha(e.target.value)}
          >
            <option value="">Todas as patrulhas</option>
            {patrulhasFiltradas.map((item) => (
              <option key={item.secaonome_id} value={item.secaonome_id}>
                {item.nome}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={filtroAtivo}
            onChange={(e) =>
              setFiltroAtivo(e.target.value as 'todos' | 'ativos' | 'inativos')
            }
          >
            <option value="ativos">Somente ativos</option>
            <option value="inativos">Somente inativos</option>
            <option value="todos">Todos</option>
          </select>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading}
            onClick={() => setConsultaTick((n) => n + 1)}
          >
            Consultar
          </button>
        </div>

        {error ? (
          <AlertMessage tone="error" title="Não foi possível carregar">
            {error}
          </AlertMessage>
        ) : null}

        {importResult ? (
          <AlertMessage
            tone={
              importResult.failed.length || importResult.usersFailed
                ? 'error'
                : 'success'
            }
            title="Importação concluída"
          >
            <p>
              {importResult.inserted} novo(s)
              {importResult.updated
                ? `, ${importResult.updated} validade(s) do registro atualizada(s)`
                : ''}
              {importResult.skipped
                ? `, ${importResult.skipped} já cadastrado(s) ignorado(s)`
                : ''}
              {importResult.createdLookups
                ? `, ${importResult.createdLookups} cadastro(s) auxiliar(es) criado(s)`
                : ''}
              {importResult.createdUsers
                ? `, ${importResult.createdUsers} usuário(s) criado(s)`
                : ''}
              {importResult.usersSkipped
                ? `, ${importResult.usersSkipped} login(s) já existente(s)/sem data`
                : ''}
              {importResult.usersFailed
                ? `, ${importResult.usersFailed} login(s) com falha`
                : ''}
              {importResult.failed.length
                ? `, ${importResult.failed.length} com erro`
                : ''}{' '}
              (de {importResult.total} linha(s)).
            </p>
            {importResult.novos.length ? (
              <>
                <p style={{ margin: '0.75rem 0 0.35rem' }}>
                  Novos associados incluídos ({importResult.novos.length}):
                </p>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '1.1rem',
                    maxHeight: '16rem',
                    overflow: 'auto',
                  }}
                >
                  {[...importResult.novos]
                    .sort((a, b) =>
                      a.nome.localeCompare(b.nome, 'pt-BR'),
                    )
                    .map((item) => (
                      <li key={`${item.registro}-${item.nome}`}>
                        {item.registro} — {item.nome}
                      </li>
                    ))}
                </ul>
              </>
            ) : null}
            {importResult.userErrors.length ? (
              <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
                {importResult.userErrors.map((item) => (
                  <li key={`user-${item.nome}-${item.motivo}`}>
                    Login {item.nome}: {item.motivo}
                  </li>
                ))}
              </ul>
            ) : null}
            {importResult.failed.length ? (
              <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
                {importResult.failed.slice(0, 20).map((item) => (
                  <li key={`${item.nome}-${item.motivo}`}>
                    {item.nome}: {item.motivo}
                  </li>
                ))}
                {importResult.failed.length > 20 ? (
                  <li>…e mais {importResult.failed.length - 20}</li>
                ) : null}
              </ul>
            ) : null}
          </AlertMessage>
        ) : null}

        <p className="field-hint" style={{ marginBottom: '0.75rem' }}>
          {loading
            ? 'Carregando…'
            : consultaTick <= 0
              ? 'Informe os filtros e clique em Consultar.'
              : `${rows.length} associado(s) encontrado(s)${
                  rows.length > pageSize
                    ? ` · página ${pageSafe} de ${totalPages}`
                    : ''
                }`}
        </p>

        {loading ? (
          <div className="loading">Carregando associados…</div>
        ) : consultaTick <= 0 ? (
          <div className="empty">
            A lista não é carregada ao abrir a tela. Informe nome, registro ou
            filtros e clique em Consultar.
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">
            Nenhum associado encontrado com esses critérios.
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th></th>
                    <th>Registro</th>
                    <th>Nome</th>
                    <th>Tipo</th>
                    <th>Idade</th>
                    <th>Ramo</th>
                    <th>Seção</th>
                    <th>Patrulha</th>
                    <th>Contato</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => (
                    <tr key={row.associado_id}>
                      <td>
                        <Link
                          className="btn btn-soft"
                          to={`/associados/${row.associado_id}`}
                        >
                          Abrir
                        </Link>
                      </td>
                      <td>
                        {row.registro}
                        {row.registro_identificador
                          ? `-${row.registro_identificador}`
                          : ''}
                      </td>
                      <td>
                        {row.nome}{' '}
                        {row.ativo === false ? (
                          <span className="badge">Inativo</span>
                        ) : null}
                      </td>
                      <td>
                        {row.registro_provisorio ? (
                          <RegistroProvisorioBadge provisorio />
                        ) : (
                          <span className="muted">Definitivo</span>
                        )}
                      </td>
                      <td>{idadeFromNascimento(row.data_nascimento)}</td>
                      <td>{(row.ramo && ramoMap.get(row.ramo)) || '—'}</td>
                      <td>{(row.secao && secaoMap.get(row.secao)) || '—'}</td>
                      <td>
                        {(row.patrulha_matilha &&
                          patrulhaMap.get(row.patrulha_matilha)) ||
                          '—'}
                      </td>
                      <td>{row.celular || row.email || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 ? (
              <div className="pagination">
                <button
                  type="button"
                  className="btn btn-soft"
                  disabled={pageSafe <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </button>
                <span className="pagination-info">
                  Página {pageSafe} de {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-soft"
                  disabled={pageSafe >= totalPages}
                  onClick={() =>
                    setPage((p) => Math.min(totalPages, p + 1))
                  }
                >
                  Próxima
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  )
}
