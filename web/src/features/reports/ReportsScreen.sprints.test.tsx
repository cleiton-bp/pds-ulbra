// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider, useParams } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CardSprintViewModel,
  CreateTeamCardRequest,
  ProjectViewModel,
  ReportDetailViewModel,
  ReportStateCountViewModel,
  ReportSummaryViewModel,
  SprintViewModel,
} from '@/contracts'
import type { RealtimeHandlers, ReportListOptions, ReportPage } from '@/data'
import { PanelError } from '@/data/errors'
import { ReportsScreen } from '@/features/reports/ReportsScreen'
import { Toaster } from '@/shared/components/Toaster'
import { TooltipProvider } from '@/shared/components/Tooltip'
import { useToastStore } from '@/shared/components/toastStore'
import { abrirMenuDaBarra } from '@/test/barraDeFiltros'
import { escolherNoSelect, instalarRemendosDoRadix } from '@/test/radixNoJsdom'

/**
 * O QUE ESTES TESTES TRAVAM: a tela de Trabalho com as sprints ligadas — a ligacao entre
 * a tela, o "Novo card" e as sprints. O que mora dentro dos dialogos de iniciar e de
 * concluir (as datas, o destino de cada um) e o Backlog por dentro ficam em
 * `sprints/sprints.test.tsx`; o dialogo "Novo card" sem as sprints, em `TeamCards.test.tsx`.
 *
 * - **O card novo diz onde entra** ("Entra em", S-02): o backlog de saida no "Novo card"
 *   do topo, a sprint em andamento no "Mais detalhes" de uma coluna do quadro, e a
 *   concluida nunca. A escolhida vai no proprio pedido (`SprintPublicId`); o backlog nao
 *   leva sprint nenhuma.
 * - **O aviso diz onde o card foi parar** (S-02, L-05). No quadro, o card que nasce fora
 *   da sprint em andamento nao aparece ali: o aviso diz isso e oferece "Levar para a
 *   Sprint 2", que o poe na sprint e no quadro — ou mostra o erro. Na lista, "criado no
 *   backlog." ou "criado na Sprint 3.", com "Abrir".
 * - **O filtro "Sprint" da Lista tem as concluidas** (decisao 83, S-06), num grupo
 *   proprio depois das abertas, lidas a parte (`closed`) so com a Lista na tela — o
 *   quadro, o Backlog e o card novo leem so as abertas. A concluida escolhida fica
 *   lembrada na aba; a sprint concluida com o filtro nela continua no filtro, agora no
 *   grupo; a apagada sai; e, falhando a leitura com as concluidas, o menu fica com as
 *   abertas.
 * - **O quadro sem sprint em andamento** (S-13) explica por que esta vazio, esconde o que
 *   ali nao serve (a busca, os filtros, a dica, as raias) e oferece iniciar a proxima ou
 *   ir ao Backlog.
 * - **As sprints que nao carregaram** (S-14) viram um aviso com "Tentar de novo", no
 *   quadro e no Backlog — e nao um carregando para sempre.
 * - **Concluir pela barra do quadro** (S-16) termina num aviso que oferece iniciar a
 *   proxima, e o botao abre o dialogo de iniciar.
 */
const dublê = vi.hoisted(() => ({
  listar:
    vi.fn<
      (
        publicId: string,
        page: number,
        state?: string | null,
        archived?: boolean,
        options?: ReportListOptions,
      ) => Promise<ReportPage>
    >(),
  contar: vi.fn(),
  criar:
    vi.fn<(publicId: string, request: CreateTeamCardRequest) => Promise<ReportDetailViewModel>>(),
  porNaSprint: vi.fn(),
  ciclo: vi.fn(),
  time: vi.fn(),
  prioridades: vi.fn(),
  etiquetas: vi.fn(),
  listarSprints:
    vi.fn<(publicId: string, options?: { closed?: boolean }) => Promise<SprintViewModel[]>>(),
  iniciar: vi.fn(),
  concluir: vi.fn(),
}))

/** A conexao em tempo real de mentira: guarda quem ouve, e o teste manda os avisos. */
const aoVivo = vi.hoisted(() => {
  const estado: { handlers: RealtimeHandlers | null } = { handlers: null }
  return {
    estado,
    conectar: (_projeto: string, handlers: RealtimeHandlers) => {
      estado.handlers = handlers
      return { stop: async () => {} }
    },
  }
})

vi.mock('@/data', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data')>()

  return {
    ...real,
    projectReportService: {
      listReports: dublê.listar,
      listReportCounts: dublê.contar,
      createTeamCard: dublê.criar,
      setSprint: dublê.porNaSprint,
    },
    realtimeService: { connectWork: aoVivo.conectar },
    projectCycleSettingsService: { getCycleSettings: dublê.ciclo },
    projectTeamService: { listMembers: dublê.time },
    projectPriorityService: { listPriorities: dublê.prioridades },
    projectLabelService: { listLabels: dublê.etiquetas },
    sprintService: {
      listSprints: dublê.listarSprints,
      startSprint: dublê.iniciar,
      closeSprint: dublê.concluir,
      createSprint: vi.fn(),
      updateSprint: vi.fn(),
      deleteSprint: vi.fn(),
    },
  }
})

