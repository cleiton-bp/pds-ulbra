// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider, useParams } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  PanelAttachmentViewModel,
  ProjectViewModel,
  ReportStateCountViewModel,
  ReportSummaryViewModel,
  ReportTypeIcon,
  TeamMemberViewModel,
} from '@/contracts'
import type {
  RealtimeEvent,
  RealtimeHandlers,
  ReportListOptions,
  ReportPage,
  ReportSortField,
} from '@/data'
import { PanelError } from '@/data/errors'
import { ReportDetailRoute } from '@/features/reports/ReportDetailRoute'
import { ReportsScreen } from '@/features/reports/ReportsScreen'
import { TooltipProvider } from '@/shared/components/Tooltip'
import { useToastStore } from '@/shared/components/toastStore'
import { abrirMenuDaBarra, fecharMenuDaBarra, marcadosNoFiltrar } from '@/test/barraDeFiltros'
import { fraseDoHistorico } from '@/test/historicoEmPedacos'
import { escolherNoSelect, instalarRemendosDoRadix } from '@/test/radixNoJsdom'

/**
 * O QUE ESTES TESTES TRAVAM, E POR QUE.
 *
 * Tres deles guardam coisas que ja deram errado neste projeto e nao aparecem
 * lendo o codigo:
 *
 * - **o relato repetido.** A paginacao e por posicao, entao um relato que entra
 *   entre a primeira pagina e a segunda empurra a lista e faz o ultimo de uma
 *   voltar como primeiro da outra. Sem juntar por identificador, ele aparece duas
 *   vezes — e com a mesma chave no React.
 * - **a resposta atrasada do projeto anterior.** Trocar de projeto dispara uma
 *   busca sem cancelar a que estava voando; sem o contador de geracao, a antiga
 *   chega depois e pinta relato de um projeto no endereco de outro.
 * - **abrir grava.** A visualizacao so pode ser registrada no clique. Uma tela
 *   que abrisse os relatos por adiantamento inventaria leituras que ninguem fez,
 *   e a pesquisa nao teria como saber.
 *
 * O quarto e de honestidade com quem usa: falhar ao carregar o contexto nao pode
 * esconder o texto do relato, que a lista ja tinha em maos.
 *
 * O bloco "a lista", no fim, trava a lista como ela ficou: a ordem pela API e
 * lembrada a parte dos filtros, "Em aberto" e as subtarefas, a coluna lembrada e
 * limpa, o lote que alcanca o resto da lista e se desfaz, o card criado que so entra
 * pela frente na lista de sempre, os atalhos, o "Buscando…" e os arquivados — o
 * cabecalho dele diz o porque de cada um.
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
  lugar: vi.fn(),
  ciclo: vi.fn(),
  contar: vi.fn(),
  mover: vi.fn(),
  listarComentarios: vi.fn(),
  comentarInterno: vi.fn(),
  comentarPublico: vi.fn(),
  historico: vi.fn(),
  abrir: vi.fn(),
  encerrar: vi.fn(),
  anexos: vi.fn(),
  atualizar: vi.fn(),
  // O card novo: criar, e o "Levar para a Sprint 2" do aviso.
  criar: vi.fn(),
  porNaSprint: vi.fn(),
  // O responsavel, pelo lote da lista — e de volta, pelo "Desfazer".
  responsavel: vi.fn(),
  // As listas de escolha dos campos do card: so as etiquetas sao olhadas aqui.
  etiquetasDoProjeto: vi.fn(async () => []),
  // O time e as prioridades do card novo, e as sprints com elas ligadas. O time e
  // tambem o do lote: o teste do "Desfazer" poe a Ana nele.
  time: vi.fn(async (): Promise<TeamMemberViewModel[]> => []),
  prioridades: vi.fn(async () => []),
  sprints: vi.fn(async () => []),
}))

/** A conexao em tempo real de mentira: guarda quem ouve, e o teste manda os avisos. */
const aoVivo = vi.hoisted(() => {
  const estado: { handlers: RealtimeHandlers | null } = { handlers: null }
  return {
    estado,
    conectar: vi.fn((_projeto: string, handlers: RealtimeHandlers) => {
      estado.handlers = handlers
      return { stop: async () => {} }
    }),
  }
})
const avisar = (evento: RealtimeEvent) => act(() => aoVivo.estado.handlers?.onEvent(evento))

vi.mock('@/data', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data')>()

  return {
    ...real,
    projectReportService: {
      listReports: dublê.listar,
      openReport: dublê.abrir,
      listReportCounts: dublê.contar,
      moveReport: dublê.mover,
      listComments: dublê.listarComentarios,
      addInternalComment: dublê.comentarInterno,
      addPublicComment: dublê.comentarPublico,
      listReportHistory: dublê.historico,
      listReportHistoryPage: async (
        publicId: string,
        reportPublicId: string,
        opcoes?: { before?: string; limit?: number; returns?: boolean },
      ) => {
        // O historico aos pedacos sai da lista inteira do dublê (o vi.mock roda antes dos imports).
        const { pedacoDoHistorico } = await import('@/test/historicoEmPedacos')
        return pedacoDoHistorico(await dublê.historico(publicId, reportPublicId), opcoes)
      },
      closeReport: dublê.encerrar,
      setPosition: dublê.lugar,
      refreshReport: dublê.atualizar,
      createTeamCard: dublê.criar,
      setSprint: dublê.porNaSprint,
      setAssignee: dublê.responsavel,
      // Os vinculos do card aberto: nenhum, nestes testes.
      listLinks: vi.fn().mockResolvedValue([]),
    },
    realtimeService: { connectWork: aoVivo.conectar },
    projectReportAttachmentService: { listAttachments: dublê.anexos },
    projectCycleSettingsService: { getCycleSettings: dublê.ciclo },
    projectLabelService: { listLabels: dublê.etiquetasDoProjeto },
    projectTeamService: { listMembers: dublê.time },
    projectPriorityService: { listPriorities: dublê.prioridades },
    sprintService: { listSprints: dublê.sprints },
  }
})

/** O papel de quem abre a tela. Administrador por padrao; o teste do membro troca. */
const papel: { atual: ProjectViewModel['Role'] } = { atual: 'Administrator' }

function projeto(publicId: string): ProjectViewModel {
  return {
    PublicId: publicId,
    Name: `Projeto ${publicId}`,
    Status: 'Active',
    CreatedAt: '2026-08-01T12:00:00.000Z',
    UpdatedAt: '2026-08-01T12:00:00.000Z',
    Account: { PublicId: 'conta-1', Name: 'Conta de teste' },
    Role: papel.atual,
    IsAccountOwner: papel.atual === 'Administrator',
    LastReportReceivedAt: null,
    LastActivityAt: null,
  }
}

function relato(
  publicId: string,
  text: string,
  extra: Partial<ReportSummaryViewModel> = {},
): ReportSummaryViewModel {
  return {
    PublicId: publicId,
    Kind: 'Report',
    // O numero sai do identificador, para cada relato do teste ter o seu.
    Number: [...publicId].reduce((soma, letra) => soma + letra.charCodeAt(0), 0),
    Title: null,
    ReporterTitle: null,
    TrackingCode: `COD-${publicId.toUpperCase()}`,
    Type: { PublicId: 'tipo-defeito', Name: 'Defeito', Color: 'Red', Icon: 'Bug', IsActive: true },
    Text: text,
    Route: '/checkout',
    Origin: 'loja.exemplo.com',
    StatePublicId: 's-1',
    StateName: 'Análise',
    PublicStageLabel: null,
    // Aceita, que e o padrao de fabrica. O relato que nao aceita e o caso proprio,
    // e tem teste proprio.
    AcceptsQuestions: true,
    // Sem espera pendente: e o padrao de fabrica, zero minutos.
    PublicStageDueAt: null,
    ArchivedAt: null,
    CreatedAt: '2026-09-01T12:00:00.000Z',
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

/**
 * O relato sem titulo como a tela o escreve: o comeco do texto **entre aspas**, que e a
 * fala de quem relatou (`headlineText`). E assim na linha da tabela, na frente do card
 * do quadro e no titulo do card aberto — e o nome do link da linha leva as aspas junto,
 * como o texto que se ve.
 */
const entreAspas = (texto: string) => `“${texto}”`

/** Uma promessa que so resolve quando o teste mandar. */
function emVoo<T>() {
  let resolver: (value: T) => void = () => {}
  const promessa = new Promise<T>((resolve) => {
    resolver = resolve
  })
  return { promessa, resolver: (value: T) => resolver(value) }
}

function ProjetoDaRota() {
  const { publicId = '' } = useParams()
  return <Outlet context={{ project: projeto(publicId) }} />
}

function contagem(
  statePublicId: string | null,
  stateName: string | null,
  total: number,
  isActive = true,
  // Falso por padrao: a coluna que encerra e a excecao, e quem diz qual e a API.
  // Deixar o padrao verdadeiro na ultima da lista faria cada teste de movimento
  // esbarrar num dialogo que ele nao pediu.
  closesReport = false,
): ReportStateCountViewModel {
  return {
    StatePublicId: statePublicId,
    StateName: stateName,
    IsActive: isActive,
    ClosesReport: closesReport,
    Total: total,
  }
}

/**
 * As leituras da lista e do quadro. O card aberto le as subtarefas dele pela mesma
 * rota, com `parent` — e essas nao sao a tela buscando de novo.
 */
function leiturasDaTela(): number {
  return dublê.listar.mock.calls.filter(
    (chamada) => !(chamada[4] as { parent?: string } | undefined)?.parent,
  ).length
}

function montar(publicId = 'p-1', endereco?: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/p/:publicId',
        element: <ProjetoDaRota />,
        children: [
          {
            // O mesmo aninhamento do app: a lista e a casca, e o relato aberto e
            // filho dela. Sem isto o clique navega para um endereco que nao
            // renderiza nada, e o dialogo nunca abre.
            path: '',
            element: <ReportsScreen />,
            children: [{ path: ':reportPublicId', element: <ReportDetailRoute /> }],
          },
        ],
      },
    ],
    { initialEntries: [endereco ?? `/p/${publicId}`] },
  )

  // O provedor das dicas, como no app: a coluna que encerra explica o que soltar nela
  // faz numa dica.
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>,
  )
  return router
}

// A caixa de escolha do produto desenha a propria lista, e o jsdom nao tem o
// que ela usa para abrir. Sem isto o teste falharia pelo ambiente, nao pelo codigo.
instalarRemendosDoRadix()

// Os filtros, as colunas e a ordem da lista ficam lembrados na aba (`sessionStorage`), e
// a vista e as raias neste navegador: sem limpar, passariam de um teste para o outro.
beforeEach(() => {
  window.sessionStorage.clear()
  window.localStorage.clear()
  // Estes testes sao da tabela corrida: a lista em blocos tem os testes dela.
  window.localStorage.setItem('pds.web.trabalho.lista-blocos', 'none')
  window.localStorage.setItem('pds.web.trabalho.lista-blocos.sprints', 'none')
})

/** Abre um menu da barra de filtros (os campos de lista, pelo "Filtrar"). */
const abrirMenu = abrirMenuDaBarra

/** Fecha o menu aberto pelo Esc, como a pessoa faz. */
const fecharMenu = fecharMenuDaBarra

