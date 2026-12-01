import { useEffect, useState } from 'react'
import type {
  ReportStateCountViewModel,
  ReportSummaryViewModel,
  SprintViewModel,
} from '@/contracts'
import { projectReportService, sprintService } from '@/data'
import { Linha } from '@/features/reports/sprints/SprintBacklog'
import { pointsText, sprintDates } from '@/features/reports/sprints/sprintLook'
import { Button } from '@/shared/components/Button'
import { Skeleton } from '@/shared/components/Skeleton'
import { cn } from '@/shared/lib/cn'

/** Quantas sprints aparecem de inicio, e quantas cada "Mostrar mais antigas" traz. */
const POR_VEZ = 10

/** Quantos cards cada sprint mostra ao abrir. Mais que isso, e os outros estao na Lista. */
const PAGE = 100

/** Onde fica quais sprints a pessoa deixou abertas, neste navegador e neste projeto. */
const chaveDasAbertas = (projeto: string) => `pds.web.sprints-concluidas.abertas.${projeto}`

function lerAbertas(projeto: string): ReadonlySet<string> {
  try {
    const lido = JSON.parse(window.localStorage.getItem(chaveDasAbertas(projeto)) ?? '[]')
    return new Set(Array.isArray(lido) ? lido.filter((item) => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

/**
 * **A aba das sprints concluidas.** O historico do que cada sprint entregou, so para ler: a
 * sprint concluida nao recebe card.
 *
 * **So e lida quando a pessoa vem ate aqui.** Antes ela morava no fim do backlog, e o
 * backlog (a tela de todo dia, de planejar) buscava o historico a cada entrada. As mais
 * recentes vem primeiro, de dez em dez, e cada sprint so le os cards dela quando e aberta.
 */
// O respiro do alto (`mt-5`) e o que a barra de busca da nas outras vistas: sem barra aqui,
// a primeira sprint encostava na linha das abas.
export function CompletedSprints({
  projectPublicId,
  colunas,
  soonDays,
  versao,
}: {
  projectPublicId: string
  colunas: ReportStateCountViewModel[] | null
  soonDays: number
  /** Sobe quando algo mudou fora daqui (uma sprint concluida): a lista e relida. */
  versao: number
}) {
  const [sprints, setSprints] = useState<SprintViewModel[] | null>(null)
  const [falhou, setFalhou] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  const [mostrando, setMostrando] = useState(POR_VEZ)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a versao e a tentativa sao gatilhos da releitura
  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const todas = await sprintService.listSprints(projectPublicId, { closed: true })
        if (!vivo) return
        // A API ja manda as concluidas da mais recente para a mais antiga.
        setSprints((todas ?? []).filter((sprint) => sprint.State === 'Closed'))
        setFalhou(false)
      } catch {
        if (vivo) setFalhou(true)
      }
    })()
    return () => {
      vivo = false
    }
  }, [projectPublicId, versao, tentativa])

  const [abertas, setAbertas] = useState(() => lerAbertas(projectPublicId))
  const [projetoDasAbertas, setProjetoDasAbertas] = useState(projectPublicId)
  if (projetoDasAbertas !== projectPublicId) {
    setProjetoDasAbertas(projectPublicId)
    setAbertas(lerAbertas(projectPublicId))
    setSprints(null)
    setMostrando(POR_VEZ)
  }
  function alternar(sprint: string) {
    const novas = new Set(abertas)
    if (novas.has(sprint)) novas.delete(sprint)
    else novas.add(sprint)
    setAbertas(novas)
    try {
      window.localStorage.setItem(chaveDasAbertas(projectPublicId), JSON.stringify([...novas]))
    } catch {
      // Sem onde guardar, a sprint fica aberta ate sair da tela.
    }
  }

  if (falhou && sprints === null) {
    return (
      <div className="mt-5 max-w-170 rounded-xl border border-border bg-surface-raised p-5">
        <p className="mb-3.5 text-body text-fg-muted leading-relaxed">
          Não deu para carregar as sprints concluídas agora. Nada se perdeu: a falha foi ao
          consultar.
        </p>
        <Button onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</Button>
      </div>
    )
  }

  if (sprints === null) {
    return (
      <div className="mt-5 flex max-w-7xl flex-col gap-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  if (sprints.length === 0) {
    return (
      <div className="mt-5 max-w-170 rounded-xl border border-border border-dashed bg-surface-raised p-5">
        <p className="text-detail text-fg-muted leading-relaxed">
          Quando uma sprint for concluída, ela aparece aqui com o que entregou.
        </p>
      </div>
    )
  }

  const visiveis = sprints.slice(0, mostrando)
  return (
    <div className="mt-5 flex max-w-7xl flex-col gap-3">
      {visiveis.map((sprint) => (
        <SprintConcluida
          key={sprint.PublicId}
          projectPublicId={projectPublicId}
          sprint={sprint}
          colunas={colunas}
          soonDays={soonDays}
          versao={versao}
          recolhida={!abertas.has(sprint.PublicId)}
          aoRecolher={() => alternar(sprint.PublicId)}
        />
      ))}
      {sprints.length > visiveis.length && (
        <div>
          <Button onClick={() => setMostrando((n) => n + POR_VEZ)}>Mostrar mais antigas</Button>
        </div>
      )}
    </div>
  )
}