function projeto(publicId: string): ProjectViewModel {
  return {
    PublicId: publicId,
    Name: 'Loja',
    Status: 'Active',
    CreatedAt: '2026-08-01T12:00:00.000Z',
    UpdatedAt: '2026-08-01T12:00:00.000Z',
    Account: { PublicId: 'conta-1', Name: 'Conta' },
    Role: 'Administrator',
    IsAccountOwner: true,
    LastReportReceivedAt: null,
    LastActivityAt: null,
  }
}

function ProjetoDaRota() {
  const { publicId = '' } = useParams()
  return <Outlet context={{ project: projeto(publicId) }} />
}

/** O card aberto, so pelo endereco: e o que o "Abrir" do aviso muda. */
function CardAberto() {
  const { reportPublicId = '' } = useParams()
  return <p>Card aberto: {reportPublicId}</p>
}

/** A tela, com a vista lembrada (lista, quadro ou backlog) e os avisos, como no app. */
function montar(vista?: 'lista' | 'quadro' | 'backlog' | 'concluidas') {
  if (vista) window.localStorage.setItem('pds.web.trabalho.vista.p-1', vista)
  const router = createMemoryRouter(
    [
      {
        path: '/p/:publicId',
        element: <ProjetoDaRota />,
        children: [
          {
            path: '',
            element: <ReportsScreen />,
            children: [{ path: ':reportPublicId', element: <CardAberto /> }],
          },
        ],
      },
    ],
    { initialEntries: ['/p/p-1'] },
  )
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
      <Toaster />
    </TooltipProvider>,
  )
  return router
}

function coluna(id: string, nome: string, total: number): ReportStateCountViewModel {
  return { StatePublicId: id, StateName: nome, IsActive: true, ClosesReport: false, Total: total }
}

const COLUNAS = [coluna('e-1', 'A fazer', 1), coluna('e-2', 'Fazendo', 0)]

function sprint(
  extra: Partial<SprintViewModel> & Pick<SprintViewModel, 'PublicId' | 'Number' | 'Name' | 'State'>,
): SprintViewModel {
  return {
    Goal: null,
    StartsOn: '2026-10-05',
    EndsOn: '2026-10-18',
    StartedAt: null,
    ClosedAt: null,
    Cards: 0,
    DoneCards: 0,
    Points: 0,
    DonePoints: 0,
    ...extra,
  }
}

const SPRINT_1 = sprint({
  PublicId: 'sp-1',
  Number: 1,
  Name: 'Sprint 1',
  State: 'Closed',
  StartsOn: '2026-09-21',
  EndsOn: '2026-10-04',
  StartedAt: '2026-09-21T12:00:00.000Z',
  ClosedAt: '2026-10-04T20:00:00.000Z',
})
const SPRINT_2 = sprint({
  PublicId: 'sp-2',
  Number: 2,
  Name: 'Sprint 2',
  State: 'Active',
  StartedAt: '2026-10-05T12:00:00.000Z',
  Cards: 3,
  DoneCards: 1,
})
const SPRINT_3 = sprint({
  PublicId: 'sp-3',
  Number: 3,
  Name: 'Sprint 3',
  State: 'Planned',
  StartsOn: '2026-10-19',
  EndsOn: '2026-11-01',
})
/** A Sprint 2 depois de concluida. */
const SPRINT_2_CONCLUIDA: SprintViewModel = {
  ...SPRINT_2,
  State: 'Closed',
  ClosedAt: '2026-10-08T15:00:00.000Z',
}

/** A sprint como o card a carrega. */
const daSprint = (item: SprintViewModel): CardSprintViewModel => ({
  PublicId: item.PublicId,
  Name: item.Name,
  State: item.State,
})

/**
 * As sprints do projeto: as que nao fecharam, sempre; as concluidas, depois delas, so
 * quando pedidas (`closed`) — como a API.
 */
function sprintsDoProjeto(abertas: SprintViewModel[], concluidas: SprintViewModel[] = []) {
  dublê.listarSprints.mockImplementation(async (_projeto, opcoes) =>
    opcoes?.closed ? [...abertas, ...concluidas] : abertas,
  )
}