describe('ReportsScreen', () => {
  afterEach(cleanup)

  beforeEach(() => {
    papel.atual = 'Administrator'
    dublê.listar.mockReset()
    dublê.abrir.mockReset()
    dublê.contar.mockReset()
    dublê.mover.mockReset()
    for (const mock of [
      dublê.listarComentarios,
      dublê.comentarInterno,
      dublê.comentarPublico,
      dublê.historico,
    ])
      mock.mockReset()
    // O dialogo busca comentarios e historico; sem resposta eles caem no caminho
    // de falha e os testes olhariam uma tela meio quebrada.
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    // A tela busca lista e contagem. Sem esta resposta a barra de filtro nao
    // desenha, e os testes da lista passariam olhando uma tela incompleta.
    dublê.contar.mockResolvedValue([])
    dublê.anexos.mockReset()
    dublê.anexos.mockResolvedValue([])
    // As regras do quadro que a tela le do Ciclo: a ultima coluna mostra 14 dias, e o
    // prazo fica perto faltando 2.
    dublê.ciclo.mockReset()
    dublê.ciclo.mockResolvedValue({ LastColumnVisibleDays: 14, DueSoonDays: 2 })
    dublê.lugar.mockReset()
    // A vista lembrada passaria de um teste para o outro.
    window.localStorage.clear()
    // Estes testes sao da tabela corrida: a lista em blocos tem os testes dela.
    window.localStorage.setItem('pds.web.trabalho.lista-blocos', 'none')
    window.localStorage.setItem('pds.web.trabalho.lista-blocos.sprints', 'none')
  })

  it('a linha diz o tipo, o numero, o texto e a coluna; protocolo e pagina ficam no card aberto', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])

    montar()

    const linha = (await screen.findByRole('link', { name: entreAspas('o botao some') })).closest(
      'tr',
    )
    if (!linha) throw new Error('a linha da tabela')
    expect(within(linha).getByText('Defeito')).toBeTruthy()
    expect(within(linha).getByText(`#${relato('r-1', '').Number}`)).toBeTruthy()
    // A coluna aparece na celula do status (e, no celular, embaixo do titulo).
    expect(within(linha).getAllByText('Análise').length).toBeGreaterThan(0)
    // A linha e para comparar card com card: o protocolo e a pagina sao do card aberto.
    expect(within(linha).queryByText('COD-R-1')).toBeNull()
    expect(within(linha).queryByText('/checkout')).toBeNull()
  })

  it('a tabela nomeia as colunas, e clicar em qualquer ponto da linha abre o card', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    montar()

    // Os que ordenam dizem, depois do nome, como ordenar ("Nº, ordenar por número"): o
    // nome da coluna continua sendo o comeco.
    for (const nome of ['Nº', 'Título', 'Coluna', 'Responsável', 'Prioridade', 'Prazo'])
      expect(
        await screen.findByRole('columnheader', { name: new RegExp(`^${nome}(,|$)`) }),
      ).toBeTruthy()

    const linha = screen.getByRole('link', { name: entreAspas('o botao some') }).closest('tr')
    if (!linha) throw new Error('a linha da tabela')
    fireEvent.click(within(linha).getByText('Defeito'))

    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(dublê.abrir).toHaveBeenCalledTimes(1)
  })

  it('selecionar texto na linha nao abre o card; com Ctrl, a linha abre em outra aba', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const outraAba = vi.spyOn(window, 'open').mockReturnValue(null)

    montar()
    const linha = (await screen.findByRole('link', { name: entreAspas('o botao some') })).closest(
      'tr',
    )
    if (!linha) throw new Error('a linha da tabela')
    const numero = within(linha).getByText(`#${relato('r-1', '').Number}`)

    // Quem arrasta para copiar o numero termina com um clique — que nao abre nada.
    const selecao = window.getSelection()
    const trecho = document.createRange()
    trecho.selectNodeContents(numero)
    selecao?.removeAllRanges()
    selecao?.addRange(trecho)
    fireEvent.click(numero)
    selecao?.removeAllRanges()

    // O Ctrl na linha faz o que faria no link: outra aba, e nada nesta.
    fireEvent.click(numero, { ctrlKey: true })
    expect(outraAba).toHaveBeenCalledWith(expect.stringMatching(/\/r-1$/), '_blank', 'noopener')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(dublê.abrir).not.toHaveBeenCalled()
    outraAba.mockRestore()
  })

  it('o prazo vencido nao some com a coluna dele: vem tambem embaixo do titulo', async () => {
    const ontem = new Date(Date.now() - 86_400_000)
    const dia = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, '0')}-${String(ontem.getDate()).padStart(2, '0')}`
    dublê.listar.mockResolvedValue({
      reports: [
        relato('r-1', 'vencido', { DueDate: dia }),
        relato('r-2', 'com folga', { DueDate: '2099-12-31' }),
      ],
      total: 2,
    })

    montar()
    await screen.findByRole('link', { name: entreAspas('vencido') })

    // Uma na celula do prazo, outra embaixo do titulo (que a tela larga esconde).
    expect(screen.getAllByText(/venceu ontem/)).toHaveLength(2)
    // O prazo com folga fica so na coluna dele.
    expect(screen.getAllByText(/31 de dez\. de 2099/)).toHaveLength(1)
  })

  it('a linha diz o titulo do time, a prioridade, as etiquetas, quem esta com o card e o prazo', async () => {
    dublê.listar.mockResolvedValue({
      reports: [
        relato('r-1', 'o botao some depois do frete', {
          Title: 'Pagamento recusado no celular',
          ReporterTitle: 'O botão sumiu',
          // Desativada depois de ir para o card: continua nele, marcada.
          Priority: { PublicId: 'p-alta', Name: 'Alta', Color: 'Orange', IsActive: false },
          Labels: [
            { PublicId: 'l-1', Name: 'pagamento', Color: 'Blue' },
            { PublicId: 'l-2', Name: 'celular', Color: 'Green' },
            { PublicId: 'l-3', Name: 'cliente', Color: 'Pink' },
            { PublicId: 'l-4', Name: 'urgente', Color: 'Red' },
          ],
          Assignee: { UserPublicId: 'u-1', Name: 'Bruno', AvatarUrl: null, InTeam: false },
          // Longe de proposito: perto de vencer, o prazo tambem aparece embaixo do
          // titulo, e a data fixa viraria a de amanha num dia qualquer.
          DueDate: '2099-10-16',
        }),
      ],
      total: 1,
    })

    montar()

    expect(await screen.findByText('Pagamento recusado no celular')).toBeTruthy()
    // A linha mostra um titulo so: nem o que ela escreveu como titulo, nem o texto —
    // os dois estao no card aberto.
    expect(screen.queryByText('O botão sumiu')).toBeNull()
    expect(screen.queryByText('o botao some depois do frete')).toBeNull()
    // A prioridade e quem esta com o card: na celula de cada um e, na area estreita,
    // embaixo do titulo — o jsdom nao mede a largura, e as duas estao no documento.
    expect(screen.getAllByText('Alta (desativada)')).toHaveLength(2)
    expect(screen.getAllByText(/Bruno.*saiu do time/)).toHaveLength(2)
    // Uma etiqueta e o resto contado.
    expect(screen.getByText('pagamento')).toBeTruthy()
    expect(screen.getByText('+3')).toBeTruthy()
    // O cabecalho da coluna ja diz "Prazo": a data vem sem a palavra.
    expect(screen.getByText(/^16 de out\./)).toBeTruthy()
    expect(screen.queryByText(/Prazo 16/)).toBeNull()
  })

  it('sem titulo do time, o de quem relatou faz as vezes; sem nenhum, o texto', async () => {
    dublê.listar.mockResolvedValue({
      reports: [
        relato('r-1', 'texto do primeiro', { ReporterTitle: 'Título de quem relatou' }),
        relato('r-2', 'texto sem titulo nenhum'),
      ],
      total: 2,
    })

    montar()

    expect(await screen.findByText('Título de quem relatou')).toBeTruthy()
    expect(screen.getByText(entreAspas('texto sem titulo nenhum'))).toBeTruthy()
  })

  it('tipo que esta tela nao conhece aparece com o proprio valor, em vez de sumir', async () => {
    dublê.listar.mockResolvedValue({
      // O elenco existe para simular a API ganhando um tipo antes do painel.
      reports: [
        relato('r-1', 'algo', {
          Type: {
            PublicId: 't-novo',
            Name: 'Praise',
            Color: 'Pink',
            Icon: 'Sparkle' as ReportTypeIcon,
            IsActive: true,
          },
        }),
      ],
      total: 1,
    })

    montar()

    expect(await screen.findByText('Praise')).toBeTruthy()
  })

  it('lista vazia manda instalar, em vez de so constatar', async () => {
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })

    montar()

    expect(await screen.findByText('Nada aqui ainda')).toBeTruthy()
    expect(screen.getByRole('link', { name: /instalar/ })).toBeTruthy()
  })

  it('para quem é só membro, a lista vazia não oferece instalar: quem instala é quem administra', async () => {
    // O link levaria a Instalacao, e a guarda devolveria o membro para ca — um
    // clique que parece nao fazer nada, na primeira tela dele.
    papel.atual = 'Member'
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })

    montar()

    expect(await screen.findByText('Nada aqui ainda')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /instalar/ })).toBeNull()
    expect(
      screen.getByText(/Quem administra o projeto instala a ferramenta no sistema/),
    ).toBeTruthy()
  })

  it('falha deixa tentar de novo, e a segunda tentativa pinta a lista', async () => {
    dublê.listar.mockRejectedValueOnce(new Error('rede'))
    dublê.listar.mockResolvedValueOnce({ reports: [relato('r-1', 'voltou')], total: 1 })

    montar()

    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByText(entreAspas('voltou'))).toBeTruthy()
  })

  it('carregar mais soma a pagina seguinte sem repetir o que ja estava na tela', async () => {
    dublê.listar.mockImplementation(async (_publicId, page) =>
      page === 1
        ? { reports: [relato('r-1', 'primeiro'), relato('r-2', 'segundo')], total: 3 }
        : // O `r-2` volta porque um relato novo entrou e empurrou a lista.
          { reports: [relato('r-2', 'segundo'), relato('r-3', 'terceiro')], total: 3 },
    )

    montar()

    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }))

    expect(await screen.findByText(entreAspas('terceiro'))).toBeTruthy()
    expect(screen.getAllByText(entreAspas('segundo'))).toHaveLength(1)
    expect(screen.getByText('3 de 3 cards')).toBeTruthy()
  })

  it('com tudo na tela, nao oferece carregar mais', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'unico')], total: 1 })

    montar()

    await screen.findByText(entreAspas('unico'))
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
  })

  it('resposta atrasada do projeto anterior nao pinta a tela do projeto novo', async () => {
    const primeira = emVoo<ReportPage>()

    dublê.listar.mockImplementation(async (publicId) =>
      publicId === 'p-1'
        ? primeira.promessa
        : { reports: [relato('r-2', 'do segundo projeto')], total: 1 },
    )

    const router = montar('p-1')
    await router.navigate('/p/p-2')

    // A ordem e o teste inteiro: a resposta velha so pode chegar **depois** de a
    // nova ja estar na tela. Resolvida antes, ela seria sobrescrita pela seguinte
    // e o teste passaria mesmo sem a guarda que ele diz cobrir.
    expect(await screen.findByText(entreAspas('do segundo projeto'))).toBeTruthy()

    await act(async () => {
      primeira.resolver({ reports: [relato('r-1', 'do primeiro projeto')], total: 1 })
    })

    expect(screen.queryByText(entreAspas('do primeiro projeto'))).toBeNull()
    expect(screen.getByText(entreAspas('do segundo projeto'))).toBeTruthy()
  })
})

describe('abrir um relato', () => {
  afterEach(cleanup)

  beforeEach(() => {
    dublê.listar.mockReset()
    dublê.abrir.mockReset()
    // Sem zerar aqui tambem, a contagem de chamadas soma a dos testes do bloco de
    // cima e qualquer asserticao sobre "quantas vezes" vira ruido.
    dublê.contar.mockReset()
    dublê.mover.mockReset()
    for (const mock of [
      dublê.listarComentarios,
      dublê.comentarInterno,
      dublê.comentarPublico,
      dublê.historico,
    ])
      mock.mockReset()
    // O dialogo busca comentarios e historico; sem resposta eles caem no caminho
    // de falha e os testes olhariam uma tela meio quebrada.
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.contar.mockResolvedValue([])
    dublê.listar.mockResolvedValue({
      reports: [relato('r-1', 'o botao some'), relato('r-2', 'a conta esta errada')],
      total: 2,
    })
  })

  it('so registra a visualizacao no clique, e uma vez por abertura', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    montar()

    await screen.findByText(entreAspas('o botao some'))
    expect(dublê.abrir).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText(entreAspas('o botao some')))

    await waitFor(() => expect(dublê.abrir).toHaveBeenCalledTimes(1))
    expect(dublê.abrir).toHaveBeenCalledWith('p-1', 'r-1')
  })

  it('mostra o texto antes de a abertura responder', async () => {
    const voo = emVoo<{ Contexts: [] }>()
    dublê.abrir.mockReturnValue(voo.promessa)

    montar()

    fireEvent.click(await screen.findByText(entreAspas('o botao some')))

    // O dialogo ja esta de pe com o texto que a lista tinha, e nao vazio.
    const dialogo = await screen.findByRole('dialog')
    expect(dialogo.textContent).toContain('o botao some')
    expect(dialogo.textContent).toContain('COD-R-1')
  })

  it('contexto que falha nao esconde o relato', async () => {
    dublê.abrir.mockRejectedValue(new Error('rede'))

    montar()

    fireEvent.click(await screen.findByText(entreAspas('a conta esta errada')))

    expect(await screen.findByText(/O resto do contexto não carregou/)).toBeTruthy()
    expect(screen.getByRole('dialog').textContent).toContain('a conta esta errada')
  })

  /**
   * **O motivo e o print da reabertura chegam ao time pelo dialogo de verdade.** Um
   * dialogo montado a mao no teste passaria com a ligacao real quebrada: sem as
   * reaberturas, o time nao le por que o relato voltou; sem os arquivos delas, o
   * print some do painel inteiro, porque ele ja nao fica embaixo do relato.
   */
  describe('as reaberturas no diálogo', () => {
    function arquivo(extra: Partial<PanelAttachmentViewModel>): PanelAttachmentViewModel {
      return {
        PublicId: 'a-1',
        Kind: 'Image',
        DisplaySize: 'Full',
        ContentType: 'image/png',
        Url: 'http://armazenamento/inteiro',
        ThumbnailUrl: 'http://armazenamento/miniatura',
        ExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        SizeBytes: 120 * 1024,
        DurationSeconds: null,
        OriginalName: 'do-relato.png',
        CameWithReply: false,
        ReplyPublicId: null,
        CameWithReopen: false,
        ReopenPublicId: null,
        CreatedAt: '2026-09-23T12:00:00.000Z',
        ...extra,
      }
    }

    const daReabertura = arquivo({
      PublicId: 'a-2',
      OriginalName: 'ainda-quebrado.png',
      CameWithReopen: true,
      ReopenPublicId: 'fech-1',
    })

    it('o motivo aparece, e o print fica junto dele, e não embaixo do relato', async () => {
      dublê.abrir.mockResolvedValue({
        ...relato('r-1', 'o botao some'),
        Closure: null,
        InfoRequest: null,
        CanAskInfo: false,
        Contexts: [],
        Reopenings: [
          {
            PublicId: 'fech-1',
            Outcome: 'Done',
            ClosedAt: '2026-09-20T10:00:00.000Z',
            ReopenedAt: '2026-09-21T09:00:00.000Z',
            Comment: 'Voltou a travar.',
          },
        ],
      })
      dublê.anexos.mockResolvedValue([arquivo({}), daReabertura])

      montar()
      fireEvent.click(await screen.findByText(entreAspas('o botao some')))

      const motivo = await screen.findByText('Voltou a travar.')
      const print = await screen.findByRole('img', { name: /ainda-quebrado\.png/ })
      expect((motivo.closest('li') as HTMLElement).contains(print)).toBe(true)

      const doTexto = screen.getByRole('list', { name: 'Imagens do relato' })
      expect(doTexto.contains(screen.getByRole('img', { name: /do-relato\.png/ }))).toBe(true)
      expect(doTexto.contains(print)).toBe(false)
    })

    // Sem o detalhe, a reabertura nao aparece — e o print dela iria para um lugar que
    // nao esta na tela. Embaixo do relato ele pelo menos chega ao time.
    it('com o detalhe falhando, o print da reabertura cai embaixo do relato, em vez de sumir', async () => {
      dublê.abrir.mockRejectedValue(new Error('rede'))
      dublê.anexos.mockResolvedValue([daReabertura])

      montar()
      fireEvent.click(await screen.findByText(entreAspas('o botao some')))

      await screen.findByText(/O resto do contexto não carregou/)
      const print = await screen.findByRole('img', { name: /ainda-quebrado\.png/ })
      expect(screen.getByRole('list', { name: 'Imagens do relato' }).contains(print)).toBe(true)
    })

    // A lista vem na ordem da montagem de cada envio: a posicao 0 da reabertura chega
    // entre a 0 e a 1 da criacao. Caindo embaixo do relato, ela vai depois das da
    // criacao — no meio, desmontaria o que a pessoa montou.
    it('o print que cai embaixo do relato vai depois dos da criacao, e nao no meio', async () => {
      dublê.abrir.mockRejectedValue(new Error('rede'))
      dublê.anexos.mockResolvedValue([
        arquivo({ PublicId: 'a-0', OriginalName: 'primeiro.png', DisplaySize: 'Medium' }),
        daReabertura,
        arquivo({ PublicId: 'a-1', OriginalName: 'segundo.png', DisplaySize: 'Medium' }),
      ])

      montar()
      fireEvent.click(await screen.findByText(entreAspas('o botao some')))

      await screen.findByRole('img', { name: /ainda-quebrado\.png/ })
      // A legenda nao aparece mais embaixo da imagem: o nome fica no texto alternativo.
      const nomes = Array.from(
        screen.getByRole('list', { name: 'Imagens do relato' }).querySelectorAll('img'),
      ).map((imagem) => imagem.alt.replace(/^Imagem \d de \d: /, '').split(', ')[0])
      expect(nomes).toEqual(['primeiro.png', 'segundo.png', 'ainda-quebrado.png'])
    })
  })

  it('abrir outro relato antes da resposta do primeiro nao mistura o contexto', async () => {
    const primeiro = emVoo<{ Contexts: Array<{ Key: string; Value: string }> }>()

    dublê.abrir.mockImplementation(async (_projeto: string, reportPublicId: string) =>
      reportPublicId === 'r-1'
        ? primeiro.promessa
        : { Contexts: [{ Key: 'user_agent', Value: 'Firefox do segundo' }] },
    )

    montar()

    fireEvent.click(await screen.findByText(entreAspas('o botao some')))
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar' }))
    fireEvent.click(screen.getByText(entreAspas('a conta esta errada')))

    expect(await screen.findByText('Firefox do segundo')).toBeTruthy()

    // Mesma razao do teste da lista: a resposta do primeiro relato so vale como
    // prova se chegar depois de a do segundo ja estar desenhada.
    await act(async () => {
      primeiro.resolver({ Contexts: [{ Key: 'user_agent', Value: 'Chrome do primeiro' }] })
    })

    expect(screen.queryByText('Chrome do primeiro')).toBeNull()
    expect(screen.getByText('Firefox do segundo')).toBeTruthy()
  })

  it('o menu "Coluna" conta cada coluna pela contagem, e não chama a API de novo', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'um')], total: 1 })
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 12),
      contagem('s-2', 'Pronto', 40),
      contagem(null, null, 3),
    ])

    montar()
    await screen.findByRole('link', { name: entreAspas('um') })
    await abrirMenu('Coluna')

    // 12, 40 e 3, com um unico relato na tela: contar as linhas que vieram daria 1.
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Análise (12)' })).toBeTruthy()
    expect(screen.getByRole('menuitemcheckbox', { name: 'Pronto (40)' })).toBeTruthy()
    expect(screen.getByRole('menuitemcheckbox', { name: 'Sem coluna (3)' })).toBeTruthy()
    // Abrir o menu nao conta de novo: o numero e o da contagem que a tela ja tem.
    expect(dublê.contar).toHaveBeenCalledTimes(1)
    // E nenhuma marcada e a ausencia de recorte, e nao um recorte com todas.
    expect(dublê.listar).toHaveBeenLastCalledWith('p-1', 1, null, false)
  })

  it('marcar uma coluna refaz a busca com o recorte, e marcar outra soma as duas', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'um')], total: 1 })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 12), contagem('s-2', 'Pronto', 40)])

    montar()
    await screen.findByRole('link', { name: entreAspas('um') })
    await abrirMenu('Coluna')
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (12)' }))

    // Pagina 1 de novo: trocar de coluna e comecar uma lista nova, e nao
    // acrescentar a que estava na tela. (Com a coluna, os filtros vao junto, todos
    // vazios — o que nao poe nada no endereco; o que importa aqui e a coluna.)
    await waitFor(() =>
      expect(dublê.listar).toHaveBeenLastCalledWith(
        'p-1',
        1,
        null,
        false,
        expect.objectContaining({ columns: ['s-1'] }),
      ),
    )

    // O menu fica aberto para marcar outra: dentro de um menu, ou.
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Pronto (40)' }))
    await waitFor(() =>
      expect(dublê.listar).toHaveBeenLastCalledWith(
        'p-1',
        1,
        null,
        false,
        expect.objectContaining({ columns: ['s-1', 's-2'] }),
      ),
    )
    await fecharMenu()
    // O "Filtrar" diz quais, e nao so quantas: o campo traz os nomes, inteiros na dica.
    expect(await marcadosNoFiltrar('Coluna')).toBe('Análise, Pronto')
  })

  it('a coluna sem relato aparece, mas a desativada vazia não', async () => {
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 0),
      contagem('s-2', 'Parado', 0, false),
      contagem('s-3', 'Encerrado', 4, false),
    ])

    montar()
    await screen.findByText('Nada aqui ainda')
    await abrirMenu('Coluna')

    // Coluna ativa vazia fica: some do filtro no dia em que o ultimo relato dela
    // e movido, e quem olha acharia que ela deixou de existir.
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Análise (0)' })).toBeTruthy()
    // Desativada e vazia nao serve para nada.
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Parado (desativada) (0)' })).toBeNull()
    // Desativada com relato fica: e o unico caminho ate esses relatos.
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Encerrado (desativada) (4)' }),
    ).toBeTruthy()
  })

  it('os sem coluna viram o recorte "none"', async () => {
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 2), contagem(null, null, 3)])

    montar()
    await screen.findByText('Nada aqui ainda')
    await abrirMenu('Coluna')
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Sem coluna (3)' }))

    // A linha sem coluna nao tem identificador: a rota espera uma palavra.
    await waitFor(() =>
      expect(dublê.listar).toHaveBeenLastCalledWith(
        'p-1',
        1,
        null,
        false,
        expect.objectContaining({ columns: ['none'] }),
      ),
    )
  })

  it('coluna vazia não é o mesmo que projeto sem relato', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 0), contagem('s-2', 'Pronto', 9)])
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })

    montar()
    await screen.findByText('Nada aqui ainda')
    await abrirMenu('Coluna')
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (0)' }))
    await fecharMenu()

    // O convite para instalar a ferramenta seria mentira duas vezes: sobre o que
    // existe, e sobre o que a pessoa precisa fazer.
    await waitFor(() => expect(screen.queryByText('Nada aqui ainda')).toBeNull())
    expect(screen.queryByRole('link', { name: /instalar/i })).toBeNull()
    expect(screen.getByText(/Nenhum card em/).textContent).toContain(
      'Nenhum card em Análise agora.',
    )

    // "Ver todos" desmarca a coluna, e a lista volta sem recorte.
    fireEvent.click(screen.getByRole('button', { name: 'Ver todos' }))
    await waitFor(() => expect(dublê.listar).toHaveBeenLastCalledWith('p-1', 1, null, false))
  })

  it('o link aberto direto abre o relato que a lista não tem', async () => {
    // A lista traz outro relato: o de interesse esta na pagina cinco, ou fora do
    // recorte. E o caso que so passou a existir quando o relato ganhou endereco.
    dublê.listar.mockResolvedValue({ reports: [relato('r-9', 'outro qualquer')], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Contexts: [{ Key: 'language', Value: 'pt-BR' }],
    })

    montar('p-1', '/p/p-1/r-1')

    // Sem resumo na lista, o texto vem da resposta da abertura.
    expect(await screen.findByText(entreAspas('o botao some'))).toBeTruthy()
    expect(dublê.abrir).toHaveBeenCalledWith('p-1', 'r-1')
  })

  it('fechar volta para a lista, e a lista não foi buscada de novo', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    const router = montar('p-1', '/p/p-1/r-1')

    fireEvent.click(await screen.findByRole('button', { name: 'Fechar' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/p/p-1'))
    // A lista fica montada atras: fechar nao e recarregar. Uma busca por montagem.
    expect(leiturasDaTela()).toBe(1)
  })

  it('digitar no seletor de coluna fechado abre a lista, e nao move o card pela primeira letra', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    montar('p-1', '/p/p-1/r-1')

    const campo = await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    fireEvent.keyDown(campo, { key: 'P' })

    expect(await screen.findByRole('option', { name: 'Pronto' })).toBeTruthy()
    expect(dublê.mover).not.toHaveBeenCalled()
  })

  it('mover grava a coluna nova, e a lista passa a mostrá-la', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )

    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    await waitFor(() =>
      expect(dublê.mover).toHaveBeenCalledWith('p-1', 'r-1', { StatePublicId: 's-2' }),
    )
    // A contagem muda em duas colunas de uma vez; sem recontar, as contagens do filtro
    // passariam a discordar da lista na frente de quem esta olhando.
    await waitFor(() => expect(dublê.contar).toHaveBeenCalledTimes(2))
  })

  it('mostra o lado de fora, e o atualiza sem buscar o detalhe de novo', async () => {
    // O resumo da lista ganha do detalhe na caixa — os dois dizem a mesma coisa, e
    // o primeiro chega antes. Por isso a etapa precisa vir **no resumo**: e o que
    // torna o campo necessario na lista, mesmo sem ser desenhado nela.
    dublê.listar.mockResolvedValue({
      reports: [relato('r-1', 'o botao some', { PublicStageLabel: 'Em análise' })],
      total: 1,
    })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some', { PublicStageLabel: 'Em análise' }),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', {
        StatePublicId: 's-2',
        StateName: 'Pronto',
        PublicStageLabel: 'Concluído',
      }),
    )

    montar('p-1', '/p/p-1/r-1')

    expect(await screen.findByText('Em análise')).toBeTruthy()

    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    // A etapa nova sai da resposta do proprio movimento.
    expect(await screen.findByText('Concluído')).toBeTruthy()

    // **E o detalhe nao e buscado de novo.** Abrir o detalhe grava um evento de
    // leitura: refazer essa busca a cada movimento mediria cliques do time em vez
    // de leituras, e a pergunta de pesquisa depende desse instante.
    expect(dublê.abrir).toHaveBeenCalledTimes(1)
  })

  it('diz que a coluna não muda o que quem relatou vê quando ele não está em etapa nenhuma', async () => {
    dublê.listar.mockResolvedValue({
      reports: [relato('r-1', 'o botao some', { PublicStageLabel: null })],
      total: 1,
    })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some', { PublicStageLabel: null }),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    montar('p-1', '/p/p-1/r-1')

    // Uma frase so para os tres motivos possiveis: coluna fora do mapa, projeto
    // sem jornada, ou relato anterior a ela. Distinguir exigiria um campo que
    // ficaria desatualizado no primeiro movimento. Fala da coluna, e nao do relato:
    // "ainda nao aparece" dito de um relato encerrado parecia que ele tinha sumido.
    expect(await screen.findByText(/Esta coluna não muda o que quem relatou vê\./)).toBeTruthy()
  })

  it('movido para fora do recorte, o relato sai da lista', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )

    montar()

    // Filtra em Analise, abre o relato de la e manda ele para Pronto.
    await screen.findByRole('link', { name: /o botao some/ })
    await abrirMenu('Coluna')
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (1)' }))
    await fecharMenu()
    await waitFor(() =>
      expect(dublê.listar).toHaveBeenLastCalledWith(
        'p-1',
        1,
        null,
        false,
        expect.objectContaining({ columns: ['s-1'] }),
      ),
    )
    fireEvent.click(await screen.findByRole('link', { name: /o botao some/ }))

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    await waitFor(() => expect(dublê.mover).toHaveBeenCalled())

    // Fecha antes de conferir: com o dialogo aberto, a Radix marca o resto da
    // pagina como `aria-hidden` e a busca por `role` nao enxerga a lista — a
    // primeira versao deste teste passava por isso, e nao pelo comportamento.
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))

    // Deixar a linha ali mostraria, debaixo do nome de uma coluna, um relato
    // que nao esta mais nela.
    await waitFor(() => expect(screen.queryByRole('link', { name: /o botao some/ })).toBeNull())
  })

  it('cada caixa escreve na sua, e nunca na outra', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    dublê.comentarInterno.mockResolvedValue({
      PublicId: 'c-1',
      AuthorName: 'Caio',
      Body: 'suspeito do cache',
      CreatedAt: '2026-09-14T12:00:00.000Z',
    })

    montar('p-1', '/p/p-1/r-1')

    const interno = await screen.findByRole('textbox', { name: 'Entre o time' })
    fireEvent.change(interno, { target: { value: 'suspeito do cache' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comentar entre o time' }))

    await waitFor(() =>
      expect(dublê.comentarInterno).toHaveBeenCalledWith('p-1', 'r-1', {
        Body: 'suspeito do cache',
      }),
    )
    // O erro caro: o texto interno acabar na tabela que vai ser lida de fora.
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('a caixa que sai para fora é a destacada, e diz onde a pessoa lê', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      CanWriteToReporter: true,
      Contexts: [],
    })

    montar('p-1', '/p/p-1/r-1')

    // Sao dois campos com nomes proprios, e nao um com seletor de visibilidade.
    expect(await screen.findByRole('textbox', { name: 'Entre o time' })).toBeTruthy()
    // Cada conversa na sua aba: a de quem relatou e a segunda.
    fireEvent.click(screen.getByRole('tab', { name: /Para quem relatou/ }))
    expect(screen.getByRole('textbox', { name: 'Para quem relatou' })).toBeTruthy()
    // Quem escreve ali precisa saber que o texto sai da empresa.
    expect(screen.getByText(/lê na página de acompanhamento/)).toBeTruthy()
  })

  it('o histórico usa o nome que a coluna tinha na época', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    dublê.historico.mockResolvedValue([
      {
        PublicId: 'e-1',
        Type: 'ReportStateChanged',
        AuthorName: 'Caio',
        // A coluna hoje se chama outra coisa, ou foi aposentada. O evento guardou
        // este nome, e e ele que precisa aparecer — senao renomear reescreve o
        // passado, dizendo que o relato esteve num estado que nao existia.
        FromStateName: 'Testando',
        ToStateName: 'Pronto',
        OccurredAt: '2026-09-14T12:00:00.000Z',
      },
    ])

    montar('p-1', '/p/p-1/r-1')

    // O historico vem fechado: abre para ler.
    fireEvent.click(await screen.findByRole('button', { name: 'Histórico' }))
    expect(
      await screen.findByText(fraseDoHistorico('Caio moveu de Testando para Pronto')),
    ).toBeTruthy()
  })
})

/**
 * O ENCERRAMENTO, E O QUE ELE TRAVA.
 *
 * **O motivo e a regra, e nao um campo a mais.** Sem ele o produto reproduz
 * exatamente o que existe para resolver: a pessoa fica sabendo que acabou, e nao o
 * que aconteceu. Por isso o teste mais importante deste bloco e o que prova que
 * **nada foi movido** enquanto o motivo nao existe — e nao o do caminho feliz.
 *
 * **Qual coluna encerra vem da API.** Deduzir na tela pela ordem da lista parece
 * obvio e erra em dois casos reais: a lista traz as aposentadas junto, e a regra
 * vai virar configuracao do projeto. Os testes escolhem `ClosesReport` a mao
 * justamente para que o dia em que alguem trocar isso por "a ultima da lista"
 * quebre aqui.
 */
describe('encerrar um relato', () => {
  afterEach(cleanup)

  beforeEach(() => {
    // Zerado aqui tambem: sem isto a contagem de chamadas soma a dos blocos de
    // cima, e "nao moveu nada" — a asserticao que este bloco existe para fazer —
    // passaria a falhar por causa de um movimento de outro teste.
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.contar.mockResolvedValue([])
  })

  /**
   * Quatro colunas, e a ordem delas e o teste.
   *
   * A que encerra e a **segunda**, nao a ultima; a ultima ativa e "Revisao", que
   * nao encerra; e a ultima da lista e uma aposentada. Qualquer tentativa de
   * deduzir na tela qual coluna encerra — pela posicao, pela ultima ativa, pela
   * ultima da lista — escolhe a errada aqui.
   */
  function cenario() {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 1),
      contagem('s-2', 'Pronto', 0, true, true),
      contagem('s-3', 'Revisão', 0),
      contagem('s-4', 'Arquivo morto', 2, false),
    ])
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
  }

  it('a coluna que encerra pergunta antes, e não move nada', async () => {
    cenario()
    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    expect(await screen.findByText(/Mover para Pronto encerra o relato/)).toBeTruthy()
    // **O ponto do teste.** Perguntar depois de mover deixaria o relato encerrado
    // sem motivo enquanto o dialogo estivesse aberto — e encerrado sem motivo e
    // justamente o que nao pode existir.
    expect(dublê.mover).not.toHaveBeenCalled()
  })

  it('sem motivo escrito, o botão de encerrar não age', async () => {
    cenario()
    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    const encerrar = await screen.findByRole('button', { name: 'Encerrar' })
    expect(encerrar.hasAttribute('disabled')).toBe(true)

    fireEvent.click(encerrar)
    expect(dublê.mover).not.toHaveBeenCalled()
  })

  it('só espaço em branco continua sendo sem motivo', async () => {
    cenario()
    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    const campo = await screen.findByRole('textbox', { name: 'Motivo' })
    fireEvent.change(campo, { target: { value: '   \n  ' } })

    expect(screen.getByRole('button', { name: 'Encerrar' }).hasAttribute('disabled')).toBe(true)
  })

  it('com motivo, o movimento leva o desfecho junto', async () => {
    cenario()
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )

    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    const campo = await screen.findByRole('textbox', { name: 'Motivo' })
    fireEvent.change(campo, { target: { value: 'Corrigimos na versão desta semana.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }))

    await waitFor(() =>
      expect(dublê.mover).toHaveBeenCalledWith('p-1', 'r-1', {
        StatePublicId: 's-2',
        // O padrao e o final comum, e e o que a tela ja mostra escolhido.
        Outcome: 'Done',
        // Aparado: o espaco no fim nao e motivo, e a comparacao do servidor com o
        // tamanho maximo contaria ele.
        Reason: 'Corrigimos na versão desta semana.',
      }),
    )

    // O dialogo sai da tela sozinho quando a gravacao passa.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Encerrar' })).toBeNull())
  })

  it('o desfecho escolhido é o que viaja', async () => {
    cenario()
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )

    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    await escolherNoSelect(screen, fireEvent, 'Como terminou', 'Não será feito')

    const campo = await screen.findByRole('textbox', { name: 'Motivo' })
    fireEvent.change(campo, { target: { value: 'Sai do escopo deste produto.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }))

    await waitFor(() =>
      expect(dublê.mover).toHaveBeenCalledWith('p-1', 'r-1', {
        StatePublicId: 's-2',
        Outcome: 'WontDo',
        Reason: 'Sai do escopo deste produto.',
      }),
    )
  })

  it('desistir do motivo desiste do movimento inteiro', async () => {
    cenario()
    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))

    // Nao ha "mover sem encerrar" para esta coluna: encerrar sem motivo nao
    // existe, entao mover sem motivo tambem nao.
    expect(dublê.mover).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText(/encerra o relato/)).toBeNull())
  })

  it('a última coluna ativa não encerra se a API não disser que encerra', async () => {
    cenario()
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-3', StateName: 'Revisão' }),
    )

    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Revisão')

    // E a ultima **ativa**, e mesmo assim move direto: quem decide e
    // `ClosesReport`, e aqui ele e falso.
    await waitFor(() =>
      expect(dublê.mover).toHaveBeenCalledWith('p-1', 'r-1', { StatePublicId: 's-3' }),
    )
    expect(screen.queryByText(/encerra o relato/)).toBeNull()
  })
})

/**
 * O ENCERRAMENTO POR BOTAO.
 *
 * **O gatilho e configuracao do projeto, e a tela obedece a API.** Nenhum destes
 * testes calcula qual coluna encerra: eles dizem o que `ClosesReport` traz, que e
 * exatamente o contrato. O dia em que alguem trocar isso por "a ultima da lista"
 * quebra aqui.
 *
 * **"Encerrar relato…" fica em qualquer coluna** enquanto o relato esta aberto. Fora
 * da coluna que encerra, ele leva o relato ate ela, pelo mesmo dialogo do motivo; ja
 * nela, ou no projeto que encerra por botao, encerra sem mover.
 *
 * **O caso que se esquece e o do relato ja parado na coluna que encerra.** Mover
 * para onde ele ja esta nao e movimento, entao sem o botao esse relato nunca
 * poderia ser encerrado — e e o estado de todo relato que chegou la antes de a
 * regra existir.
 */
describe('encerrar por botão', () => {
  afterEach(cleanup)

  beforeEach(() => {
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
  })

  it('projeto que encerra por botão não pergunta nada ao mover', async () => {
    // Nenhuma coluna encerra: e o que a API responde quando o gatilho e o botao.
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )

    montar('p-1', '/p/p-1/r-1')

    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    await waitFor(() =>
      expect(dublê.mover).toHaveBeenCalledWith('p-1', 'r-1', { StatePublicId: 's-2' }),
    )
    expect(screen.queryByText(/encerra o relato/)).toBeNull()
  })

  it('e oferece o botão, que encerra sem mover', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.encerrar.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: {
        Outcome: 'Done',
        Reason: 'Corrigido.',
        ClosedAt: '2026-09-20T10:00:00.000Z',
        ClosedByName: 'Caio',
        ConfirmedAt: null,
        Satisfaction: null,
        SatisfactionDeclined: false,
      },
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    montar('p-1', '/p/p-1/r-1')

    fireEvent.click(await screen.findByRole('button', { name: 'Encerrar relato…' }))

    // Sem coluna de destino: a frase fala do relato ficar onde esta.
    expect(await screen.findByText(/continua na coluna em que está/)).toBeTruthy()

    fireEvent.change(screen.getByRole('textbox', { name: 'Motivo' }), {
      target: { value: 'Corrigido.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }))

    await waitFor(() =>
      expect(dublê.encerrar).toHaveBeenCalledWith('p-1', 'r-1', {
        Outcome: 'Done',
        Reason: 'Corrigido.',
      }),
    )
    // **O relato nao sai do lugar.** E para isso que o botao existe.
    expect(dublê.mover).not.toHaveBeenCalled()

    // E o que a API devolveu vira o bloco na tela, com quem encerrou.
    expect(await screen.findByText('Encerrado')).toBeTruthy()
    expect(screen.getByText('por Caio')).toBeTruthy()
  })

  it('o relato já parado na coluna que encerra também ganha o botão', async () => {
    // Encerra pela coluna, e o relato esta nela — mover para onde ele ja esta nao
    // e movimento, entao sem o botao ele nao teria como ser encerrado nunca.
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 1, true, true),
      contagem('s-2', 'Pronto', 0),
    ])

    montar('p-1', '/p/p-1/r-1')

    fireEvent.click(await screen.findByRole('button', { name: 'Encerrar relato…' }))
    // Ja esta nela: encerra sem mover.
    expect(await screen.findByText(/continua na coluna em que está/)).toBeTruthy()
  })

  it('o relato que está em outra coluna também ganha o botão, e encerrar o leva para a que encerra', async () => {
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 1),
      contagem('s-2', 'Pronto', 0, true, true),
    ])
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )

    montar('p-1', '/p/p-1/r-1')

    // Antes, so a coluna que encerra tinha o botao — e, com mais de uma coluna, nao havia
    // momento para encerrar da triagem. Quem encerra continua sendo o movimento: o mesmo
    // dialogo do motivo, e o relato vai para a coluna que encerra.
    fireEvent.click(await screen.findByRole('button', { name: 'Encerrar relato…' }))
    expect(await screen.findByText(/Mover para Pronto encerra o relato/)).toBeTruthy()

    fireEvent.change(screen.getByRole('textbox', { name: 'Motivo' }), {
      target: { value: 'Corrigido.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }))

    await waitFor(() =>
      expect(dublê.mover).toHaveBeenCalledWith('p-1', 'r-1', {
        StatePublicId: 's-2',
        Outcome: 'Done',
        Reason: 'Corrigido.',
      }),
    )
    // Uma porta so: o movimento leva o motivo, e a rota do botao nao e chamada junto.
    expect(dublê.encerrar).not.toHaveBeenCalled()
  })

  it('relato já encerrado mostra o fim e não oferece encerrar de novo', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: {
        Outcome: 'WontDo',
        Reason: 'O comportamento é o esperado.',
        ClosedAt: '2026-09-20T10:00:00.000Z',
        ClosedByName: 'Caio',
        ConfirmedAt: null,
        Satisfaction: null,
        SatisfactionDeclined: false,
      },
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })

    montar('p-1', '/p/p-1/r-1')

    expect(await screen.findByText('O comportamento é o esperado.')).toBeTruthy()
    expect(screen.getByText('Não será feito')).toBeTruthy()
    // Uma linha por fechamento: encerrar duas vezes contaria a historia errada.
    expect(screen.queryByRole('button', { name: 'Encerrar relato…' })).toBeNull()
  })
})

/**
 * O QUE O TIME PRECISA SABER ANTES DE PERGUNTAR.
 *
 * **Tres estados, e a tela diz os tres.** Aceitou, nao aceitou, e — o que se
 * esquece — nao foi perguntado: o relato que entrou antes de a pergunta existir.
 * Mostrar esse ultimo como "nao aceita responder" poria na boca da pessoa uma
 * resposta que ela nunca deu, e e o tipo de erro que ninguem vai conferir.
 *
 * **E precisa aparecer antes de alguem tentar.** Descobrir depois, ao esbarrar
 * numa recusa, faria a pessoa do time escrever a pergunta para so entao saber que
 * ela nao vai sair.
 */
describe('a escolha de quem relatou sobre responder dúvidas', () => {
  afterEach(cleanup)

  beforeEach(() => {
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.contar.mockResolvedValue([])
  })

  function comEscolha(escolha: boolean | null) {
    const alvo = relato('r-1', 'o botao some', { AcceptsQuestions: escolha })
    dublê.listar.mockResolvedValue({ reports: [alvo], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...alvo,
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    montar('p-1', '/p/p-1/r-1')
  }

  it('quem aceitou não vira etiqueta nenhuma', async () => {
    comEscolha(true)
    // O relato aparece duas vezes: na linha da tabela e no dialogo aberto por
    // cima dele. Esperar o botao do dialogo e o que garante que ele ja desenhou.
    await screen.findByRole('button', { name: 'Fechar' })

    // Poder perguntar e o caso comum. Uma etiqueta em todo relato para dizer que
    // esta tudo normal vira ruido que se aprende a nao ler — e ai a etiqueta que
    // importa passa despercebida junto.
    expect(screen.queryByText(/dúvidas/i)).toBeNull()
    expect(screen.queryByText(/Não foi perguntado/)).toBeNull()
  })

  it('quem não aceitou aparece avisado', async () => {
    comEscolha(false)
    expect(await screen.findByText('Não aceita responder dúvidas')).toBeTruthy()
  })

  it('e o relato antigo diz que ninguém perguntou, e não que ele recusou', async () => {
    comEscolha(null)

    // **O ponto do teste.** Os dois bloqueiam o pedido de informacao do mesmo
    // jeito, e por isso a tentacao e mostra-los iguais. Mas um e uma recusa e o
    // outro e uma pergunta que nunca foi feita.
    expect(await screen.findByText('Não foi perguntado se responde')).toBeTruthy()
    expect(screen.queryByText('Não aceita responder dúvidas')).toBeNull()
  })
})

/**
 * A JANELA DE DESFAZER, ENQUANTO ELA ESTA ABERTA.
 *
 * **Sem a data na tela, a espera so funciona por sorte.** Ela existe para quem
 * moveu o card por engano ter tempo de corrigir antes de a pessoa la fora ver — e
 * quem moveu por engano so sabe que ainda da tempo se a tela disser.
 *
 * O caso comum e nao ter espera nenhuma: o padrao de fabrica e zero minutos, e ai
 * nao ha nada a avisar. Um aviso permanente viraria ruido que se aprende a nao ler.
 */
describe('a espera antes de quem relatou ver', () => {
  afterEach(cleanup)

  beforeEach(() => {
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.contar.mockResolvedValue([])
  })

  function comVencimento(vence: string | null) {
    const alvo = relato('r-1', 'o botao some', { PublicStageDueAt: vence })
    dublê.listar.mockResolvedValue({ reports: [alvo], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...alvo,
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    montar('p-1', '/p/p-1/r-1')
  }

  it('sem espera pendente, a tela não avisa nada', async () => {
    comVencimento(null)
    await screen.findByRole('button', { name: 'Fechar' })

    expect(screen.queryByText(/Quem relatou vê às/)).toBeNull()
  })

  it('com espera pendente, diz até quando dá para desfazer', async () => {
    comVencimento('2026-09-19T00:30:00.000Z')

    // **O ponto do teste.** A janela silenciosa e uma janela inutil: quem arrastou
    // o card por engano nao tem como saber que ainda da tempo de corrigir.
    expect(await screen.findByText(/Quem relatou vê às/)).toBeTruthy()
  })

  it('e o aviso acompanha a resposta do próprio movimento', async () => {
    // As colunas precisam estar respondidas **antes** de montar: a tela busca a
    // contagem na montagem, e o seletor so existe quando ela chega.
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', {
        StatePublicId: 's-2',
        StateName: 'Pronto',
        PublicStageDueAt: '2026-09-19T00:30:00.000Z',
      }),
    )

    comVencimento(null)
    await screen.findByRole('button', { name: 'Fechar' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')

    // Sai da resposta do movimento, e nao de uma busca nova: buscar o detalhe de
    // novo **grava um evento de leitura**.
    expect(await screen.findByText(/Quem relatou vê às/)).toBeTruthy()
    expect(dublê.abrir).toHaveBeenCalledTimes(1)
  })
})

/**
 * DEVOLVER NAO E ENCERRAR.
 *
 * **E a distincao que da nome ao passo.** "Nao reproduzi" e "nao vamos fazer" sao
 * decisoes opostas, e chegando iguais do outro lado a pessoa entende que acabou e
 * para de responder — o relato morre por ruido. A tela precisa oferecer as duas
 * saidas a vista: o "Encerrar relato…" no card, e a conversa com quem relatou, onde
 * toda mensagem abre a vez dela de responder. A frase debaixo do encerrar aponta para
 * a conversa, para a primeira nunca chegar como a segunda.
 *
 * E quem decide se da para escrever e a API, em `CanWriteToReporter`, que ja e a
 * conclusao de quatro coisas, e nao a configuracao de nenhuma.
 */
describe('devolver o relato pedindo informação', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  beforeEach(() => {
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.contar.mockResolvedValue([])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
  })

  function aberto(extra: Record<string, unknown>) {
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      CanWriteToReporter: true,
      Contexts: [],
      ...extra,
    })
    montar('p-1', '/p/p-1/r-1')
  }

  /** A conversa com quem relatou: a aba dela. */
  function conversaComQuemRelatou() {
    fireEvent.click(screen.getByRole('tab', { name: /Para quem relatou/ }))
  }

  it('as duas saídas aparecem juntas quando dá para devolver', async () => {
    aberto({ CanAskInfo: true })

    expect(await screen.findByRole('button', { name: 'Encerrar relato…' })).toBeTruthy()
    expect(screen.getByText(/e escrever na conversa pede uma resposta sem encerrar/)).toBeTruthy()
    conversaComQuemRelatou()
    expect(screen.getByRole('textbox', { name: 'Para quem relatou' })).toBeTruthy()
    // Um botao so: escrever ja e perguntar.
    expect(screen.getByRole('button', { name: 'Escrever para quem relatou' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Perguntar a quem relatou' })).toBeNull()
  })

  it('e a conversa fica só para ler quando a API diz que não dá para escrever', async () => {
    // Quem escreveu nao aceitou responder duvidas, o relato esta arquivado, ou o projeto
    // desligou o recurso. A tela le a conclusao, e o resumo diz qual foi.
    aberto({ CanWriteToReporter: false, AcceptsQuestions: false })

    await screen.findByRole('button', { name: 'Encerrar relato…' })
    conversaComQuemRelatou()
    expect(screen.queryByRole('textbox', { name: 'Para quem relatou' })).toBeNull()
    expect(screen.getByText('Quem relatou preferiu não receber perguntas')).toBeTruthy()
  })

  it('escrever manda a mensagem, abre a vez de quem relatou, e não encerra nada', async () => {
    aberto({ CanAskInfo: true })
    dublê.comentarPublico.mockResolvedValue({
      PublicId: 'pc-1',
      FromReporter: false,
      AuthorName: 'Caio',
      Body: 'Em qual navegador isso aconteceu?',
      CreatedAt: '2026-09-19T00:00:00.000Z',
    })
    dublê.atualizar.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      CanAskInfo: false,
      CanWriteToReporter: true,
      InfoRequest: {
        AskedByName: 'Caio',
        AskedAt: '2026-09-19T00:00:00.000Z',
        WarnAt: '2026-09-26T00:00:00.000Z',
        CloseAt: '2026-10-03T00:00:00.000Z',
      },
      Contexts: [],
    })

    await screen.findByRole('button', { name: 'Encerrar relato…' })
    conversaComQuemRelatou()
    fireEvent.change(screen.getByRole('textbox', { name: 'Para quem relatou' }), {
      target: { value: 'Em qual navegador isso aconteceu?' },
    })
    // A mensagem espera os 5 s do "Desfazer", como toda fala para quem relatou.
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    vi.useRealTimers()

    expect(dublê.comentarPublico).toHaveBeenCalledWith('p-1', 'r-1', {
      Body: 'Em qual navegador isso aconteceu?',
    })
    // **O ponto do teste.** Devolver e encerrar sao rotas diferentes porque sao
    // decisoes diferentes: a mensagem pede resposta, e nunca encerra.
    expect(dublê.encerrar).not.toHaveBeenCalled()

    // E a tela passa a mostrar que a bola esta com quem relatou.
    expect(await screen.findByText('Esperando quem relatou')).toBeTruthy()
    expect(screen.getByText('Quem relatou já pode responder, e a resposta chega aqui')).toBeTruthy()
  })

  it('o relato já devolvido mostra os dois prazos, e que dá para reabrir', async () => {
    aberto({
      InfoRequest: {
        AskedByName: 'Caio',
        AskedAt: '2026-09-19T00:00:00.000Z',
        WarnAt: '2026-09-26T00:00:00.000Z',
        CloseAt: '2026-10-03T00:00:00.000Z',
      },
    })

    // Sem isto, alguem do time abre o relato dias depois, ve que esta parado, e
    // pergunta de novo — e quem esta do outro lado recebe duas perguntas iguais.
    expect(await screen.findByText('Esperando quem relatou')).toBeTruthy()
    expect(screen.getByText(/pedido por Caio/)).toBeTruthy()
    expect(screen.getByText(/ainda assim poderá ser reaberto/)).toBeTruthy()
  })
})

describe('o quadro', () => {
  afterEach(cleanup)

  beforeEach(() => {
    papel.atual = 'Administrator'
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.anexos.mockResolvedValue([])
    // As regras do quadro que a tela le do Ciclo: a ultima coluna mostra 14 dias, e o
    // prazo fica perto faltando 2.
    dublê.ciclo.mockResolvedValue({ LastColumnVisibleDays: 14, DueSoonDays: 2 })
    // A vista lembrada passaria de um teste para o outro.
    window.localStorage.clear()
    // Estes testes sao da tabela corrida: a lista em blocos tem os testes dela.
    window.localStorage.setItem('pds.web.trabalho.lista-blocos', 'none')
    window.localStorage.setItem('pds.web.trabalho.lista-blocos.sprints', 'none')
  })

  /** Uma coluna por chamada: a lista responde o recorte pedido. */
  function porColuna(
    colunas: Record<string, ReportSummaryViewModel[]>,
    totais: Record<string, number> = {},
  ) {
    dublê.listar.mockImplementation(async (_p, _pagina, estado) => {
      const reports = estado ? (colunas[estado] ?? []) : Object.values(colunas).flat()
      return { reports, total: estado ? (totais[estado] ?? reports.length) : reports.length }
    })
  }

  it('as abas trocam pelas setas, o foco vai junto, e so a escolhida e parada do Tab', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 0)])
    porColuna({ 's-1': [] })

    montar()
    const lista = await screen.findByRole('tab', { name: /^Lista/ })
    expect(lista.getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(lista, { key: 'ArrowRight' })

    const quadro = screen.getByRole('tab', { name: /^Quadro/ })
    await waitFor(() => expect(quadro.getAttribute('aria-selected')).toBe('true'))
    expect(document.activeElement).toBe(quadro)
    expect(lista.getAttribute('tabindex')).toBe('-1')
    expect(await screen.findByRole('region', { name: 'Análise' })).toBeTruthy()

    // E a seta para o outro lado volta, dando a volta na lista de abas.
    fireEvent.keyDown(quadro, { key: 'ArrowRight' })
    await waitFor(() => expect(lista.getAttribute('aria-selected')).toBe('true'))
  })

  it('"Criar" no alto de uma coluna abre o campo nela; "Mais detalhes" abre o card novo já nela, com o título', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 0), contagem('s-2', 'Pronto', 0)])
    porColuna({ 's-1': [], 's-2': [] })
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    const pronto = await screen.findByRole('region', { name: 'Pronto' })
    fireEvent.click(within(pronto).getByRole('button', { name: 'Criar card em Pronto' }))

    // O campo abre ali mesmo, no alto da coluna, e nao no pe dela — o card nasce a vista.
    const campo = within(pronto).getByRole('textbox', { name: 'Título do card novo em Pronto' })
    expect(document.activeElement).toBe(campo)
    fireEvent.change(campo, { target: { value: 'Revisar o frete' } })
    fireEvent.click(within(pronto).getByRole('button', { name: 'Mais detalhes' }))

    // O dialogo completo, na coluna de onde veio e com o que ja se escreveu.
    const coluna = await screen.findByRole('combobox', { name: 'Coluna' })
    expect(coluna.textContent).toContain('Pronto')
    expect((screen.getByRole('textbox', { name: 'Título' }) as HTMLInputElement).value).toBe(
      'Revisar o frete',
    )
    expect(dublê.criar).not.toHaveBeenCalled()
  })

  it('Quadro mostra uma coluna por estado, cada uma lida na ordem do quadro, e a vista fica lembrada no projeto', async () => {
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 1),
      contagem('s-2', 'Pronto', 1, true, true),
    ])
    porColuna({
      's-1': [relato('r-1', 'o botao some')],
      's-2': [relato('r-2', 'ja resolvido', { StatePublicId: 's-2', StateName: 'Pronto' })],
    })

    montar()
    fireEvent.click(await screen.findByRole('tab', { name: /^Quadro/ }))

    const analise = await screen.findByRole('region', { name: 'Análise' })
    expect(await within(analise).findByText(entreAspas('o botao some'))).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Pronto' })).toBeTruthy()
    expect(dublê.listar).toHaveBeenCalledWith('p-1', 1, 's-1', false, {
      order: 'board',
      pageSize: 50,
    })
    // A coluna que encerra avisa o que soltar nela faz — escrito, porque a dica nao
    // abre no toque.
    expect(screen.getByText(/Soltar um relato aberto aqui encerra/)).toBeTruthy()

    cleanup()
    montar()
    expect(await screen.findByRole('region', { name: 'Pronto' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: /^Quadro/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('o card do quadro e um link para ele: o detalhe abre so no clique, e so ai a leitura conta', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])
    porColuna({ 's-1': [relato('r-1', 'o botao some')] })
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'o botao some'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    const link = (await screen.findByText(entreAspas('o botao some'))).closest('a')
    expect(link?.getAttribute('href')).toBe('/p/p-1/r-1')
    expect(dublê.abrir).not.toHaveBeenCalled()

    fireEvent.click(link as HTMLElement)
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(dublê.abrir).toHaveBeenCalledTimes(1)
  })

  it('a ultima coluna diz quantos ficaram so na lista, e "Ver na lista" abre a lista nessa coluna', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 0), contagem('s-2', 'Pronto', 3)])
    porColuna(
      { 's-2': [relato('r-2', 'ja resolvido', { StatePublicId: 's-2', StateName: 'Pronto' })] },
      { 's-2': 1 },
    )
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    const pronto = await screen.findByRole('region', { name: 'Pronto' })
    expect(
      await within(pronto).findByText(
        /2 cards entraram aqui há mais de 14 dias e ficam só na lista/,
      ),
    ).toBeTruthy()

    fireEvent.click(within(pronto).getByRole('button', { name: 'Ver na lista' }))
    // A lista abre so com essa coluna marcada.
    await waitFor(() =>
      expect(dublê.listar).toHaveBeenLastCalledWith(
        'p-1',
        1,
        null,
        false,
        expect.objectContaining({ columns: ['s-2'] }),
      ),
    )
    // O botao que levou ate la sumiu com o quadro: o foco vai para a aba da lista.
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /^Lista/ }))
    expect(screen.getByRole('tab', { name: /^Lista/ }).getAttribute('aria-selected')).toBe('true')
    // E o "Filtrar" diz qual coluna.
    expect(await marcadosNoFiltrar('Coluna')).toBe('Pronto')
  })

  it('a coluna que nao carregou diz, e tenta de novo; a coluna cheia mostra mais', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 51)])
    let falhar = true
    dublê.listar.mockImplementation(async (_p, _pagina, _estado, _arquivados, opcoes) => {
      if (falhar) throw new Error('sem rede')
      return opcoes?.after
        ? { reports: [relato('r-50', 'o de numero 51')], total: 51 }
        : {
            reports: Array.from({ length: 50 }, (_, i) => relato(`r-${i}`, `relato ${i}`)),
            total: 51,
          }
    })
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    expect(await screen.findByText('Não deu para carregar esta coluna.')).toBeTruthy()

    falhar = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText(entreAspas('relato 49'))).toBeTruthy()

    // O botao diz quantos faltam: so mais um.
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais 1' }))
    expect(await screen.findByText(entreAspas('o de numero 51'))).toBeTruthy()
    // O que vem depois do ultimo card da tela, e nao a pagina seguinte.
    expect(dublê.listar).toHaveBeenLastCalledWith('p-1', 1, 's-1', false, {
      order: 'board',
      pageSize: 50,
      after: 'r-49',
    })
    expect(screen.queryByRole('button', { name: /^Mostrar mais/ })).toBeNull()
  })

  it('mover pelo dialogo nao tira o quadro da tela: o "Mostrar mais" fica, e nenhuma coluna e lida do zero', async () => {
    // A recontagem fica no ar ate o teste mandar, como na rede: respondida na hora, o
    // React desenhava o vazio e a resposta de uma vez so, e o quadro nunca saia.
    const recontagem = emVoo<ReportStateCountViewModel[]>()
    dublê.contar
      .mockResolvedValueOnce([contagem('s-1', 'Análise', 51), contagem('s-2', 'Pronto', 0)])
      .mockReturnValueOnce(recontagem.promessa)
    dublê.listar.mockImplementation(async (_p, _pagina, estado, _arquivados, opcoes) => {
      if (estado === 's-2') return { reports: [], total: 0 }
      return opcoes?.after
        ? { reports: [relato('r-50', 'o de numero 51')], total: 51 }
        : {
            reports: Array.from({ length: 50 }, (_, i) => relato(`r-${i}`, `relato ${i}`)),
            total: 51,
          }
    })
    dublê.abrir.mockResolvedValue({
      ...relato('r-1', 'relato 1'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    dublê.mover.mockResolvedValue(
      relato('r-1', 'relato 1', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar mais 1' }))
    expect(await screen.findByText(entreAspas('o de numero 51'))).toBeTruthy()
    const analise = screen.getByRole('region', { name: 'Análise' })
    const leituras = leiturasDaTela()

    fireEvent.click(screen.getByText(entreAspas('relato 1')).closest('a') as HTMLElement)
    await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')
    await waitFor(() => expect(dublê.contar).toHaveBeenCalledTimes(2))

    // Recontando, o quadro continua na tela; respondida a contagem, ele e o mesmo — a
    // mesma coluna, com a pagina que o "Mostrar mais" trouxe, e nenhuma coluna buscada
    // de novo. O card ja esta na outra.
    expect(screen.getByRole('region', { name: 'Análise', hidden: true })).toBe(analise)
    await act(async () =>
      recontagem.resolver([contagem('s-1', 'Análise', 50), contagem('s-2', 'Pronto', 1)]),
    )
    const pronto = screen.getByRole('region', { name: 'Pronto', hidden: true })
    await waitFor(() => expect(within(pronto).getByText(entreAspas('relato 1'))).toBeTruthy())
    expect(screen.getByRole('region', { name: 'Análise', hidden: true })).toBe(analise)
    expect(screen.getByText(entreAspas('o de numero 51'))).toBeTruthy()
    expect(leiturasDaTela()).toBe(leituras)
  })

  it('trocar de projeto com o quadro aberto nao pede ao projeto novo as colunas do anterior', async () => {
    dublê.contar.mockImplementation(async (publicId: string) =>
      publicId === 'p-1' ? [contagem('s-1', 'Análise', 1)] : [contagem('s-9', 'Triagem', 1)],
    )
    dublê.listar.mockImplementation(async (publicId, _pagina, estado) => ({
      reports: [relato(`r-${publicId}`, `card de ${publicId}`, { StatePublicId: estado ?? null })],
      total: 1,
    }))
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')
    window.localStorage.setItem('pds.web.trabalho.vista.p-2', 'quadro')

    const router = montar('p-1')
    await screen.findByRole('region', { name: 'Análise' })
    await router.navigate('/p/p-2')

    expect(await screen.findByRole('region', { name: 'Triagem' })).toBeTruthy()
    // Por uma renderizacao, a contagem ainda era a do anterior: a coluna dele nunca
    // pode virar pedido ao projeto novo.
    expect(
      dublê.listar.mock.calls.some(([projeto, , estado]) => projeto === 'p-2' && estado === 's-1'),
    ).toBe(false)
  })

  it('no quadro, a contagem que nao carregou diz, e tenta de novo', async () => {
    dublê.contar
      .mockRejectedValueOnce(new Error('sem rede'))
      .mockResolvedValue([contagem('s-1', 'Análise', 1)])
    porColuna({ 's-1': [relato('r-1', 'o botao some')] })
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    expect(await screen.findByText(/Não deu para carregar o quadro agora/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    const analise = await screen.findByRole('region', { name: 'Análise' })
    expect(await within(analise).findByText(entreAspas('o botao some'))).toBeTruthy()
  })

  it('com o quadro na tela, a lista nao e lida; voltando a ela, e lida de novo', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])
    porColuna({ 's-1': [relato('r-1', 'o botao some')] })
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    await screen.findByRole('region', { name: 'Análise' })
    // So as leituras do quadro: a ordem dele em cada chamada.
    expect(dublê.listar.mock.calls.every((chamada) => chamada[4]?.order === 'board')).toBe(true)

    fireEvent.click(screen.getByRole('tab', { name: /^Lista/ }))
    await waitFor(() =>
      expect(dublê.listar.mock.calls.some((chamada) => chamada[4] === undefined)).toBe(true),
    )
    expect(await screen.findByText(entreAspas('o botao some'))).toBeTruthy()
  })

  it('uma faixa so antes das colunas: as raias no fim da barra, sem "Como funciona", e os arquivados no alto', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])
    porColuna({ 's-1': [relato('r-1', 'o botao some')] })
    dublê.time.mockResolvedValue([])
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    await screen.findByRole('region', { name: 'Análise' })
    const barra = screen
      .getByRole('searchbox', { name: 'Buscar cards' })
      .closest('search') as HTMLElement
    // As raias moram no fim da barra, o mesmo lugar da ordem na lista.
    expect(within(barra).getByRole('combobox', { name: 'Raias do quadro' })).toBeTruthy()
    // O como arrastar e do guia da tela: a barra nao tem mais "Como funciona".
    expect(within(barra).queryByText('Como funciona')).toBeNull()
    // Os arquivados sairam da barra e foram para o alto, com Atalhos e o Novo card.
    expect(within(barra).queryByRole('button', { name: 'Arquivados' })).toBeNull()
    const alto = screen.getByRole('button', { name: 'Novo card' }).parentElement as HTMLElement
    expect(within(alto).getByRole('button', { name: 'Arquivados' })).toBeTruthy()
    // Nao ha mais a segunda faixa com o ✕ da dica.
    expect(screen.queryByRole('button', { name: 'Esconder a dica de como arrastar' })).toBeNull()
  })
})

describe('o tempo real', () => {
  afterEach(cleanup)

  beforeEach(() => {
    papel.atual = 'Administrator'
    for (const mock of [
      dublê.listar,
      dublê.abrir,
      dublê.contar,
      dublê.listarComentarios,
      dublê.historico,
      dublê.anexos,
      dublê.ciclo,
      dublê.atualizar,
    ])
      mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.anexos.mockResolvedValue([])
    dublê.ciclo.mockResolvedValue({ LastColumnVisibleDays: 14, DueSoonDays: 2 })
    dublê.contar.mockResolvedValue([])
    dublê.etiquetasDoProjeto.mockClear()
    aoVivo.estado.handlers = null
    window.localStorage.clear()
    // Estes testes sao da tabela corrida: a lista em blocos tem os testes dela.
    window.localStorage.setItem('pds.web.trabalho.lista-blocos', 'none')
    window.localStorage.setItem('pds.web.trabalho.lista-blocos.sprints', 'none')
  })

  const cardMudou = (ReportPublicId: string, StatePublicId: string | null, Archived = false) =>
    avisar({
      kind: 'card',
      notice: { ProjectPublicId: 'p-1', ReportPublicId, StatePublicId, Archived, Origin: null },
    })
  const leiturasDe = (estado: string) =>
    dublê.listar.mock.calls.filter((chamada) => chamada[2] === estado).length

  it('no quadro, o aviso de outra pessoa rele so as colunas que o card tocou, a contagem, e acende o card', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    const colunas: Record<string, ReportSummaryViewModel[]> = {
      's-1': [relato('r-1', 'o botao some')],
      's-2': [],
      's-3': [],
    }
    dublê.listar.mockImplementation(async (_p, _pagina, estado) => {
      const reports = colunas[estado ?? ''] ?? []
      return { reports, total: reports.length }
    })
    window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')

    montar()
    const pronto = await screen.findByRole('region', { name: 'Pronto' })
    await within(screen.getByRole('region', { name: 'Análise' })).findByText(
      entreAspas('o botao some'),
    )
    const antes = {
      analise: leiturasDe('s-1'),
      pronto: leiturasDe('s-2'),
      contagem: dublê.contar.mock.calls.length,
    }

    // Outra pessoa moveu o card para Pronto.
    colunas['s-1'] = []
    colunas['s-2'] = [relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' })]
    cardMudou('r-1', 's-2')
    cardMudou('r-1', 's-2')

    const link = await within(pronto).findByRole('link', { name: /o botao some/ })
    expect(leiturasDe('s-1')).toBe(antes.analise + 1)
    expect(leiturasDe('s-2')).toBe(antes.pronto + 1)
    await waitFor(() => expect(dublê.contar.mock.calls.length).toBe(antes.contagem + 1))
    // Aceso por um instante, para quem olha saber onde mudou — e contado a quem usa
    // leitor de tela.
    await waitFor(() =>
      expect(link.firstElementChild?.getAttribute('data-highlighted')).toBe('true'),
    )
    // No quadro, o anuncio diz para onde o card foi — e nao so que mudou.
    expect(screen.getByText(/^O card #\d+ foi para Pronto\.$/)).toBeTruthy()
  })

  it('na lista, o aviso rele as paginas da tela, e a linha que mudou se acende', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })

    montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })

    dublê.listar.mockResolvedValue({
      reports: [relato('r-1', 'o botao some', { Title: 'Reescrito por outra pessoa' })],
      total: 1,
    })
    cardMudou('r-1', 's-1')

    const link = await screen.findByRole('link', { name: 'Reescrito por outra pessoa' })
    await waitFor(() => expect(link.closest('tr')?.getAttribute('data-highlighted')).toBe('true'))
    expect(screen.getByText(/^O card #\d+ foi atualizado\.$/)).toBeTruthy()
  })

  it('avisos sem parar nao adiam a releitura da lista para sempre', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })
    const antes = dublê.listar.mock.calls.length

    // Um aviso a cada 150 ms, por 1,5 s: cada um chega antes de a espera acabar.
    let releuNoMeio = false
    for (let vez = 0; vez < 10; vez++) {
      cardMudou('r-1', 's-1')
      await act(() => new Promise((pronto) => setTimeout(pronto, 150)))
      if (vez < 9 && dublê.listar.mock.calls.length > antes) releuNoMeio = true
    }
    expect(releuNoMeio).toBe(true)
  })

  it('o clique num card logo depois de a mudanca de outra pessoa entrar na tela nao abre nada; o seguinte abre', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    dublê.abrir.mockResolvedValue({
      ...relato('r-9', 'card novo de outra pessoa'),
      Closure: null,
      InfoRequest: null,
      CanAskInfo: false,
      Contexts: [],
    })
    const router = montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })

    // Outra pessoa criou um card, que entra no topo e empurra a linha para baixo.
    dublê.listar.mockResolvedValue({
      reports: [relato('r-9', 'card novo de outra pessoa'), relato('r-1', 'o botao some')],
      total: 2,
    })
    cardMudou('r-9', 's-1')
    const novo = await screen.findByRole('link', { name: entreAspas('card novo de outra pessoa') })
    await waitFor(() => expect(novo.closest('tr')?.getAttribute('data-highlighted')).toBe('true'))

    // O clique mirava na linha que estava ali: nao abre.
    fireEvent.click(novo)
    await act(() => new Promise((pronto) => setTimeout(pronto, 50)))
    expect(router.state.location.pathname).not.toMatch(/r-9$/)

    await act(() => new Promise((pronto) => setTimeout(pronto, 650)))
    fireEvent.click(screen.getByRole('link', { name: entreAspas('card novo de outra pessoa') }))
    await waitFor(() => expect(router.state.location.pathname).toMatch(/r-9$/))
  })

  it('a configuracao mudou: a contagem e as regras do quadro sao relidas', async () => {
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })
    montar()
    await screen.findByRole('tab', { name: /^Lista/ })
    await waitFor(() => expect(dublê.ciclo).toHaveBeenCalledTimes(1))
    const contagens = dublê.contar.mock.calls.length

    avisar({ kind: 'project' })

    await waitFor(() => expect(dublê.ciclo).toHaveBeenCalledTimes(2))
    expect(dublê.contar.mock.calls.length).toBe(contagens + 1)
  })

  it('quem saiu do time sai da tela, para os projetos', async () => {
    dublê.listar.mockResolvedValue({ reports: [], total: 0 })
    const router = montar()
    await screen.findByRole('tab', { name: /^Lista/ })

    avisar({ kind: 'access-lost' })

    await waitFor(() => expect(router.state.location.pathname).toBe('/projects'))
    // O hub diz qual projeto, e por que a tela fechou.
    expect(router.state.location.state).toEqual({ leftProject: expect.any(String) })
  })

  it('o card aberto se atualiza sozinho com o aviso dele, sem gravar outra leitura', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const aberto = { Closure: null, InfoRequest: null, CanAskInfo: false, Contexts: [] }
    dublê.abrir.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    dublê.atualizar.mockResolvedValue({
      ...relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
      ...aberto,
    })

    montar('p-1', '/p/p-1/r-1')
    const campo = await screen.findByRole('combobox', { name: 'Mover para a coluna' })
    await waitFor(() => expect(dublê.listarComentarios).toHaveBeenCalledTimes(1))
    // O historico aberto acompanha o aviso; fechado, nem le.
    fireEvent.click(await screen.findByRole('button', { name: 'Histórico' }))
    await waitFor(() => expect(dublê.historico).toHaveBeenCalledTimes(1))

    // O aviso de outro card nao mexe neste.
    cardMudou('r-2', 's-1')
    await act(() => new Promise((pronto) => setTimeout(pronto, 50)))
    expect(dublê.atualizar).not.toHaveBeenCalled()

    cardMudou('r-1', 's-2')

    await waitFor(() => expect(campo.textContent).toContain('Pronto'))
    expect(dublê.atualizar).toHaveBeenCalledWith('p-1', 'r-1')
    expect(dublê.abrir).toHaveBeenCalledTimes(1)
    // A conversa e a historia vem de novo junto.
    await waitFor(() => expect(dublê.listarComentarios).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(dublê.historico.mock.calls.length).toBeGreaterThanOrEqual(2))

    // Quem usa leitor de tela fica sabendo, dentro do card.
    expect(within(screen.getByRole('dialog')).getByText('Este card foi atualizado.')).toBeTruthy()

    // O aviso do proprio card nao rele as listas de escolha; o da configuracao, sim.
    const listas = dublê.etiquetasDoProjeto.mock.calls.length
    expect(listas).toBe(1)
    avisar({ kind: 'project' })
    await waitFor(() => expect(dublê.etiquetasDoProjeto.mock.calls.length).toBe(listas + 1))
    await waitFor(() => expect(dublê.atualizar).toHaveBeenCalledTimes(2))
  })

  it('depois de comentar, a conversa continua chegando ao vivo, e o proprio comentario nao some', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const aberto = { Closure: null, InfoRequest: null, CanAskInfo: false, Contexts: [] }
    dublê.abrir.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    dublê.atualizar.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    const fala = (PublicId: string, Body: string) => ({
      PublicId,
      AuthorName: 'Alguém',
      Body,
      CreatedAt: '2026-09-14T12:00:00.000Z',
    })
    dublê.comentarInterno.mockResolvedValue(fala('c-meu', 'suspeito do cache'))

    montar('p-1', '/p/p-1/r-1')
    const interno = await screen.findByRole('textbox', { name: 'Entre o time' })
    fireEvent.change(interno, { target: { value: 'suspeito do cache' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comentar entre o time' }))
    await screen.findByText('suspeito do cache')

    // A releitura que o aviso pede foi feita antes do comentario gravar: traz so o
    // de outra pessoa.
    dublê.listarComentarios.mockResolvedValue({
      Internal: [fala('c-outro', 'reproduzi no celular')],
      Public: [],
    })
    cardMudou('r-1', 's-1')

    expect(await screen.findByText('reproduzi no celular')).toBeTruthy()
    expect(screen.getByText('suspeito do cache')).toBeTruthy()
  })

  it('a fala que chega ao vivo acima do campo em que a pessoa escreve nao tira o campo da tela', async () => {
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const aberto = { Closure: null, InfoRequest: null, CanAskInfo: false, Contexts: [] }
    dublê.abrir.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    dublê.atualizar.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    const rolar = vi.fn()
    const original = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = rolar

    try {
      montar('p-1', '/p/p-1/r-1')
      const campo = await screen.findByRole('textbox', { name: 'Entre o time' })
      campo.focus()
      fireEvent.change(campo, { target: { value: 'escrevendo...' } })
      rolar.mockClear()

      dublê.listarComentarios.mockResolvedValue({
        Internal: [
          {
            PublicId: 'c-outro',
            AuthorName: 'Alguém',
            Body: 'reproduzi no celular',
            CreatedAt: '2026-09-14T12:00:00.000Z',
          },
        ],
        Public: [],
      })
      cardMudou('r-1', 's-1')

      await screen.findByText('reproduzi no celular')
      expect(rolar).toHaveBeenCalledWith({ block: 'nearest' })
      expect(rolar.mock.contexts.at(-1)).toBe(campo)
      expect((campo as HTMLTextAreaElement).value).toBe('escrevendo...')
    } finally {
      HTMLElement.prototype.scrollIntoView = original
    }
  })

  it('duas releituras do card aberto fora de ordem: a mais velha, chegando depois, nao vale', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const aberto = { Closure: null, InfoRequest: null, CanAskInfo: false, Contexts: [] }
    dublê.abrir.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    let soltarVelha: () => void = () => {}
    dublê.atualizar
      .mockImplementationOnce(
        () =>
          new Promise((pronto) => {
            soltarVelha = () => pronto({ ...relato('r-1', 'o botao some'), ...aberto })
          }),
      )
      .mockResolvedValue({
        ...relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
        ...aberto,
      })

    montar('p-1', '/p/p-1/r-1')
    const campo = await screen.findByRole('combobox', { name: 'Mover para a coluna' })

    cardMudou('r-1', 's-1')
    cardMudou('r-1', 's-2')
    await waitFor(() => expect(campo.textContent).toContain('Pronto'))

    await act(async () => soltarVelha())
    await act(() => new Promise((pronto) => setTimeout(pronto, 20)))
    expect(campo.textContent).toContain('Pronto')
    expect(dublê.atualizar).toHaveBeenCalledTimes(2)
  })

  it('a releitura ao vivo que chega depois do proprio movimento nao volta o card para a coluna antiga', async () => {
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1), contagem('s-2', 'Pronto', 0)])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const aberto = { Closure: null, InfoRequest: null, CanAskInfo: false, Contexts: [] }
    dublê.abrir.mockResolvedValue({ ...relato('r-1', 'o botao some'), ...aberto })
    dublê.mover.mockReset()
    dublê.mover.mockResolvedValue(
      relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
    )
    // A primeira releitura demora, e foi lida antes do movimento: ainda em Analise.
    let soltarVelha: () => void = () => {}
    dublê.atualizar
      .mockImplementationOnce(
        () =>
          new Promise((pronto) => {
            soltarVelha = () => pronto({ ...relato('r-1', 'o botao some'), ...aberto })
          }),
      )
      .mockResolvedValue({
        ...relato('r-1', 'o botao some', { StatePublicId: 's-2', StateName: 'Pronto' }),
        ...aberto,
      })

    montar('p-1', '/p/p-1/r-1')
    const campo = await screen.findByRole('combobox', { name: 'Mover para a coluna' })

    cardMudou('r-1', 's-1')
    await waitFor(() => expect(dublê.atualizar).toHaveBeenCalledTimes(1))
    await escolherNoSelect(screen, fireEvent, 'Mover para a coluna', 'Pronto')
    await waitFor(() => expect(campo.textContent).toContain('Pronto'))

    await act(async () => soltarVelha())

    // A velha nao vale; a tela le de novo, e fica em Pronto.
    await waitFor(() => expect(dublê.atualizar).toHaveBeenCalledTimes(2))
    await act(() => new Promise((pronto) => setTimeout(pronto, 20)))
    expect(campo.textContent).toContain('Pronto')
  })
})

describe('os filtros e a busca', () => {
  afterEach(cleanup)

  beforeEach(() => {
    papel.atual = 'Administrator'
    for (const mock of [dublê.listar, dublê.contar, dublê.ciclo]) mock.mockReset()
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 1)])
    dublê.ciclo.mockResolvedValue({ LastColumnVisibleDays: 14, DueSoonDays: 2 })
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    aoVivo.estado.handlers = null
    window.localStorage.clear()
    // Estes testes sao da tabela corrida: a lista em blocos tem os testes dela.
    window.localStorage.setItem('pds.web.trabalho.lista-blocos', 'none')
    window.localStorage.setItem('pds.web.trabalho.lista-blocos.sprints', 'none')
    window.sessionStorage.clear()
  })

  const ultimaLista = () => dublê.listar.mock.calls.at(-1)
  const ultimaContagem = () => dublê.contar.mock.calls.at(-1)

  it('"Meus cards" le a lista e a contagem com o filtro, e desligar volta a tudo', async () => {
    montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })
    expect(ultimaLista()?.[4]).toBeUndefined()

    const meus = screen.getByRole('button', { name: 'Meus cards' })
    fireEvent.click(meus)

    expect(meus.getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(ultimaLista()?.[4]?.filters?.assignees).toEqual(['me']))
    await waitFor(() => expect(ultimaContagem()?.[1]?.assignees).toEqual(['me']))

    fireEvent.click(meus)
    await waitFor(() => expect(ultimaLista()?.[4]).toBeUndefined())
    await waitFor(() => expect(ultimaContagem()?.[1]).toBeUndefined())
  })

  it('a busca vale depois que a pessoa para de digitar', async () => {
    montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })
    const leiturasAntes = dublê.listar.mock.calls.length

    const busca = screen.getByRole('searchbox', { name: 'Buscar cards' })
    fireEvent.change(busca, { target: { value: 'pag' } })
    fireEvent.change(busca, { target: { value: 'pagamento' } })

    await waitFor(() => expect(ultimaLista()?.[4]?.filters?.search).toBe('pagamento'))
    // Uma leitura so, pela palavra inteira — e nao uma por letra.
    expect(dublê.listar.mock.calls.length).toBe(leiturasAntes + 1)
  })

  it('nada passa nos filtros: a tela diz isso, e "Limpar filtros" volta a tudo', async () => {
    montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })

    dublê.listar.mockResolvedValue({ reports: [], total: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))

    expect(await screen.findByText(/Nenhum card passa nos filtros\./)).toBeTruthy()
    expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true)

    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    const limpar = screen.getAllByRole('button', { name: /Limpar filtros/ })
    fireEvent.click(limpar[limpar.length - 1] as HTMLElement)

    expect(await screen.findByRole('link', { name: entreAspas('o botao some') })).toBeTruthy()
    expect(ultimaLista()?.[4]).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Vencidos' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
  })

  it('o filtro fica lembrado ao sair da tela e voltar', async () => {
    montar()
    await screen.findByRole('link', { name: entreAspas('o botao some') })
    fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))
    await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true))
    cleanup()

    montar()
    await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true))
    expect(screen.getByRole('button', { name: 'Vencidos' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })
})

/**
 * A LISTA: A ORDEM, OS FILTROS, O LOTE, O CARD NOVO E OS ATALHOS.
 *
 * - **A ordem e da API, e lembrada a parte** (L-01). O cabecalho e o menu "Ordem" pedem
 *   a lista com `sort`: ordenar no navegador ordenaria so a pagina que chegou. O
 *   primeiro clique vai na direcao que responde a pergunta (o prazo mais perto, a
 *   prioridade mais alta), o segundo inverte. A ordem fica na aba, por projeto, e o
 *   "Limpar filtros" nao a desfaz — ordem nao e filtro, nao esconde card nenhum. "Mais
 *   novos primeiro" e a de sempre, e nao fica guardada.
 * - **"Em aberto" e as subtarefas** (L-02, L-25) valem na lista e na contagem; nos
 *   arquivados, "Vencidos" e "Em aberto" so ficam se estiverem ligados.
 * - **A coluna mora nos filtros** (L-07): lembrada, limpa, contada — e a que sai do
 *   projeto sai do filtro sozinha, senao ficaria ligada sobre o que nao existe.
 * - **O lote alcanca o que nao esta na tela** (L-04) **e se desfaz** (L-03): o resto da
 *   lista e lido com os mesmos filtros; o "Desfazer" anda no rodape, e o card que nao
 *   voltou aparece no dialogo, dito como "nao voltou".
 * - **O card criado so entra pela frente na lista de sempre** (L-05): com filtro, coluna
 *   ou ordem, quem decide se ele aparece, e onde, e a releitura.
 * - **Os atalhos** (L-19) nao roubam a tecla de quem escreve, nem a de uma caixa de
 *   escolha, de um menu ou de um dialogo aberto; da caixa de marcar da tabela, valem.
 * - **"Buscando…"** (L-09): a lista velha nao se passa por resultado, e o lote nao muda
 *   as linhas velhas.
 * - **Os arquivados** (L-16) dizem como sair, e nao oferecem criar o que nao apareceria
 *   ali.
 *
 * As sprints ficam desligadas: o recorte da sprint, o "Entra em" e o "Levar para a
 * Sprint" tem testes proprios.
 */
describe('a lista', () => {
  afterEach(cleanup)

  beforeEach(() => {
    papel.atual = 'Administrator'
    for (const mock of Object.values(dublê)) mock.mockReset()
    dublê.listarComentarios.mockResolvedValue({ Internal: [], Public: [] })
    dublê.historico.mockResolvedValue([])
    dublê.anexos.mockResolvedValue([])
    dublê.ciclo.mockResolvedValue({ LastColumnVisibleDays: 14, DueSoonDays: 2 })
    dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 2), contagem('s-2', 'Pronto', 1)])
    dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 1 })
    aoVivo.estado.handlers = null
    useToastStore.setState({ toasts: [] })
  })

  const ultimaLista = () => dublê.listar.mock.calls.at(-1)
  const ultimaContagem = () => dublê.contar.mock.calls.at(-1)
  /** Os avisos da tela, do mais velho para o mais novo: o `Toaster` nao esta montado. */
  const avisos = () => useToastStore.getState().toasts
  /**
   * O botao do ultimo aviso, como o `Toaster` o roda. Entre chaves: o "Abrir" navega, e
   * a promessa do `navigate` devolvida ao `act` o faria esperar um `await` que nao vem.
   */
  const clicarNoAviso = () =>
    act(() => {
      avisos().at(-1)?.action?.run()
    })
  /** A lista de sempre na tela, depois da primeira leitura. */
  const listaNaTela = () => screen.findByRole('link', { name: entreAspas('o botao some') })
  /** A releitura com o filtro novo chegou: o campo deixou de dizer "Buscando…". */
  const releu = () => waitFor(() => expect(screen.queryByText('Buscando…')).toBeNull())

  /** O botao de ordenar de um cabecalho: o nome comeca pelo da coluna ("Prazo, ordenar por prazo"). */
  const ordenarPor = (rotulo: string) =>
    screen.getByRole('button', { name: new RegExp(`^${rotulo},`) })
  /** A celula do cabecalho, onde mora o `aria-sort`. */
  const cabecalho = (rotulo: string) =>
    screen.getByRole('columnheader', { name: new RegExp(`^${rotulo},`) })
  const ordemGuardada = () =>
    JSON.parse(window.sessionStorage.getItem('pds.web.trabalho.ordem.p-1') ?? 'null')

  /** O card que o "Novo card" cria, como a API devolve: o resumo, e o card aberto. */
  const resumoDoNovo = (extra: Partial<ReportSummaryViewModel> = {}) =>
    relato('t-36', '', {
      Kind: 'Team',
      Number: 36,
      Title: 'Revisar o frete',
      TrackingCode: null,
      Type: null,
      Text: null,
      Route: null,
      Origin: null,
      AcceptsQuestions: null,
      CreatedAt: '2026-10-08T12:00:00.000Z',
      ...extra,
    })
  const cardNovo = (extra: Partial<ReportSummaryViewModel> = {}) => ({
    ...resumoDoNovo(extra),
    Description: null,
    CreatedByName: 'Ana',
    CanArchive: true,
    ArchiveCloses: false,
    Closure: null,
    InfoRequest: null,
    CanAskInfo: false,
    ModerationState: 'Pending',
    Contexts: [],
    Reopenings: [],
  })

  /** Cria um card pelo "Novo card" do topo, so com o titulo, e espera o dialogo fechar. */
  async function criarCard() {
    fireEvent.click(screen.getByRole('button', { name: 'Novo card' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Título' }), {
      target: { value: 'Revisar o frete' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Criar card' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo card' })).toBeNull())
  }

  describe('a ordem', () => {
    it('o cabecalho pede a lista na ordem dele: o primeiro clique na direcao que responde a pergunta, o segundo inverte', async () => {
      montar()
      await listaNaTela()
      // De saida, a ordem de sempre — o mais novo primeiro —, e o cabecalho "Criado" diz.
      expect(cabecalho('Criado').getAttribute('aria-sort')).toBe('descending')
      expect(ultimaLista()).toEqual(['p-1', 1, null, false])

      // O prazo mais perto e a prioridade mais alta primeiro; o numero, a coluna (na
      // ordem do quadro) e o responsavel, de cima para baixo.
      const primeiros: [string, ReportSortField, 'asc' | 'desc'][] = [
        ['Nº', 'number', 'asc'],
        ['Coluna', 'state', 'asc'],
        ['Responsável', 'assignee', 'asc'],
        ['Prioridade', 'priority', 'desc'],
        ['Prazo', 'due', 'asc'],
      ]
      const sentido = (dir: 'asc' | 'desc') => (dir === 'asc' ? 'ascending' : 'descending')
      for (const [rotulo, campo, dir] of primeiros) {
        fireEvent.click(ordenarPor(rotulo))
        await waitFor(() => expect(ultimaLista()?.[4]?.sort).toEqual({ field: campo, dir }))
        expect(cabecalho(rotulo).getAttribute('aria-sort')).toBe(sentido(dir))
        // So o cabecalho da ordem que vale diz a ordem.
        expect(cabecalho('Criado').getAttribute('aria-sort')).toBeNull()

        const inversa = dir === 'asc' ? 'desc' : 'asc'
        fireEvent.click(ordenarPor(rotulo))
        await waitFor(() =>
          expect(ultimaLista()?.[4]?.sort).toEqual({ field: campo, dir: inversa }),
        )
        expect(cabecalho(rotulo).getAttribute('aria-sort')).toBe(sentido(inversa))
      }
      // Cada ordem nova e uma lista nova, da primeira pagina: a API ordena tudo, e nao a
      // pagina que ja estava na tela.
      expect(dublê.listar.mock.calls.every((chamada) => chamada[1] === 1)).toBe(true)
    })

    it('"Criado" ja e a ordem de sempre: o clique inverte, e o seguinte volta a de sempre, sem nada guardado', async () => {
      montar()
      await listaNaTela()

      fireEvent.click(ordenarPor('Criado'))
      await waitFor(() =>
        expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'created', dir: 'asc' }),
      )
      expect(cabecalho('Criado').getAttribute('aria-sort')).toBe('ascending')
      expect(ordemGuardada()).toEqual({ field: 'created', dir: 'asc' })

      // Voltar ao mais novo primeiro e voltar a lista de sempre: a leitura sem ordem
      // nenhuma, e nada fica guardado.
      fireEvent.click(ordenarPor('Criado'))
      await waitFor(() => expect(ultimaLista()).toEqual(['p-1', 1, null, false]))
      expect(cabecalho('Criado').getAttribute('aria-sort')).toBe('descending')
      expect(ordemGuardada()).toBeNull()
    })

    it('o menu "Ordem" da barra ordena tambem; por "Atualizado", a ultima coluna diz "Atualizado" e mostra a ultima mudanca', async () => {
      dublê.listar.mockResolvedValue({
        reports: [
          relato('r-1', 'o botao some', {
            CreatedAt: '2026-09-01T12:00:00.000Z',
            UpdatedAt: '2026-10-03T12:00:00.000Z',
          }),
        ],
        total: 1,
      })
      montar()
      const quando = async () =>
        (await listaNaTela()).closest('tr')?.querySelector('time')?.getAttribute('datetime')
      expect(await quando()).toBe('2026-09-01T12:00:00.000Z')

      // No celular os cabecalhos de prazo e prioridade saem: o menu e o caminho ali.
      await abrirMenu('Ordem: Mais novos primeiro')
      fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Prazo mais perto' }))
      await waitFor(() => expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'due', dir: 'asc' }))
      // Escolher nao fecha: a pessoa experimenta com o menu aberto, e fecha quando quiser.
      expect(screen.getByRole('menu')).toBeTruthy()
      await fecharMenu()
      expect(cabecalho('Prazo').getAttribute('aria-sort')).toBe('ascending')
      // O botao do menu diz a ordem que vale.
      expect(screen.getByRole('button', { name: 'Ordem: Prazo mais perto' })).toBeTruthy()

      await abrirMenu('Ordem: Prazo mais perto')
      fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Atualizados há pouco' }))
      await waitFor(() =>
        expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'updated', dir: 'desc' }),
      )
      // Escolher nao fecha: a pessoa experimenta com o menu aberto, e fecha quando quiser.
      expect(screen.getByRole('menu')).toBeTruthy()
      await fecharMenu()
      // A ultima coluna troca de nome e de data: ordenar pela ultima mudanca mostrando
      // quando o card chegou nao deixaria conferir a ordem.
      expect(cabecalho('Atualizado').getAttribute('aria-sort')).toBe('descending')
      expect(screen.queryByRole('columnheader', { name: /^Criado/ })).toBeNull()
      expect(await quando()).toBe('2026-10-03T12:00:00.000Z')

      // "Mais novos primeiro" e a ordem de sempre: a leitura sem ordem, e nada guardado.
      await abrirMenu('Ordem: Atualizados há pouco')
      fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Mais novos primeiro' }))
      await waitFor(() => expect(ultimaLista()).toEqual(['p-1', 1, null, false]))
      // Escolher nao fecha: a pessoa experimenta com o menu aberto, e fecha quando quiser.
      expect(screen.getByRole('menu')).toBeTruthy()
      await fecharMenu()
      expect(ordemGuardada()).toBeNull()
      expect(cabecalho('Criado').getAttribute('aria-sort')).toBe('descending')
      expect(await quando()).toBe('2026-09-01T12:00:00.000Z')
    })

    it('a ordem fica lembrada na aba, por projeto: o "Limpar filtros" nao a desfaz, sair e voltar a traz, e numa aba nova e a de sempre', async () => {
      const router = montar()
      await listaNaTela()
      fireEvent.click(ordenarPor('Prazo'))
      await waitFor(() => expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'due', dir: 'asc' }))
      // Guardada a parte dos filtros.
      expect(ordemGuardada()).toEqual({ field: 'due', dir: 'asc' })
      expect(window.sessionStorage.getItem('pds.web.trabalho.filtros.p-1')).toBeNull()
      // Ordem nao e filtro: nao esconde card nenhum, e nao pede "Limpar filtros".
      expect(screen.queryByRole('button', { name: /Limpar filtros/ })).toBeNull()

      // O "Limpar filtros" desliga o filtro, e a ordem fica.
      fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true))
      fireEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }))
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(false))
      expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'due', dir: 'asc' })
      expect(cabecalho('Prazo').getAttribute('aria-sort')).toBe('ascending')
      expect(ordemGuardada()).toEqual({ field: 'due', dir: 'asc' })

      // Outro projeto tem a ordem dele — aqui, a de sempre —, desde a primeira leitura.
      await router.navigate('/p/p-2')
      await waitFor(() => expect(ultimaLista()).toEqual(['p-2', 1, null, false]))
      const doOutro = dublê.listar.mock.calls.filter(([projeto]) => projeto === 'p-2')
      expect(doOutro.every((chamada) => chamada[4]?.sort === undefined)).toBe(true)
      await router.navigate('/p/p-1')
      await waitFor(() =>
        expect(ultimaLista()).toEqual([
          'p-1',
          1,
          null,
          false,
          expect.objectContaining({ sort: { field: 'due', dir: 'asc' } }),
        ]),
      )

      // Sair da tela e voltar: a primeira leitura ja vem na ordem guardada.
      cleanup()
      dublê.listar.mockClear()
      montar()
      await listaNaTela()
      expect(dublê.listar.mock.calls[0]?.[4]?.sort).toEqual({ field: 'due', dir: 'asc' })
      expect(cabecalho('Prazo').getAttribute('aria-sort')).toBe('ascending')

      // Numa aba nova, nada guardado: a ordem de sempre.
      cleanup()
      window.sessionStorage.clear()
      dublê.listar.mockClear()
      montar()
      await listaNaTela()
      expect(dublê.listar.mock.calls[0]).toEqual(['p-1', 1, null, false])
      expect(cabecalho('Criado').getAttribute('aria-sort')).toBe('descending')
    })
  })

  describe('"Em aberto", as subtarefas e os arquivados', () => {
    it('"Em aberto" le a lista e a contagem so com o que nao terminou; desligar volta a tudo', async () => {
      montar()
      await listaNaTela()

      const abertos = screen.getByRole('button', { name: 'Em aberto' })
      expect(abertos.getAttribute('aria-pressed')).toBe('false')
      fireEvent.click(abertos)

      expect(abertos.getAttribute('aria-pressed')).toBe('true')
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.open).toBe(true))
      // A contagem das colunas e a mesma pergunta: os numeros do menu "Coluna" batem.
      await waitFor(() => expect(ultimaContagem()?.[1]?.open).toBe(true))

      fireEvent.click(abertos)
      await waitFor(() => expect(ultimaLista()).toEqual(['p-1', 1, null, false]))
      await waitFor(() => expect(ultimaContagem()?.[1]).toBeUndefined())
    })

    it('nos arquivados, a busca e os filtros sao so do modal: "Vencidos" e "Em aberto" nao aparecem, e os da tela nao entram nem mudam', async () => {
      montar()
      await listaNaTela()
      // Na tela, "Vencidos" ligado.
      fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))
      await waitFor(() => expect(ultimaLista()?.[4]?.filters).toMatchObject({ overdue: true }))

      fireEvent.click(screen.getByRole('button', { name: 'Arquivados' }))
      const modal = await screen.findByRole('dialog', { name: 'Arquivados' })
      // Os arquivados sao lidos sem os filtros da tela.
      await waitFor(() => expect(ultimaLista()).toEqual(['p-1', 1, null, true]))
      // O que ja saiu da tela de Trabalho nao vence nem esta "em aberto" ali.
      expect(within(modal).queryByRole('button', { name: 'Vencidos' })).toBeNull()
      expect(within(modal).queryByRole('button', { name: 'Em aberto' })).toBeNull()

      // Procurar la le so os arquivados: a lista de tras nao e relida com a busca.
      fireEvent.change(within(modal).getByRole('searchbox', { name: 'Buscar cards' }), {
        target: { value: 'botao' },
      })
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.search).toBe('botao'))
      expect(ultimaLista()?.[3]).toBe(true)
      expect(
        dublê.listar.mock.calls.some(
          (chamada) => chamada[3] === false && chamada[4]?.filters?.search === 'botao',
        ),
      ).toBe(false)

      // Fechar volta para a tela como estava, com o "Vencidos" ainda ligado.
      fireEvent.keyDown(modal, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Arquivados' })).toBeNull())
      expect(screen.getByRole('button', { name: 'Vencidos' }).getAttribute('aria-pressed')).toBe(
        'true',
      )
    })

    it('o card aberto pelos arquivados anda entre os arquivados, e fechar o card volta ao modal', async () => {
      const arquivado = (id: string, texto: string) =>
        relato(id, texto, { ArchivedAt: '2026-11-01T12:00:00Z' })
      dublê.listar.mockImplementation(async (_projeto, _pagina, _estado, arquivados) =>
        arquivados
          ? {
              reports: [arquivado('a-1', 'o cupom antigo'), arquivado('a-2', 'o frete antigo')],
              total: 2,
            }
          : { reports: [relato('r-1', 'o botao some')], total: 1 },
      )
      dublê.abrir.mockImplementation(async (_projeto, id: string) => ({
        ...arquivado(id, id === 'a-1' ? 'o cupom antigo' : 'o frete antigo'),
        Closure: null,
        InfoRequest: null,
        CanAskInfo: false,
        Contexts: [],
      }))
      montar()
      await screen.findByRole('link', { name: entreAspas('o botao some') })

      fireEvent.click(screen.getByRole('button', { name: 'Arquivados' }))
      const modal = await screen.findByRole('dialog', { name: 'Arquivados' })
      fireEvent.click(
        await within(modal).findByRole('link', { name: entreAspas('o cupom antigo') }),
      )
      await waitFor(() => expect(dublê.abrir).toHaveBeenLastCalledWith('p-1', 'a-1'))

      // O proximo e o outro arquivado, e nao um card do Trabalho.
      fireEvent.click(await screen.findByRole('button', { name: 'Próximo card' }))
      await waitFor(() => expect(dublê.abrir).toHaveBeenLastCalledWith('p-1', 'a-2'))

      // Fechar o card volta para o modal, que continua aberto.
      const card = screen.getAllByRole('dialog').at(-1) as HTMLElement
      fireEvent.click(within(card).getByRole('button', { name: 'Fechar' }))
      await waitFor(() => expect(screen.getByRole('dialog', { name: 'Arquivados' })).toBeTruthy())
      expect(
        within(screen.getByRole('dialog', { name: 'Arquivados' })).getByText('2 cards arquivados'),
      ).toBeTruthy()
    })

    it('os arquivados abrem num modal por cima: sem o menu "Coluna", e a tela de tras fica com a coluna marcada', async () => {
      montar()
      await listaNaTela()
      await abrirMenu('Coluna')
      fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (2)' }))
      await fecharMenu()
      await waitFor(() => expect(ultimaLista()?.[4]?.columns).toEqual(['s-1']))
      const leiturasDaTela = dublê.listar.mock.calls.filter(
        (chamada) => chamada[3] === false,
      ).length

      fireEvent.click(screen.getByRole('button', { name: 'Arquivados' }))
      const modal = await screen.findByRole('dialog', { name: 'Arquivados' })
      // A lista dos arquivados, sem a coluna: a contagem das colunas e a da tela de
      // Trabalho, e nao conta arquivado.
      await waitFor(() => expect(ultimaLista()).toEqual(['p-1', 1, null, true]))
      // A tela nao trocou: o titulo e o Novo card continuam atras do modal.
      expect(screen.getByRole('heading', { level: 1, name: 'Trabalho', hidden: true })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Novo card', hidden: true })).toBeTruthy()
      // O menu "Coluna" nao existe no modal (o cabecalho que ordena pela coluna fica).
      expect(within(modal).queryByRole('button', { name: /^Coluna(:|$)/ })).toBeNull()
      expect(within(modal).queryByRole('button', { name: /Limpar filtros/ })).toBeNull()
      // A lista de tras nao foi relida.
      expect(dublê.listar.mock.calls.filter((chamada) => chamada[3] === false).length).toBe(
        leiturasDaTela,
      )

      // O X fecha e volta para a tela como estava.
      fireEvent.click(within(modal).getByRole('button', { name: 'Fechar' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Arquivados' })).toBeNull())
      expect(screen.getByRole('button', { name: 'Novo card' })).toBeTruthy()
      expect(await marcadosNoFiltrar('Coluna')).toBe('Análise')
    })
  })

  describe('o menu "Coluna"', () => {
    it('as colunas marcadas contam nos filtros ligados, ficam lembradas ao sair e voltar, e o "Limpar filtros" as limpa', async () => {
      montar()
      await listaNaTela()
      await abrirMenu('Coluna')
      fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (2)' }))
      await fecharMenu()
      await waitFor(() => expect(ultimaLista()?.[4]?.columns).toEqual(['s-1']))
      // Conta como filtro ligado: no "Limpar filtros" e no "Filtros" do celular.
      // (O leitor de tela ouve "Limpar filtros (1 ligado)"; o jsdom junta sem o espaco.)
      expect(screen.getByRole('button', { name: /^Limpar filtros\s*\(1 ligado\)$/ })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeTruthy()

      // Sair da tela e voltar: a coluna volta marcada, e a primeira leitura ja vem com ela.
      cleanup()
      dublê.listar.mockClear()
      montar()
      await listaNaTela()
      expect(dublê.listar.mock.calls[0]?.[4]?.columns).toEqual(['s-1'])
      expect(await marcadosNoFiltrar('Coluna')).toBe('Análise')

      // "Limpar filtros" limpa a coluna tambem — e o que ficou guardado na aba.
      fireEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }))
      await waitFor(() => expect(ultimaLista()).toEqual(['p-1', 1, null, false]))
      expect(await marcadosNoFiltrar('Coluna')).toBe('')
      expect(window.sessionStorage.getItem('pds.web.trabalho.filtros.p-1')).toBeNull()
    })

    it('a coluna que sai do projeto sai do filtro sozinha: ligada, ela ficaria sobre o que nao existe', async () => {
      montar()
      await listaNaTela()
      await abrirMenu('Coluna')
      fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (2)' }))
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Pronto (1)' }))
      await fecharMenu()
      await waitFor(() => expect(ultimaLista()?.[4]?.columns).toEqual(['s-1', 's-2']))

      // Outra pessoa apagou "Pronto": a configuracao mudou, e a contagem relida nao a tem.
      dublê.contar.mockResolvedValue([contagem('s-1', 'Análise', 2)])
      avisar({ kind: 'project' })

      await waitFor(() => expect(ultimaLista()?.[4]?.columns).toEqual(['s-1']))
      expect(await marcadosNoFiltrar('Coluna')).toBe('Análise')
      // O guardado na aba tambem: voltar a tela nao a traz de volta.
      expect(
        JSON.parse(window.sessionStorage.getItem('pds.web.trabalho.filtros.p-1') ?? '{}').columns,
      ).toEqual(['s-1'])
    })
  })

  describe('o lote na tela', () => {
    const ANA: TeamMemberViewModel = {
      UserPublicId: 'u-ana',
      Name: 'Ana',
      Email: null,
      AvatarUrl: null,
      Role: 'Member',
      IsAccountOwner: false,
      IsYou: false,
      JoinedAt: null,
    }

    /** Marca a pagina e poe a Ana como responsavel pelo lote; espera a lista relida. */
    async function porAAnaNaPagina() {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar os cards desta página' }))
      const lote = await screen.findByRole('region', { name: 'Ações em lote' })
      fireEvent.pointerDown(within(lote).getByRole('button', { name: 'Responsável' }), {
        button: 0,
        ctrlKey: false,
        pointerType: 'mouse',
      })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Ana' }))
      await waitFor(() => expect(avisos().at(-1)?.message).toBe('Responsável: Ana (2 cards).'))
      // A primeira leitura e a do fim do lote: dai em diante, so o que o "Desfazer" pedir.
      await waitFor(() => expect(dublê.listar).toHaveBeenCalledTimes(2))
      return lote
    }

    it('com a pagina toda marcada e mais por vir, "Selecionar os N que passam nos filtros" le o resto com os filtros e marca tudo', async () => {
      const paginas: Record<number, ReportSummaryViewModel[]> = {
        1: [relato('r-1', 'um'), relato('r-2', 'dois')],
        2: [relato('r-3', 'tres'), relato('r-4', 'quatro')],
        3: [relato('r-5', 'cinco')],
      }
      dublê.listar.mockImplementation(async (_projeto, pagina) => ({
        reports: paginas[pagina] ?? [],
        total: 5,
      }))
      montar()
      await screen.findByRole('link', { name: entreAspas('um') })
      fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true))
      await releu()

      fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar os cards desta página' }))
      const lote = await screen.findByRole('region', { name: 'Ações em lote' })
      // O lote sairia pela metade sem ninguem perceber: a barra diz, e oferece o resto.
      expect(within(lote).getByText('2 selecionados nesta página.')).toBeTruthy()
      const antes = dublê.listar.mock.calls.length
      fireEvent.click(
        within(lote).getByRole('button', { name: 'Selecionar os 5 que passam nos filtros' }),
      )

      await waitFor(() => expect(within(lote).getByText('5 selecionados')).toBeTruthy())
      // Leu so as paginas que faltavam, e com os mesmos filtros: "os que passam nos filtros".
      const lidas = dublê.listar.mock.calls.slice(antes)
      expect(lidas.map((chamada) => chamada[1])).toEqual([2, 3])
      expect(lidas.every((chamada) => chamada[4]?.filters?.overdue === true)).toBe(true)
      // O que chegou esta na tela, e marcado.
      const caixas = screen.getAllByRole('checkbox', { name: /^Selecionar #/ })
      expect(caixas).toHaveLength(5)
      expect(caixas.every((caixa) => (caixa as HTMLInputElement).checked)).toBe(true)
      expect(screen.getByText('5 de 5 cards')).toBeTruthy()
    })

    it('"Desfazer" devolve card por card, com o andamento no rodape; no fim, o aviso e a lista relida', async () => {
      dublê.listar.mockResolvedValue({
        reports: [relato('r-1', 'um'), relato('r-2', 'dois')],
        total: 2,
      })
      dublê.time.mockResolvedValue([ANA])
      dublê.responsavel.mockResolvedValue({})
      montar()
      await screen.findByRole('link', { name: entreAspas('um') })
      await porAAnaNaPagina()
      expect(avisos().at(-1)?.action?.label).toBe('Desfazer')
      const contagens = dublê.contar.mock.calls.length

      // Cada volta fica no ar ate o teste mandar, como na rede.
      const voltas: (() => void)[] = []
      dublê.responsavel.mockImplementation(
        () => new Promise((pronto) => voltas.push(() => pronto({}))),
      )
      // A volta rele o card: ele ainda esta com a Ana, como o lote deixou.
      dublê.atualizar.mockImplementation(async () => ({
        Assignee: { UserPublicId: ANA.UserPublicId },
      }))
      clicarNoAviso()

      // O andamento fica no rodape da lista: a barra do lote pode ter saido da tela.
      const andamento = await screen.findByText('Desfazendo 0 de 2…')
      expect(andamento.closest('footer')).toBeTruthy()
      expect(dublê.responsavel).toHaveBeenLastCalledWith('p-1', 'r-1', { UserPublicId: null })
      await act(async () => voltas[0]?.())
      expect(await screen.findByText('Desfazendo 1 de 2…')).toBeTruthy()
      // Um de cada vez: o segundo so sai depois do primeiro.
      expect(voltas).toHaveLength(2)
      expect(dublê.responsavel).toHaveBeenLastCalledWith('p-1', 'r-2', { UserPublicId: null })
      await act(async () => voltas[1]?.())

      await waitFor(() =>
        expect(avisos().at(-1)?.message).toBe('Desfeito: os 2 cards voltaram como estavam.'),
      )
      expect(screen.queryByText(/^Desfazendo/)).toBeNull()
      // A lista e a contagem sao relidas: a tela mostra os cards como voltaram.
      await waitFor(() => expect(dublê.listar).toHaveBeenCalledTimes(3))
      await waitFor(() => expect(dublê.contar.mock.calls.length).toBeGreaterThan(contagens))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('o card que nao voltou no "Desfazer" aparece no dialogo "1 card não voltou", com o porque', async () => {
      dublê.listar.mockResolvedValue({
        reports: [relato('r-1', 'um'), relato('r-2', 'dois')],
        total: 2,
      })
      dublê.time.mockResolvedValue([ANA])
      dublê.responsavel.mockResolvedValue({})
      montar()
      await screen.findByRole('link', { name: entreAspas('um') })
      await porAAnaNaPagina()

      dublê.responsavel.mockReset()
      dublê.responsavel
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new PanelError('Card arquivado.', 409))
      dublê.atualizar.mockImplementation(async () => ({
        Assignee: { UserPublicId: ANA.UserPublicId },
      }))
      clicarNoAviso()

      const dialogo = await screen.findByRole('dialog')
      // **O ponto do teste.** Sao cards que nao *voltaram*: eles mudaram no lote, e o
      // dialogo do lote ("nao mudou", "os outros mudaram") contaria o contrario.
      expect(within(dialogo).getByText('1 card não voltou')).toBeTruthy()
      expect(
        within(dialogo).getByText('Os outros voltaram como estavam. Estes ficaram como estão:'),
      ).toBeTruthy()
      expect(within(dialogo).getByText('Card arquivado.')).toBeTruthy()
      expect(within(dialogo).getByRole('link', { name: /dois/ })).toBeTruthy()
      // Nem todos voltaram: nada de "Desfeito".
      expect(avisos().at(-1)?.message).toBe('Responsável: Ana (2 cards).')
    })
  })

  describe('o card criado', () => {
    it('na lista de sempre, entra no topo sem reler a lista; o aviso diz o numero, e "Abrir" abre o card', async () => {
      dublê.criar.mockResolvedValue(cardNovo())
      dublê.abrir.mockResolvedValue(cardNovo())
      const router = montar()
      await listaNaTela()
      const leituras = dublê.listar.mock.calls.length

      await criarCard()

      await waitFor(() => expect(avisos().at(-1)?.message).toBe('#36 criado.'))
      // O mais novo vai no topo da lista de sempre: nada a perguntar a API.
      const linhas = screen.getAllByRole('row')
      expect(
        within(linhas[1] as HTMLElement).getByRole('link', { name: 'Revisar o frete' }),
      ).toBeTruthy()
      expect(screen.getByText('2 de 2 cards')).toBeTruthy()
      expect(dublê.listar.mock.calls.length).toBe(leituras)

      clicarNoAviso()
      await waitFor(() => expect(router.state.location.pathname).toBe('/p/p-1/t-36'))
    })

    it('com um filtro ligado, a lista e relida: o card que nao passa nao entra, e o aviso diz por que', async () => {
      dublê.criar.mockResolvedValue(cardNovo())
      montar()
      await listaNaTela()
      fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true))
      await releu()
      const leituras = dublê.listar.mock.calls.length

      await criarCard()

      // Sem prazo, ele nao e "vencido": a API nao o devolve, e a tela nao o poe a forca.
      await waitFor(() =>
        expect(avisos().at(-1)?.message).toBe(
          '#36 criado. Ele não aparece aqui porque os filtros estão ligados.',
        ),
      )
      expect(avisos().at(-1)?.action?.label).toBe('Abrir')
      expect(dublê.listar.mock.calls.length).toBe(leituras + 1)
      expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true)
      expect(screen.queryByRole('link', { name: 'Revisar o frete' })).toBeNull()
      expect(screen.getByText('1 de 1 card')).toBeTruthy()
    })

    it('com a coluna marcada, a lista e relida: o card que passa aparece onde a API o pos, e o aviso e o simples', async () => {
      dublê.criar.mockResolvedValue(cardNovo())
      montar()
      await listaNaTela()
      await abrirMenu('Coluna')
      fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Análise (2)' }))
      await fecharMenu()
      await waitFor(() => expect(ultimaLista()?.[4]?.columns).toEqual(['s-1']))
      await releu()

      // A API o devolve depois do que ja estava: e ela quem sabe onde ele cai.
      dublê.listar.mockResolvedValue({
        reports: [relato('r-1', 'o botao some'), resumoDoNovo()],
        total: 2,
      })
      await criarCard()

      await waitFor(() => expect(avisos().at(-1)?.message).toBe('#36 criado.'))
      expect(ultimaLista()?.[4]?.columns).toEqual(['s-1'])
      const linhas = screen.getAllByRole('row')
      expect(linhas).toHaveLength(3)
      expect(
        within(linhas[1] as HTMLElement).getByRole('link', { name: entreAspas('o botao some') }),
      ).toBeTruthy()
      expect(
        within(linhas[2] as HTMLElement).getByRole('link', { name: 'Revisar o frete' }),
      ).toBeTruthy()
    })

    it('so com outra ordem, o card que ficou mais abaixo nao e posto na conta de filtro nenhum', async () => {
      dublê.criar.mockResolvedValue(cardNovo())
      // Tres cards no projeto, um so na tela: o novo, sem prazo, vai para o fim da ordem
      // por prazo — fora da pagina relida.
      dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 3 })
      montar()
      await listaNaTela()
      fireEvent.click(ordenarPor('Prazo'))
      await waitFor(() => expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'due', dir: 'asc' }))
      await releu()
      // Nenhum filtro ligado: a ordem nao e filtro.
      expect(screen.queryByRole('button', { name: /Limpar filtros/ })).toBeNull()

      await criarCard()

      // A lista e relida na ordem escolhida — e a API decide onde ele cai.
      await waitFor(() => expect(avisos().at(-1)?.message).toMatch(/^#36 criado\./))
      expect(ultimaLista()?.[4]?.sort).toEqual({ field: 'due', dir: 'asc' })
      expect(avisos().at(-1)?.action?.label).toBe('Abrir')
      // **O ponto do teste.** Dizer que "os filtros estao ligados" mandaria a pessoa
      // procurar um filtro que nao existe: o card esta mais abaixo, pela ordem.
      expect(avisos().at(-1)?.message).not.toContain('filtros')
    })
  })

  describe('os atalhos', () => {
    const busca = () => screen.getByRole('searchbox', { name: 'Buscar cards', hidden: true })

    it('"/" leva a busca e "c" abre o "Novo card"', async () => {
      montar()
      await listaNaTela()

      // A tecla e do atalho: o "/" nao vai parar dentro do campo.
      expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(false)
      expect(document.activeElement).toBe(busca())

      busca().blur()
      fireEvent.keyDown(document.body, { key: 'c' })
      expect(await screen.findByRole('dialog', { name: 'Novo card' })).toBeTruthy()
    })

    it('nao valem escrevendo num campo, com Ctrl, ⌘ ou Alt, nem com um menu aberto', async () => {
      montar()
      await listaNaTela()

      // Escrevendo na busca, "c" e "/" sao letras dela.
      busca().focus()
      fireEvent.keyDown(busca(), { key: 'c' })
      expect(fireEvent.keyDown(busca(), { key: '/' })).toBe(true)
      busca().blur()

      // Com Ctrl, ⌘ ou Alt, a tecla e de outro atalho — o do navegador, o do sistema.
      for (const tecla of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
        fireEvent.keyDown(document.body, { key: 'c', ...tecla })
        expect(fireEvent.keyDown(document.body, { key: '/', ...tecla })).toBe(true)
      }
      expect(document.activeElement).not.toBe(busca())

      // Com um menu aberto, as letras sao dele (pular para o item).
      const tipo = await abrirMenu('Tipo')
      fireEvent.keyDown(tipo, { key: 'c' })
      fireEvent.keyDown(document.body, { key: '/' })
      await fecharMenu()

      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).not.toBe(busca())
    })

    it('com um card aberto, as teclas sao do card: o "c" nao abre outro dialogo, e o "/" nao leva o foco para tras dele', async () => {
      dublê.abrir.mockResolvedValue({
        ...relato('r-1', 'o botao some'),
        Closure: null,
        InfoRequest: null,
        CanAskInfo: false,
        Contexts: [],
      })
      montar('p-1', '/p/p-1/r-1')
      await screen.findByRole('button', { name: 'Fechar' })

      fireEvent.keyDown(document.body, { key: 'c' })
      fireEvent.keyDown(document.body, { key: '/' })

      expect(screen.getAllByRole('dialog')).toHaveLength(1)
      expect(screen.queryByRole('dialog', { name: 'Novo card' })).toBeNull()
      expect(document.activeElement).not.toBe(busca())
    })

    it('nos arquivados, o "c" nao cria; o "/" leva a busca do modal', async () => {
      montar()
      await listaNaTela()
      fireEvent.click(screen.getByRole('button', { name: 'Arquivados' }))
      const modal = await screen.findByRole('dialog', { name: 'Arquivados' })

      fireEvent.keyDown(modal, { key: 'c' })
      expect(screen.queryByRole('dialog', { name: 'Novo card' })).toBeNull()

      fireEvent.keyDown(modal, { key: '/' })
      expect(document.activeElement).toBe(
        within(modal).getByRole('searchbox', { name: 'Buscar cards' }),
      )
    })

    it('com o foco numa caixa de marcar da tabela, os atalhos valem: caixa nao e campo de texto', async () => {
      montar()
      await listaNaTela()
      const caixa = screen.getByRole('checkbox', { name: /^Selecionar #\d+: o botao some$/ })

      // Quem marca cards pelo teclado (Tab e espaco) esta numa caixa: nao escreve nada
      // nela, e o "/" e o "c" nao tem outro dono ali.
      caixa.focus()
      fireEvent.keyDown(caixa, { key: '/' })
      expect(document.activeElement).toBe(busca())

      caixa.focus()
      fireEvent.keyDown(caixa, { key: 'c' })
      expect(await screen.findByRole('dialog', { name: 'Novo card' })).toBeTruthy()
    })

    it('com o foco numa caixa de escolha, fechada ou aberta, a letra e dela: o "c" nao abre o "Novo card"', async () => {
      window.localStorage.setItem('pds.web.trabalho.vista.p-1', 'quadro')
      dublê.listar.mockImplementation(async (_p, _pagina, estado) =>
        estado === 's-1'
          ? { reports: [relato('r-1', 'o botao some')], total: 1 }
          : { reports: [], total: 0 },
      )
      montar()
      const raias = await screen.findByRole('combobox', { name: 'Raias do quadro' })

      // Fechada, a letra pula para a opcao que comeca com ela.
      raias.focus()
      fireEvent.keyDown(raias, { key: 'c' })
      expect(screen.queryByRole('dialog', { name: 'Novo card' })).toBeNull()

      // Aberta, a lista de opcoes e quem ouve.
      fireEvent.pointerDown(raias, { button: 0, ctrlKey: false, pointerType: 'mouse' })
      await screen.findByRole('listbox')
      fireEvent.keyDown(document.body, { key: 'c' })
      expect(screen.queryByRole('dialog', { name: 'Novo card' })).toBeNull()
    })
  })

  describe('"Buscando…"', () => {
    const area = () => screen.getByRole('table').closest('[data-focus-group]') as HTMLElement

    it('relendo por um filtro novo, o campo diz "Buscando…", a tabela fica ocupada, e o lote nao abre menu ate a lista nova chegar', async () => {
      montar()
      await listaNaTela()
      expect(area().getAttribute('aria-busy')).toBeNull()

      const resposta = emVoo<ReportPage>()
      dublê.listar.mockReturnValueOnce(resposta.promessa)
      fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))

      // A lista de antes fica, esmaecida e dita ocupada: sem isso, parecia o resultado.
      expect(await screen.findByText('Buscando…')).toBeTruthy()
      expect(area().getAttribute('aria-busy')).toBe('true')
      expect(screen.getByRole('link', { name: entreAspas('o botao some') })).toBeTruthy()

      // Quem marca uma linha velha nesse meio nao muda nada em lote: os menus esperam —
      // sem desligar o botao, para o foco nao cair no comeco da pagina.
      fireEvent.click(screen.getByRole('checkbox', { name: /^Selecionar #\d+: o botao some$/ }))
      const lote = await screen.findByRole('region', { name: 'Ações em lote' })
      const responsavel = within(lote).getByRole('button', { name: 'Responsável' })
      expect(responsavel.getAttribute('aria-disabled')).toBe('true')
      fireEvent.pointerDown(responsavel, { button: 0, ctrlKey: false, pointerType: 'mouse' })
      expect(screen.queryByRole('menu')).toBeNull()

      await act(async () =>
        resposta.resolver({ reports: [relato('r-1', 'o botao some')], total: 1 }),
      )
      expect(screen.queryByText('Buscando…')).toBeNull()
      expect(area().getAttribute('aria-busy')).toBeNull()
      expect(responsavel.getAttribute('aria-disabled')).toBeNull()
      fireEvent.pointerDown(responsavel, { button: 0, ctrlKey: false, pointerType: 'mouse' })
      expect(await screen.findByRole('menu')).toBeTruthy()
      await fecharMenu()
    })

    it('enquanto a pessoa digita, ja diz "Buscando…", antes de a leitura sair', async () => {
      montar()
      await listaNaTela()
      const leituras = dublê.listar.mock.calls.length

      fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar cards' }), {
        target: { value: 'pagamento' },
      })
      // A busca espera a pessoa parar de digitar; a tela nao finge que a lista e o
      // resultado enquanto isso.
      expect(screen.getByText('Buscando…')).toBeTruthy()
      expect(area().getAttribute('aria-busy')).toBe('true')
      expect(dublê.listar.mock.calls.length).toBe(leituras)

      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.search).toBe('pagamento'))
      await releu()
      expect(area().getAttribute('aria-busy')).toBeNull()
    })
  })

  /**
   * O ENDERECO, AS VISTAS SALVAS, AS ABAS E OS ATALHOS.
   *
   * - **Os filtros vao para o endereco** (trocando a entrada, sem empilhar "voltar"), e
   *   o link com eles vence o lembrado na aba. O card aberto tem o endereco dele.
   * - **"Salvar vista"** guarda os filtros com um nome, por pessoa; a pilula aplica de
   *   uma vez e o "×" apaga.
   * - **As abas dizem quantos cards tem**, com o que a tela ja leu.
   * - **"?" abre os atalhos**, e o Esc desmarca o lote quando nada esta aberto.
   */
  describe('o endereco, as vistas salvas, as abas e os atalhos', () => {
    it('os filtros vao para o endereco sem empilhar historico, e o link com eles vence o lembrado na aba', async () => {
      window.sessionStorage.setItem(
        'pds.web.trabalho.filtros.p-1',
        JSON.stringify({ labels: ['l-velha'] }),
      )
      const router = montar('p-1', '/p/p-1?responsavel=me&vencidos=1')
      await listaNaTela()
      expect(ultimaLista()?.[4]?.filters).toEqual(
        expect.objectContaining({ assignees: ['me'], overdue: true, labels: [] }),
      )
      expect(screen.getByRole('button', { name: 'Vencidos' }).getAttribute('aria-pressed')).toBe(
        'true',
      )

      fireEvent.click(screen.getByRole('button', { name: 'Em aberto' }))
      await waitFor(() =>
        expect(router.state.location.search).toBe('?responsavel=me&vencidos=1&em-aberto=1'),
      )
      expect(router.state.historyAction).toBe('REPLACE')

      // Desligar o "Meus cards" no proprio atalho tira so o responsavel, do filtro e do endereco.
      fireEvent.click(screen.getByRole('button', { name: 'Meus cards' }))
      await waitFor(() => expect(router.state.location.search).toBe('?vencidos=1&em-aberto=1'))
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.assignees).toEqual([]))

      // Limpar tudo volta ao endereco de sempre.
      fireEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }))
      await waitFor(() => expect(router.state.location.search).toBe(''))
    })

    it('o card aberto tem o endereco dele, e fechar volta a lista com os filtros no endereco', async () => {
      dublê.abrir.mockResolvedValue({
        ...relato('r-1', 'o botao some'),
        Closure: null,
        InfoRequest: null,
        CanAskInfo: false,
        Contexts: [],
      })
      const router = montar('p-1', '/p/p-1?vencidos=1')
      fireEvent.click(await listaNaTela())
      await screen.findByRole('dialog')
      expect(router.state.location.pathname).toBe('/p/p-1/r-1')
      expect(router.state.location.search).toBe('')

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
      await waitFor(() => expect(router.state.location.pathname).toBe('/p/p-1'))
      expect(router.state.location.search).toBe('?vencidos=1')
      expect(screen.getByRole('button', { name: 'Vencidos' }).getAttribute('aria-pressed')).toBe(
        'true',
      )
    })

    it('"Salvar vista" guarda os filtros com um nome, a pilula aplica de uma vez e o "×" apaga', async () => {
      montar()
      await listaNaTela()
      // Sem filtro, nao ha o que salvar: a tela de sempre ja e a de sempre.
      expect(screen.queryByRole('button', { name: /Salvar vista/ })).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }))
      fireEvent.click(await screen.findByRole('button', { name: /Salvar vista/ }))
      const nome = screen.getByRole('textbox', { name: 'Nome da vista' })
      await waitFor(() => expect(document.activeElement).toBe(nome))
      fireEvent.change(nome, { target: { value: 'Atrasados' } })
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

      const pilula = await screen.findByRole('button', { name: 'Atrasados' })
      expect(pilula.getAttribute('aria-pressed')).toBe('true')
      // Ja salva, nao pede salvar de novo.
      expect(screen.queryByRole('button', { name: /Salvar vista/ })).toBeNull()
      // Por pessoa e por projeto, neste navegador.
      expect(window.localStorage.getItem('pds.web.trabalho.vistas-salvas.anonimo.p-1')).toContain(
        'Atrasados',
      )

      fireEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }))
      await waitFor(() => expect(pilula.getAttribute('aria-pressed')).toBe('false'))
      fireEvent.click(pilula)
      await waitFor(() => expect(ultimaLista()?.[4]?.filters?.overdue).toBe(true))
      expect(screen.getByRole('button', { name: 'Vencidos' }).getAttribute('aria-pressed')).toBe(
        'true',
      )

      fireEvent.click(screen.getByRole('button', { name: 'Apagar a vista Atrasados' }))
      expect(screen.queryByRole('button', { name: 'Atrasados' })).toBeNull()
      expect(window.localStorage.getItem('pds.web.trabalho.vistas-salvas.anonimo.p-1')).toBeNull()
    })

    it('as abas dizem quantos cards tem, com o que a tela ja leu', async () => {
      dublê.listar.mockResolvedValue({ reports: [relato('r-1', 'o botao some')], total: 42 })
      montar()
      await listaNaTela()
      const lista = screen.getByRole('tab', { name: /^Lista/ })
      await waitFor(() => expect(lista.textContent).toBe('Lista42'))
      expect(lista.querySelector('.tabular-nums')?.textContent).toBe('42')

      // Fora da lista, a soma das colunas: a mesma conta, sem leitura a mais.
      fireEvent.click(screen.getByRole('tab', { name: /^Quadro/ }))
      await waitFor(() => expect(lista.textContent).toBe('Lista3'))
    })

    it('"?" abre os atalhos, e o botao do alto tambem —, com todos eles', async () => {
      montar()
      await listaNaTela()
      fireEvent.keyDown(document.body, { key: '?' })
      const dialogo = await screen.findByRole('dialog', { name: 'Atalhos' })
      for (const tecla of ['/', 'c', 'J', 'K', 'Espaço', 'Shift', 'Esc', '?'])
        expect(within(dialogo).getByText(tecla, { selector: 'kbd' })).toBeTruthy()

      fireEvent.keyDown(dialogo, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

      fireEvent.click(screen.getByRole('button', { name: 'Atalhos do teclado' }))
      expect(await screen.findByRole('dialog', { name: 'Atalhos' })).toBeTruthy()
    })

    it('Esc desmarca o lote; com um dialogo aberto, o Esc e dele, e o lote fica', async () => {
      montar()
      await listaNaTela()
      const caixa = screen.getByRole('checkbox', {
        name: /^Selecionar #\d+: o botao some$/,
      }) as HTMLInputElement
      fireEvent.click(caixa)
      await screen.findByRole('region', { name: 'Ações em lote' })

      // Com os atalhos abertos, o Esc fecha so eles.
      fireEvent.keyDown(document.body, { key: '?' })
      const dialogo = await screen.findByRole('dialog', { name: 'Atalhos' })
      fireEvent.keyDown(dialogo, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(caixa.checked).toBe(true)

      caixa.focus()
      fireEvent.keyDown(caixa, { key: 'Escape' })
      await waitFor(() =>
        expect(screen.queryByRole('region', { name: 'Ações em lote' })).toBeNull(),
      )
      expect(caixa.checked).toBe(false)
    })
  })
})

// A lista em blocos, o padrao: um bloco por coluna, cada um lido com o recorte dele e com
// poucos cards de inicio. A tabela corrida continua em "Sem blocos".
describe('a lista em blocos', () => {
  afterEach(cleanup)

  beforeEach(() => {
    papel.atual = 'Administrator'
    for (const mock of [dublê.listar, dublê.contar, dublê.ciclo, dublê.anexos]) mock.mockReset()
    dublê.ciclo.mockResolvedValue({ LastColumnVisibleDays: 14, DueSoonDays: 2 })
    dublê.anexos.mockResolvedValue([])
    // O padrao de quem nunca escolheu: blocos por coluna.
    window.localStorage.removeItem('pds.web.trabalho.lista-blocos')
    dublê.contar.mockResolvedValue([
      contagem('s-1', 'Análise', 20),
      contagem('s-2', 'Fazendo', 0),
      contagem('s-3', 'Pronto', 1, true, true),
    ])
    dublê.listar.mockImplementation(async (_projeto, pagina, _estado, _arquivados, opcoes) => {
      const coluna = opcoes?.columns?.[0]
      if (coluna === 's-1') {
        // Como a API: a primeira parte com 15, e a segunda com o que sobra.
        return pagina === 1
          ? {
              reports: [
                relato('r-1', 'o botao some'),
                ...Array.from({ length: 14 }, (_, i) => relato(`r-a${i}`, `relato ${i}`)),
              ],
              total: 20,
            }
          : { reports: [relato('r-9', 'o frete some')], total: 20 }
      }
      if (coluna === 's-3') return { reports: [relato('r-3', 'ja resolvido')], total: 1 }
      if (coluna) return { reports: [], total: 0 }
      return { reports: [relato('r-1', 'o botao some')], total: 1 }
    })
  })

  it('um bloco por coluna, com quantos ha; a vazia some, e a que encerra comeca recolhida', async () => {
    montar()

    const analise = await screen.findByRole('button', { name: 'Análise, 20 cards' })
    expect(analise.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('link', { name: entreAspas('o botao some') })).toBeTruthy()
    // A coluna sem card nao ocupa uma linha.
    expect(screen.queryByRole('button', { name: /^Fazendo,/ })).toBeNull()
    // O que terminou fica embaixo, fechado.
    expect(
      screen.getByRole('button', { name: 'Pronto, 1 card' }).getAttribute('aria-expanded'),
    ).toBe('false')
    expect(screen.queryByRole('link', { name: entreAspas('ja resolvido') })).toBeNull()
    // Cada bloco e lido com o recorte dele, e com poucos cards de inicio.
    const opcoes = dublê.listar.mock.calls.map((chamada) => chamada[4])
    expect(opcoes).toContainEqual(expect.objectContaining({ columns: ['s-1'], pageSize: 15 }))
  })

  it('o "Mostrar mais" traz a proxima parte daquele bloco, e so dele', async () => {
    montar()

    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar mais 5' }))

    expect(await screen.findByRole('link', { name: entreAspas('o frete some') })).toBeTruthy()
    expect(dublê.listar).toHaveBeenCalledWith(
      'p-1',
      2,
      null,
      false,
      expect.objectContaining({ columns: ['s-1'], pageSize: 15 }),
    )
  })

  it('recolher e abrir fica lembrado neste navegador', async () => {
    montar()

    fireEvent.click(await screen.findByRole('button', { name: 'Pronto, 1 card' }))

    expect(await screen.findByRole('link', { name: entreAspas('ja resolvido') })).toBeTruthy()
    expect(
      JSON.parse(
        window.localStorage.getItem('pds.web.trabalho.lista-recolhidos.p-1.state') ?? '{}',
      ),
    ).toEqual({ 's-3': false })
  })

  it('"Sem blocos" volta a tabela corrida, e a escolha fica para a pessoa', async () => {
    montar()
    await screen.findByRole('button', { name: 'Análise, 20 cards' })

    // Os blocos moram no menu da ordem: um botao a mais na barra tomava o lugar de filtro.
    const menu = await abrirMenu('Ordem: Mais novos primeiro')
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Por coluna' }).getAttribute('aria-checked'),
    ).toBe('true')
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Sem blocos' }))

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Análise, 20 cards' })).toBeNull(),
    )
    expect(window.localStorage.getItem('pds.web.trabalho.lista-blocos')).toBe('none')
    expect(dublê.listar.mock.calls.at(-1)?.[4]?.columns).toBeUndefined()
  })
})