/**
 * Uma sprint concluida: as datas, o objetivo e o que entregou. Comeca recolhida; aberta, le
 * os cards dela, so para ler. O titulo do card abre o card, como nas outras listas.
 */
function SprintConcluida({
  projectPublicId,
  sprint,
  colunas,
  soonDays,
  versao,
  recolhida,
  aoRecolher,
}: {
  projectPublicId: string
  sprint: SprintViewModel
  colunas: ReportStateCountViewModel[] | null
  soonDays: number
  versao: number
  recolhida: boolean
  aoRecolher: () => void
}) {
  const [cartoes, setCartoes] = useState<ReportSummaryViewModel[] | null>(null)
  const [total, setTotal] = useState(0)
  const [falhou, setFalhou] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  // So le quando abre, e de novo a cada mudanca de fora (a versao), enquanto aberta.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a versao e a tentativa sao gatilhos da releitura
  useEffect(() => {
    if (recolhida) return
    let vivo = true
    projectReportService
      .listReports(projectPublicId, 1, null, false, {
        order: 'backlog',
        pageSize: PAGE,
        sprint: sprint.PublicId,
      })
      .then((pagina) => {
        if (!vivo) return
        setCartoes(pagina.reports)
        setTotal(pagina.total)
        setFalhou(false)
      })
      .catch(() => {
        if (vivo) setFalhou(true)
      })
    return () => {
      vivo = false
    }
  }, [projectPublicId, sprint.PublicId, recolhida, versao, tentativa])

  const tituloId = `concluida-${sprint.PublicId}`
  const listaId = `lista-concluida-${sprint.PublicId}`
  const resumo =
    sprint.DonePoints > 0
      ? `${sprint.DoneCards} ${sprint.DoneCards === 1 ? 'card entregue' : 'cards entregues'}, ${pointsText(sprint.DonePoints)}`
      : `${sprint.DoneCards} ${sprint.DoneCards === 1 ? 'card entregue' : 'cards entregues'}`

  return (
    <section
      aria-labelledby={tituloId}
      className="rounded-xl border border-border bg-surface-raised"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 sm:px-3">
        <div className="flex min-w-0 items-start gap-1">
          <button
            type="button"
            aria-expanded={!recolhida}
            aria-controls={listaId}
            aria-label={recolhida ? `Expandir ${sprint.Name}` : `Recolher ${sprint.Name}`}
            onClick={aoRecolher}
            className="alvo-de-toque-icone relative flex size-8 flex-none items-center justify-center rounded-lg text-fg-muted hover:bg-surface-sunken hover:text-fg"
          >
            <svg
              viewBox="0 0 12 12"
              className={cn(
                'size-3 transition-transform duration-320 ease-in-out motion-reduce:transition-none',
                recolhida && '-rotate-90',
              )}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="m3 4.5 3 3 3-3" />
            </svg>
          </button>
          <div className="min-w-0 py-1">
            <h3
              id={tituloId}
              className="flex flex-wrap items-baseline gap-x-2 font-semibold text-body text-fg"
            >
              {sprint.Name}
              <span className="font-normal text-detail text-fg-muted">
                {' '}
                {sprintDates(sprint)}, concluída
              </span>
            </h3>
            {sprint.Goal && <p className="mt-0.5 text-caption text-fg-muted">{sprint.Goal}</p>}
          </div>
        </div>
        <span className="flex-none text-caption text-fg-muted tabular-nums">{resumo}</span>
      </header>

      {/* Abre e fecha devagar, no mesmo tempo e curva das outras listas: a altura anda pela
          linha da grade (de 0fr a 1fr) e os cards esmaecem junto. Depois de aberta uma vez,
          a lista fica no documento, e fechar e so o movimento de volta. */}
      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-320 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none',
          recolhida ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
        )}
        inert={recolhida}
      >
        <div className="min-h-0 overflow-hidden">
          <ul
            id={listaId}
            aria-label={`Cards de ${sprint.Name}`}
            className="divide-y divide-border border-border border-t"
          >
            {falhou && cartoes === null ? (
              <li className="flex flex-wrap items-center gap-3 px-4 py-3 text-detail text-fg-muted">
                Não deu para carregar os cards desta sprint agora.
                <Button size="sm" onClick={() => setTentativa((n) => n + 1)}>
                  Tentar de novo
                </Button>
              </li>
            ) : cartoes === null ? (
              <li className="px-4 py-3">
                <Skeleton className="h-6 w-full" />
              </li>
            ) : cartoes.length === 0 ? (
              <li className="px-4 py-3 text-detail text-fg-muted">
                Nenhum card ficou nesta sprint.
              </li>
            ) : (
              cartoes.map((card) => (
                <li key={card.PublicId}>
                  <Linha card={card} colunas={colunas} soonDays={soonDays} />
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
      {!recolhida && cartoes !== null && total > cartoes.length && (
        <p className="px-4 py-2 text-caption text-fg-muted">
          Mostrando os {cartoes.length} primeiros de {total}. Os outros estão na Lista.
        </p>
      )}
    </section>
  )
}