function cardDoTime(
  publicId: string,
  titulo: string,
  extra: Partial<ReportSummaryViewModel> = {},
): ReportSummaryViewModel {
  return {
    PublicId: publicId,
    Kind: 'Team',
    Number: 7,
    Title: titulo,
    ReporterTitle: null,
    TrackingCode: null,
    Type: null,
    Text: null,
    Route: null,
    Origin: null,
    StatePublicId: 'e-1',
    StateName: 'A fazer',
    PublicStageLabel: null,
    AcceptsQuestions: null,
    PublicStageDueAt: null,
    ArchivedAt: null,
    CreatedAt: '2026-10-02T12:00:00.000Z',
    Assignee: null,
    Priority: null,
    Labels: [],
    DueDate: null,
    CommentCount: 0,
    AttachmentCount: 0,
    Closed: false,
    ClosureConfirmed: false,
    BlockedOrigin: false,
    Finished: false,
    Parent: null,
    SubtaskCount: 0,
    SubtasksDone: 0,
    BlockedBy: [],
    DuplicateOf: null,
    DuplicateReporters: 0,
    Sprint: null,
    StoryPoints: null,
    UpdatedAt: '2026-10-03T12:00:00.000Z',
    ...extra,
  }
}

function aberto(resumo: ReportSummaryViewModel): ReportDetailViewModel {
  return {
    ...resumo,
    Description: null,
    Answers: null,
    CreatedByName: 'Ana',
    CanArchive: true,
    ArchiveCloses: false,
    Closure: null,
    InfoRequest: null,
    CanAskInfo: false,
    CanWriteToReporter: true,
    ModerationState: 'Pending',
    Contexts: [],
    Reopenings: [],
  }
}

/** O card que ja esta no trabalho: na lista, e na coluna "A fazer" da Sprint 2. */
const NA_SPRINT = cardDoTime('t-1', 'Revisar o checkout', {
  Number: 30,
  Sprint: daSprint(SPRINT_2),
})

/**
 * A lista e cada coluna do quadro respondem o que o teste pos; as listas do Backlog vem
 * vazias.
 */
function cardsNaTela({
  lista = [NA_SPRINT],
  quadro = { 'e-1': [NA_SPRINT] },
}: {
  lista?: ReportSummaryViewModel[]
  quadro?: Record<string, ReportSummaryViewModel[]>
} = {}) {
  dublê.listar.mockImplementation(async (_projeto, _pagina, estado, _arquivados, opcoes) => {
    if (opcoes?.order === 'board') {
      const reports = quadro[estado ?? ''] ?? []
      return { reports, total: reports.length }
    }
    if (opcoes?.order === 'backlog') return { reports: [], total: 0 }
    return { reports: lista, total: lista.length }
  })
}

/**
 * O card novo como a API devolve: com o titulo, a coluna e a sprint do pedido, e o
 * numero seguinte a cada criacao (o primeiro e o #40).
 */
function criarCards() {
  let numero = 40
  dublê.criar.mockImplementation(async (_projeto, pedido) => {
    const sprintDoCard = [SPRINT_2, SPRINT_3].find(
      (item) => item.PublicId === pedido.SprintPublicId,
    )
    const estado = pedido.StatePublicId ?? 'e-1'
    const n = numero++
    return aberto(
      cardDoTime(`t-${n}`, pedido.Title, {
        Number: n,
        StatePublicId: estado,
        StateName: COLUNAS.find((item) => item.StatePublicId === estado)?.StateName ?? null,
        Sprint: sprintDoCard ? daSprint(sprintDoCard) : null,
      }),
    )
  })
}

// A caixa de escolha e o menu desenham a propria lista, e o jsdom nao tem o que eles
// usam para abrir.
instalarRemendosDoRadix()

beforeEach(() => {
  for (const mock of Object.values(dublê)) mock.mockReset()
  // A vista e as raias ficam neste navegador; os filtros, na aba.
  window.localStorage.clear()
  // Estes testes sao da tabela corrida: a lista em blocos tem os testes dela.
  window.localStorage.setItem('pds.web.trabalho.lista-blocos', 'none')
  window.localStorage.setItem('pds.web.trabalho.lista-blocos.sprints', 'none')
  window.sessionStorage.clear()
  useToastStore.setState({ toasts: [] })
  aoVivo.estado.handlers = null
  // As sprints ligadas no Ciclo, com sprints de duas semanas.
  dublê.ciclo.mockResolvedValue({
    LastColumnVisibleDays: 14,
    DueSoonDays: 2,
    SprintsEnabled: true,
    SprintLengthWeeks: 2,
  })
  dublê.contar.mockResolvedValue(COLUNAS)
  dublê.time.mockResolvedValue([])
  dublê.prioridades.mockResolvedValue([])
  dublê.etiquetas.mockResolvedValue([])
  sprintsDoProjeto([SPRINT_2, SPRINT_3], [SPRINT_1])
  cardsNaTela()
  criarCards()
})

afterEach(() => {
  cleanup()
  // O teste que fixa o dia finge so o `Date`.
  vi.useRealTimers()
})

/** Abre um menu da barra de filtros (os campos de lista, pelo "Filtrar"). */
const abrirMenu = abrirMenuDaBarra

/** Abre a caixa de escolha (o Radix abre no `pointerdown`) e devolve os nomes das opcoes. */
function abrirEscolha(campo: HTMLElement) {
  fireEvent.pointerDown(campo, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  return () => screen.getAllByRole('option').map((opcao) => opcao.textContent)
}

/** As leituras da Lista: as do quadro e as do Backlog levam a ordem delas. */
const leiturasDaLista = () =>
  dublê.listar.mock.calls.filter((chamada) => chamada[4]?.order === undefined)
/** Quantas vezes as sprints foram lidas com as concluidas. */
const leiturasComConcluidas = () =>
  dublê.listarSprints.mock.calls.filter(([, opcoes]) => opcoes?.closed === true).length

/** O aviso com esta frase, como a pessoa o ve: a frase e os botoes dele. */
async function aviso(frase: string) {
  const texto = await screen.findByText(frase)
  return texto.closest('[role="status"], [role="alert"]') as HTMLElement
}

/** Espera o dialogo fechar: aberto, ele esconde o resto da pagina do leitor de tela. */
async function semDialogo() {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

/** A Lista pronta, com as sprints lidas: o menu "Sprint" so aparece com elas. */
async function listaPronta() {
  await screen.findByRole('link', { name: 'Revisar o checkout' })
  await screen.findByRole('button', { name: /^Filtrar/ })
}

/** O quadro pronto, com a sprint em andamento em cima. */
async function quadroPronto() {
  await screen.findByRole('region', { name: 'Sprint em andamento: Sprint 2' })
  const aFazer = await screen.findByRole('region', { name: 'A fazer' })
  await within(aFazer).findByText('Revisar o checkout')
  return aFazer
}

describe('o card novo, com as sprints ligadas', () => {
  it('o "Novo card" do topo pergunta onde o card entra: o backlog de saida, a em andamento e as planejadas, e o backlog nao leva sprint', async () => {
    montar()
    await listaPronta()

    fireEvent.click(screen.getByRole('button', { name: 'Novo card' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Novo card' })
    const entraEm = within(dialogo).getByRole('combobox', { name: 'Entra em' })
    expect(entraEm.textContent).toBe('Backlog')

    // A concluida nao recebe card: nem aparece.
    const opcoes = abrirEscolha(entraEm)
    await waitFor(() =>
      expect(opcoes()).toEqual(['Backlog', 'Sprint 2 (em andamento)', 'Sprint 3 (planejada)']),
    )
    fireEvent.click(screen.getByRole('option', { name: 'Backlog' }))

    fireEvent.change(within(dialogo).getByRole('textbox', { name: 'Título' }), {
      target: { value: 'Revisar a ajuda' },
    })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar card' }))

    // O backlog e a ausencia de sprint: o pedido e o de sempre.
    await waitFor(() =>
      expect(dublê.criar).toHaveBeenCalledWith('p-1', {
        Title: 'Revisar a ajuda',
        Description: null,
        StatePublicId: 'e-1',
      }),
    )
  })

  it('pelo "Mais detalhes" de uma coluna do quadro, o card entra de saida na sprint em andamento: o pedido a leva, e o card nasce no quadro', async () => {
    montar('quadro')
    await quadroPronto()
    const fazendo = screen.getByRole('region', { name: 'Fazendo' })

    fireEvent.click(within(fazendo).getByRole('button', { name: 'Criar card em Fazendo' }))
    fireEvent.change(
      within(fazendo).getByRole('textbox', { name: 'Título do card novo em Fazendo' }),
      { target: { value: 'Revisar o frete' } },
    )
    fireEvent.click(within(fazendo).getByRole('button', { name: 'Mais detalhes' }))

    const dialogo = await screen.findByRole('dialog', { name: 'Novo card' })
    expect(within(dialogo).getByRole('combobox', { name: 'Entra em' }).textContent).toBe(
      'Sprint 2 (em andamento)',
    )
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar card' }))

    await waitFor(() =>
      expect(dublê.criar).toHaveBeenCalledWith('p-1', {
        Title: 'Revisar o frete',
        Description: null,
        StatePublicId: 'e-2',
        SprintPublicId: 'sp-2',
      }),
    )
    await semDialogo()
    // Na sprint do quadro, o card esta a vista na coluna de onde veio; o aviso diz onde.
    expect(await within(fazendo).findByText('Revisar o frete')).toBeTruthy()
    const criado = await aviso('#40 criado na Sprint 2.')
    expect(within(criado).getByRole('button', { name: 'Abrir' })).toBeTruthy()
  })

  it('no quadro, o card que nasce no backlog avisa que nao aparece ali, e "Levar para a Sprint 2" o poe na sprint e no quadro', async () => {
    dublê.porNaSprint.mockImplementation(async (_projeto: string, id: string) =>
      cardDoTime(id, 'Trocar o gateway', { Number: 40, Sprint: daSprint(SPRINT_2) }),
    )
    montar('quadro')
    const aFazer = await quadroPronto()

    fireEvent.click(screen.getByRole('button', { name: 'Novo card' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Novo card' })
    expect(within(dialogo).getByRole('combobox', { name: 'Entra em' }).textContent).toBe('Backlog')
    fireEvent.change(within(dialogo).getByRole('textbox', { name: 'Título' }), {
      target: { value: 'Trocar o gateway' },
    })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar card' }))
    await semDialogo()

    // Criado no backlog, ele nao entra no quadro da sprint — e o aviso diz isso.
    const criado = await aviso('#40 criado no backlog, e não aparece no quadro da sprint.')
    expect(within(aFazer).queryByText('Trocar o gateway')).toBeNull()

    fireEvent.click(within(criado).getByRole('button', { name: 'Levar para a Sprint 2' }))
    await waitFor(() =>
      expect(dublê.porNaSprint).toHaveBeenCalledWith('p-1', 't-40', { SprintPublicId: 'sp-2' }),
    )
    expect(await within(aFazer).findByText('Trocar o gateway')).toBeTruthy()
    expect(await aviso('#40 foi para a Sprint 2.')).toBeTruthy()
  })

  it('"Levar para a Sprint 2" que a API recusa mostra o erro, e o card continua fora do quadro', async () => {
    dublê.porNaSprint.mockRejectedValue(new PanelError('A sprint ja foi concluida.', 409))
    montar('quadro')
    const aFazer = await quadroPronto()

    fireEvent.click(screen.getByRole('button', { name: 'Novo card' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Novo card' })
    fireEvent.change(within(dialogo).getByRole('textbox', { name: 'Título' }), {
      target: { value: 'Trocar o gateway' },
    })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar card' }))
    await semDialogo()

    const criado = await aviso('#40 criado no backlog, e não aparece no quadro da sprint.')
    fireEvent.click(within(criado).getByRole('button', { name: 'Levar para a Sprint 2' }))

    // O texto da API, acentuado no painel, num aviso de erro.
    const erro = await screen.findByRole('alert')
    expect(erro.textContent).toContain('A sprint já foi concluída.')
    expect(within(aFazer).queryByText('Trocar o gateway')).toBeNull()
    expect(screen.queryByText('#40 foi para a Sprint 2.')).toBeNull()
  })

  it('na lista, que e a da sprint em andamento: o card do backlog avisa que nao aparece e leva para ela; o da sprint diz onde entrou e "Abrir" abre', async () => {
    const router = montar()
    await listaPronta()

    // De saida, no backlog: fora da lista da sprint, e o aviso oferece leva-lo.
    fireEvent.click(screen.getByRole('button', { name: 'Novo card' }))
    let dialogo = await screen.findByRole('dialog', { name: 'Novo card' })
    fireEvent.change(within(dialogo).getByRole('textbox', { name: 'Título' }), {
      target: { value: 'Revisar a ajuda' },
    })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar card' }))
    await semDialogo()
    const noBacklog = await aviso('#40 criado no backlog, e não aparece na lista da sprint.')
    expect(within(noBacklog).getByRole('button', { name: 'Levar para a Sprint 2' })).toBeTruthy()

    // Na sprint em andamento: o aviso diz onde, e "Abrir" abre.
    fireEvent.click(screen.getByRole('button', { name: 'Novo card' }))
    dialogo = await screen.findByRole('dialog', { name: 'Novo card' })
    fireEvent.change(within(dialogo).getByRole('textbox', { name: 'Título' }), {
      target: { value: 'Medir o checkout' },
    })
    await escolherNoSelect(screen, fireEvent, 'Entra em', 'Sprint 2 (em andamento)')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Criar card' }))
    await waitFor(() =>
      expect(dublê.criar).toHaveBeenLastCalledWith('p-1', {
        Title: 'Medir o checkout',
        Description: null,
        StatePublicId: 'e-1',
        SprintPublicId: 'sp-2',
      }),
    )
    await semDialogo()

    const naSprint = await aviso('#41 criado na Sprint 2.')
    fireEvent.click(within(naSprint).getByRole('button', { name: 'Abrir' }))
    expect(await screen.findByText('Card aberto: t-41')).toBeTruthy()
    expect(router.state.location.pathname).toBe('/p/p-1/t-41')
  })

  it('a lista e a da sprint da tela: le so a sprint em andamento, com a linha dela, e sem filtro nem blocos de sprint', async () => {
    montar('lista')
    await listaPronta()
    expect(screen.getByRole('region', { name: 'Sprint em andamento: Sprint 2' })).toBeTruthy()
    const leiturasDaLista = dublê.listar.mock.calls.filter(
      ([, , , , opcoes]) => opcoes?.order === undefined,
    )
    expect(leiturasDaLista.length).toBeGreaterThan(0)
    expect(leiturasDaLista.every(([, , , , opcoes]) => opcoes?.sprint === 'active')).toBe(true)
    await abrirMenu('Filtrar')
    expect(screen.queryByRole('menuitem', { name: /^Sprint/ })).toBeNull()
  })
})

describe('a aba "Sprints concluídas"', () => {
  it('o quadro, o card novo, a Lista e o Backlog leem so as abertas: as concluidas so quando a aba delas abre', async () => {
    montar('quadro')
    await quadroPronto()
    fireEvent.click(screen.getByRole('tab', { name: /^Backlog/ }))
    expect(await screen.findByRole('list', { name: 'Cards do backlog' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /^Lista/ }))
    await listaPronta()
    expect(leiturasComConcluidas()).toBe(0)

    fireEvent.click(screen.getByRole('tab', { name: 'Sprints concluídas' }))
    expect(await screen.findByRole('heading', { name: /Sprint 1/ })).toBeTruthy()
    expect(leiturasComConcluidas()).toBe(1)
  })

  it('so existe com as sprints ligadas; desligadas, a vista lembrada volta para a Lista', async () => {
    montar('lista')
    await listaPronta()
    expect(
      within(screen.getByRole('tablist', { name: 'Vista' }))
        .getAllByRole('tab')
        .map((aba) => aba.textContent?.replace(/\d+/g, '').trim()),
    ).toEqual(['Lista', 'Quadro', 'Backlog', 'Sprints concluídas'])
    cleanup()

    dublê.ciclo.mockResolvedValue({
      LastColumnVisibleDays: 14,
      DueSoonDays: 2,
      SprintsEnabled: false,
    })
    montar('concluidas')
    await listaPronta()
    expect(screen.queryByRole('tab', { name: 'Sprints concluídas' })).toBeNull()
    expect(screen.getByRole('tab', { name: /^Lista/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('mostra as concluidas, cada uma com o que entregou, e so le os cards dela ao abrir', async () => {
    const entregue = {
      ...NA_SPRINT,
      PublicId: 'r-entregue',
      Title: 'Corrigir o cupom',
      Finished: true,
    }
    dublê.listar.mockImplementation(async (_projeto, _pagina, estado, _arquivados, opcoes) => {
      if (opcoes?.sprint === 'sp-1') return { reports: [entregue], total: 1 }
      if (opcoes?.order === 'board') {
        const reports = estado === 'e-1' ? [NA_SPRINT] : []
        return { reports, total: reports.length }
      }
      if (opcoes?.order === 'backlog') return { reports: [], total: 0 }
      return { reports: [NA_SPRINT], total: 1 }
    })
    const leuASprint1 = () =>
      dublê.listar.mock.calls.some(([, , , , opcoes]) => opcoes?.sprint === 'sp-1')

    montar('concluidas')
    const titulo = await screen.findByRole('heading', { name: /Sprint 1/ })
    expect(titulo.textContent).toContain('concluída')
    // Sem filtro nem vistas salvas: e so para consultar.
    expect(screen.queryByRole('searchbox', { name: 'Buscar cards' })).toBeNull()
    expect(leuASprint1()).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Expandir Sprint 1' }))
    expect(await screen.findByRole('link', { name: 'Corrigir o cupom' })).toBeTruthy()
    expect(leuASprint1()).toBe(true)
  })

  it('sem sprint concluida ainda, diz que ela aparece ali quando terminar', async () => {
    sprintsDoProjeto([SPRINT_2, SPRINT_3], [])
    montar('concluidas')
    expect(
      await screen.findByText(
        'Quando uma sprint for concluída, ela aparece aqui com o que entregou.',
      ),
    ).toBeTruthy()
  })
})

describe('as sprints no quadro e no Backlog', () => {
  it('sem sprint em andamento, o quadro mostra a proxima planejada, com a linha dela, a busca e os filtros', async () => {
    const planejada = { ...SPRINT_2, State: 'Planned' as const, StartedAt: null }
    sprintsDoProjeto([planejada], [SPRINT_1])
    montar('quadro')

    const linha = await screen.findByRole('region', { name: 'Sprint planejada: Sprint 2' })
    expect(within(linha).getByRole('button', { name: 'Iniciar sprint' })).toBeTruthy()
    expect(screen.getByRole('searchbox', { name: 'Buscar cards' })).toBeTruthy()
    await waitFor(() =>
      expect(
        dublê.listar.mock.calls.some(
          ([, , estado, , opcoes]) => estado === 'e-1' && opcoes?.sprint === 'sp-2',
        ),
      ).toBe(true),
    )
  })

  it('a lista da planejada sem cards diz que a sprint nao tem cards e leva ao Backlog, sem o convite para instalar nem "0 de 0"', async () => {
    const planejada = {
      ...SPRINT_2,
      State: 'Planned' as const,
      StartedAt: null,
      Cards: 0,
      DoneCards: 0,
    }
    sprintsDoProjeto([planejada], [SPRINT_1])
    cardsNaTela({ lista: [] })
    montar('lista')

    const linha = await screen.findByRole('region', { name: 'Sprint planejada: Sprint 2' })
    expect(within(linha).getByText('nenhum card ainda')).toBeTruthy()
    expect(within(linha).queryByText(/0 de 0/)).toBeNull()
    expect(await screen.findByText(/ainda não tem cards, e eles vêm do/)).toBeTruthy()
    expect(screen.queryByText('Nada aqui ainda')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Ir para o Backlog' }))
    expect(await screen.findByRole('searchbox', { name: /backlog/i })).toBeTruthy()
  })

  it('"Iniciar sprint" na linha da planejada abre o dialogo com a duracao do projeto; iniciada, o quadro mostra a em andamento', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 8, 10, 0))
    // Sprints de tres semanas neste projeto: o dialogo aberto pela tela usa a do Ciclo.
    dublê.ciclo.mockResolvedValue({
      LastColumnVisibleDays: 14,
      DueSoonDays: 2,
      SprintsEnabled: true,
      SprintLengthWeeks: 3,
    })
    const planejada = { ...SPRINT_2, State: 'Planned' as const, StartedAt: null }
    sprintsDoProjeto([planejada], [SPRINT_1])
    dublê.iniciar.mockImplementation(async () => {
      sprintsDoProjeto([SPRINT_2], [SPRINT_1])
      return SPRINT_2
    })
    montar('quadro')

    const linha = await screen.findByRole('region', { name: 'Sprint planejada: Sprint 2' })
    fireEvent.click(within(linha).getByRole('button', { name: 'Iniciar sprint' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Iniciar Sprint 2' })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Iniciar' }))
    await waitFor(() =>
      expect(dublê.iniciar).toHaveBeenCalledWith(
        'p-1',
        'sp-2',
        expect.objectContaining({
          StartsOn: '2026-10-08',
          EndsOn: '2026-10-28',
          Today: '2026-10-08',
        }),
      ),
    )
    await semDialogo()

    // Iniciada, a tela rele as sprints: o quadro mostra a em andamento.
    await quadroPronto()
    expect(
      dublê.listar.mock.calls.some(
        ([, , estado, , opcoes]) => estado === 'e-1' && opcoes?.sprint === 'active',
      ),
    ).toBe(true)
  })

  it('sem sprint aberta, o quadro mostra o backlog, e o aviso leva a aba Backlog', async () => {
    sprintsDoProjeto([], [SPRINT_1])
    montar('quadro')

    expect(
      await screen.findByText(/Sem sprint aberta, aqui estão os cards do backlog/),
    ).toBeTruthy()
    await waitFor(() =>
      expect(
        dublê.listar.mock.calls.some(
          ([, , estado, , opcoes]) => estado === 'e-1' && opcoes?.sprint === 'none',
        ),
      ).toBe(true),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Backlog' }))
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /^Backlog/ }).getAttribute('aria-selected')).toBe(
        'true',
      ),
    )
    expect(await screen.findByRole('list', { name: 'Cards do backlog' })).toBeTruthy()
    expect(window.localStorage.getItem('pds.web.trabalho.vista.p-1')).toBe('backlog')
  })

  it('no Backlog, o "/" vai a busca dele, a aba diz quantos cards ele tem, e os arquivados ficam no alto da tela', async () => {
    dublê.listar.mockImplementation(async (_projeto, _pagina, _estado, _arquivados, opcoes) => {
      if (opcoes?.order === 'backlog')
        return opcoes.sprint === 'backlog'
          ? { reports: [cardDoTime('t-9', 'Revisar o frete')], total: 17 }
          : { reports: [], total: 0 }
      return { reports: [NA_SPRINT], total: 1 }
    })
    montar('backlog')
    await screen.findByRole('list', { name: 'Cards do backlog' })

    // A aba conta o backlog com o que a leitura dele ja trouxe.
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /^Backlog/ }).textContent).toBe('Backlog17'),
    )

    const busca = screen.getByRole('searchbox', { name: 'Buscar no backlog' })
    expect(busca.getAttribute('aria-keyshortcuts')).toBe('/')
    fireEvent.keyDown(document.body, { key: '/' })
    expect(document.activeElement).toBe(busca)

    // Os arquivados no mesmo lugar da lista e do quadro: o alto da tela, com o Novo card. A
    // linha da busca fica so com ela (o como arrastar e do guia da tela).
    const linha = busca.closest('search') as HTMLElement
    expect(within(linha).queryByRole('button', { name: 'Arquivados' })).toBeNull()
    expect(within(linha).queryByText('Como funciona')).toBeNull()
    const alto = screen.getByRole('button', { name: 'Novo card' }).parentElement as HTMLElement
    expect(within(alto).getByRole('button', { name: 'Arquivados' })).toBeTruthy()
  })

  it('aberta no Backlog, a tela espera o ciclo: nao le a Lista, e le cada lista do Backlog uma vez so', async () => {
    // O ciclo demora a chegar, como numa rede de verdade. Era nesse intervalo que a tela
    // caia na Lista (e a lia) e lia as listas do Backlog duas vezes.
    let entregarCiclo = () => {}
    dublê.ciclo.mockImplementation(
      () =>
        new Promise((resolver) => {
          entregarCiclo = () =>
            resolver({
              LastColumnVisibleDays: 14,
              DueSoonDays: 2,
              SprintsEnabled: true,
              SprintLengthWeeks: 2,
            })
        }),
    )
    montar('backlog')

    // Enquanto ele nao chega, a aba Backlog ja esta marcada, e nada da Lista e lido.
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /^Backlog/ }).getAttribute('aria-selected')).toBe(
        'true',
      ),
    )
    expect(leiturasDaLista()).toHaveLength(0)

    await act(async () => entregarCiclo())
    await screen.findByRole('list', { name: 'Cards do backlog' })

    const doBacklog = dublê.listar.mock.calls.filter((chamada) => chamada[4]?.order === 'backlog')
    expect(doBacklog.map((chamada) => chamada[4]?.sprint).sort()).toEqual([
      'backlog',
      'sp-2',
      'sp-3',
    ])
    expect(leiturasDaLista()).toHaveLength(0)
  })

  it('as sprints que nao carregaram: o quadro diz, sem carregar para sempre, e "Tentar de novo" rele', async () => {
    let falhar = true
    dublê.listarSprints.mockImplementation(async () => {
      if (falhar) throw new PanelError('Erro interno.', 500)
      return [SPRINT_2, SPRINT_3]
    })
    montar('quadro')

    expect(
      await screen.findByText(
        'Não deu para carregar as sprints agora. Nada se perdeu: a falha foi ao consultar.',
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('searchbox', { name: 'Buscar cards' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'A fazer' })).toBeNull()

    falhar = false
    const leituras = dublê.listarSprints.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await quadroPronto()
    expect(dublê.listarSprints.mock.calls.length).toBeGreaterThan(leituras)
    expect(screen.queryByText(/Não deu para carregar as sprints/)).toBeNull()
  })

  it('as sprints que nao carregaram: o Backlog diz, e "Tentar de novo" rele', async () => {
    let falhar = true
    dublê.listarSprints.mockImplementation(async () => {
      if (falhar) throw new PanelError('Erro interno.', 500)
      return [SPRINT_2, SPRINT_3]
    })
    montar('backlog')

    expect(
      await screen.findByText(
        'Não deu para carregar as sprints agora. Nada se perdeu: a falha foi ao consultar.',
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Cards do backlog' })).toBeNull()

    falhar = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('list', { name: 'Cards do backlog' })).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Cards de Sprint 2' })).toBeTruthy()
    expect(screen.queryByText(/Não deu para carregar as sprints/)).toBeNull()
  })

  it('concluir pela barra do quadro: o aviso oferece "Iniciar a Sprint 3", que abre o dialogo de iniciar', async () => {
    dublê.concluir.mockImplementation(async () => {
      sprintsDoProjeto([SPRINT_3], [SPRINT_2_CONCLUIDA, SPRINT_1])
      return { Sprint: SPRINT_2_CONCLUIDA, Moved: 2, Destination: SPRINT_3 }
    })
    montar('quadro')
    await quadroPronto()

    const barra = screen.getByRole('region', { name: 'Sprint em andamento: Sprint 2' })
    fireEvent.click(within(barra).getByRole('button', { name: 'Concluir sprint' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Concluir Sprint 2' })
    // As planejadas vem da tela: o destino de saida e a primeira delas.
    expect(
      within(dialogo).getByRole('combobox', { name: 'Os 2 que não terminaram vão para' })
        .textContent,
    ).toBe('Sprint 3')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Concluir sprint' }))
    await waitFor(() =>
      expect(dublê.concluir).toHaveBeenCalledWith(
        'p-1',
        'sp-2',
        expect.objectContaining({ Destination: 'Sprint', SprintPublicId: 'sp-3' }),
      ),
    )
    await semDialogo()

    // Concluida, a tela rele as sprints: o quadro passa para a planejada que vem.
    expect(await screen.findByRole('region', { name: 'Sprint planejada: Sprint 3' })).toBeTruthy()
    const concluida = await aviso('Sprint 2 concluída. 2 cards foram para a Sprint 3.')
    fireEvent.click(within(concluida).getByRole('button', { name: 'Iniciar a Sprint 3' }))
    expect(await screen.findByRole('dialog', { name: 'Iniciar Sprint 3' })).toBeTruthy()
  })
})
