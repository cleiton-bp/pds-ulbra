import {
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, Outlet, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import {
  type ProjectViewModel,
  type ReportDetailViewModel,
  type ReportStateCountViewModel,
  type ReportSummaryViewModel,
  type SprintViewModel,
  WITHOUT_STATE_FILTER,
} from '@/contracts'
import {
  describeError,
  projectCycleSettingsService,
  projectPriorityService,
  projectReportService,
  projectReportTypeService,
  projectTeamService,
} from '@/data'
import { useSessionStore } from '@/features/auth/sessionStore'
import { BulkActions, BulkFailures, type Falha, useBulkUndo } from '@/features/reports/BulkActions'
import { boardColumns, type LaneBy } from '@/features/reports/board/boardState'
import { BoardSkeleton, ReportsBoard } from '@/features/reports/board/ReportsBoard'
import { useBoard } from '@/features/reports/board/useBoard'
import { CardTypeIcon, StatusLozenge, statusTone } from '@/features/reports/cardLook'
import {
  describeRemoteChange,
  LiveAnnouncer,
  LiveBadge,
  type RemoteChange,
  useAnnouncer,
} from '@/features/reports/LiveStatus'
import {
  buildListGroups,
  LIST_GROUPING_STORAGE_KEY,
  LIST_GROUPINGS,
  type ListGroupBy,
  type ListGroupDefinition,
} from '@/features/reports/listGroups'
import { NewCardDialog } from '@/features/reports/NewCardDialog'
import {
  type GrupoDaTabela,
  ReportsTable,
  ReportsTableSkeleton,
} from '@/features/reports/ReportsTable'
import { SavedViews } from '@/features/reports/SavedViews'
import { CompletedSprints } from '@/features/reports/sprints/CompletedSprints'
import { SprintBacklog } from '@/features/reports/sprints/SprintBacklog'
import {
  BacklogBar,
  CloseSprintDialog,
  SprintBar,
  SprintDialog,
  SprintsFailed,
  useSprints,
} from '@/features/reports/sprints/sprintLook'
import { useFiltersInAddress } from '@/features/reports/useFiltersInAddress'
import { type ListGroupView, useGroupedReportList } from '@/features/reports/useGroupedReportList'
import { useReportInbox } from '@/features/reports/useReportInbox'
import {
  NO_LIST_FILTERS,
  useArchivedFilters,
  useWorkFilters,
} from '@/features/reports/useWorkFilters'
import { useWorkRealtime } from '@/features/reports/useWorkRealtime'
import { WorkFilterBar } from '@/features/reports/WorkFilterBar'
import { AlturaSuave, useTrocaQuandoChegar } from '@/shared/components/AlturaSuave'
import { Button } from '@/shared/components/Button'
import { PersonAvatar, PriorityIcon } from '@/shared/components/cardFace'
import { Modal } from '@/shared/components/Modal'
import { Select } from '@/shared/components/Select'
import { ShortcutsButton, ShortcutsDialog } from '@/shared/components/ShortcutsDialog'
import { toast } from '@/shared/components/toastStore'
import { useAsyncResource } from '@/shared/hooks/useAsyncResource'
import { useCurrentProject } from '@/shared/hooks/useCurrentProject'
import { useScriptInstalled } from '@/shared/hooks/useScriptInstalled'
import { cn } from '@/shared/lib/cn'
import { canConfigure } from '@/shared/lib/projectAccess'
import { guideTarget, useScreenGuide } from '@/shared/tour/guideStore'

/** As vistas da tela de Trabalho. O backlog e as sprints concluidas so com a sprint ligada. */
type Vista = 'lista' | 'quadro' | 'backlog' | 'concluidas'
const VISTAS: readonly Vista[] = ['lista', 'quadro', 'backlog', 'concluidas']
const NOME_DA_ABA: Record<Vista, string> = {
  lista: 'Lista',
  quadro: 'Quadro',
  backlog: 'Backlog',
  concluidas: 'Sprints concluídas',
}
const AGRUPAMENTOS: readonly LaneBy[] = ['none', 'assignee', 'priority']

/**
 * Faltando ate quantos dias o prazo fica em destaque enquanto a regra do projeto
 * nao chega — o padrao de fabrica do Ciclo.
 */
const DESTAQUE_DE_FABRICA = 2

/**
 * O trabalho do time: o que chegou do site do cliente e os cards que o proprio time
 * criou, juntos. Cada card tem o seu numero (#42); o relato tem tambem o protocolo
 * de quem relatou.
 *
 * **Uma tela, duas vistas, em abas**: a lista, uma tabela do mais recente para o
 * mais antigo (ou na ordem que a pessoa escolheu nos cabecalhos), **em blocos por coluna
 * de inicio**, ou por responsavel, prioridade ou tipo, ou corrida, como a pessoa escolher
 * (ver `listGroups`); e o quadro, uma
 * coluna por estado na ordem que o time arrumou. A ultima escolhida fica guardada
 * neste navegador, por projeto. O card abre no mesmo dialogo nas duas, e so ao
 * clicar — a linha e a frente do quadro sao um resumo.
 *
 * **Abaixo das abas, a barra de filtros**: a busca, os atalhos e os menus, que valem
 * na lista e no quadro; na lista, tambem a coluna, a sprint e a ordem. **Uma faixa so
 * antes do conteudo**: as raias do quadro moram no fim da barra. Os arquivados abrem num
 * modal, pelo botao do alto, ao lado de Atalhos e do Novo card; o como arrastar fica com o
 * guia da tela. Os filtros vao para o endereco, e o link reproduz a vista; ao lado das
 * abas, as vistas salvas de quem olha.
 *
 * **Os atalhos estao a vista**: o "/" dentro da busca, e o "?" abre a lista deles. "/"
 * vai a busca (tambem a do backlog), "c" abre o "Novo card" e Esc desmarca o lote.
 *
 * **A tela usa a largura toda.** A tabela e o quadro sao feitos para comparar card
 * com card, e uma faixa estreita cortaria colunas que cabem.
 *
 * **A contagem vem de uma chamada propria**, e nao de contar as linhas que
 * chegaram: a lista traz uma pagina, e contar o que veio daria um numero errado
 * assim que o projeto passasse de uma pagina. E dela que sai a lista de colunas do
 * quadro — e o numero de cada coluna no filtro da lista.
 *
 * **Coluna vazia continua na tela.** Some so a aposentada que nao segura mais
 * nada — a aposentada com relato antigo fica, senao esses relatos ficariam sem
 * caminho ate eles.
 */
export function ReportsScreen() {
  const project = useCurrentProject()

  /**
   * O modal dos arquivados aberto. **Por cima da tela, e nao no lugar dela**: a lista, o
   * quadro ou o backlog ficam atras como estavam, e fechar volta exatamente para la. Antes
   * a tela inteira trocava de pagina. Lista e filtros proprios (`arquivo`, mais abaixo).
   */
  const [arquivados, setArquivados] = useState(false)
  /** O "Novo card" aberto — com a coluna, quando veio do "Criar" de uma coluna do quadro. */
  const [criando, setCriando] = useState<{ coluna?: string; titulo?: string } | null>(null)
  /** O card que acabou de nascer pelo dialogo, vindo de uma coluna do quadro: o quadro rola ate ele. */
  const [revelarNoQuadro, setRevelarNoQuadro] = useState<string | null>(null)
  const [vista, setVista] = useEscolhaLembrada(
    `pds.web.trabalho.vista.${project.PublicId}`,
    VISTAS,
    'lista',
  )
  // As raias do quadro, lembradas como a vista: preferencia de quem olha.
  const [agrupar, setAgrupar] = useEscolhaLembrada(
    `pds.web.trabalho.raias.${project.PublicId}`,
    AGRUPAMENTOS,
    'none',
  )
  // Os blocos da lista, lembrados para a pessoa neste navegador (ver `listGroups`). Por
  // coluna de inicio: com muitos relatos, a tabela corrida e a primeira a ficar ruim.
  const [blocosDaLista, setBlocosDaLista] = useEscolhaLembrada(
    LIST_GROUPING_STORAGE_KEY,
    LIST_GROUPINGS,
    'state',
  )
  /** A lista dos atalhos, aberta pelo "?". */
  const [vendoAtalhos, setVendoAtalhos] = useState(false)
  // As vistas salvas sao de quem olha: a chave leva a pessoa, e duas no mesmo
  // navegador nao veem as da outra.
  const pessoa = useSessionStore((estado) => estado.user?.PublicId ?? 'anonimo')

  // Trocar de projeto sai dos arquivados. O recorte por coluna mora nos filtros, que
  // sao lidos por projeto (`useWorkFilters`): a coluna de um projeto nunca vai ao outro.
  const [projetoDoFiltro, setProjetoDoFiltro] = useState(project.PublicId)
  if (projetoDoFiltro !== project.PublicId) {
    setProjetoDoFiltro(project.PublicId)
    setArquivados(false)
  }

  // As regras do Ciclo que a tela usa: quando o prazo fica perto, e quantos dias a
  // ultima coluna do quadro mostra. Falhando, o destaque fica no padrao de fabrica e
  // o quadro so nao diz quantos ficaram na lista — a API aplica a regra do mesmo jeito.
  const {
    data: ciclo,
    failed: cicloFalhou,
    revalidate: renovarCiclo,
  } = useAsyncResource(
    useCallback(
      () => projectCycleSettingsService.getCycleSettings(project.PublicId),
      [project.PublicId],
    ),
  )
  const destaque = ciclo?.DueSoonDays ?? DESTAQUE_DE_FABRICA

  // Com a sprint ligada: a aba Backlog existe, e o quadro mostra so a sprint em
  // andamento. A vista lembrada "backlog" de quando estava ligada volta a ser a lista —
  // **so depois de o ciclo dizer que ela esta desligada** (ou de ele falhar): enquanto
  // ele chega, cair na lista e voltar ao backlog lia uma lista que ninguem via.
  const sprintsLigadas = ciclo?.SprintsEnabled === true
  const sprintsDesligadas = ciclo ? !ciclo.SprintsEnabled : cicloFalhou
  const vistaEfetiva: Vista =
    (vista === 'backlog' || vista === 'concluidas') && sprintsDesligadas ? 'lista' : vista
  const sprints = useSprints(project.PublicId, sprintsLigadas)
  const [concluindo, setConcluindo] = useState(false)
  /** A sprint que se inicia daqui — pelo quadro vazio, ou pelo aviso de concluida. */
  const [iniciando, setIniciando] = useState<SprintViewModel | null>(null)
  /**
   * Onde a barra poe o "Limpar filtros" na tela larga: o fim da linha das abas, onde ja ha
   * lugar e nada desce quando um filtro liga.
   */
  const [lugarDoLimpar, setLugarDoLimpar] = useState<HTMLDivElement | null>(null)
  /** Sobe a cada mudanca que o backlog precisa reler: um card, uma sprint. */
  const [versaoDoBacklog, setVersaoDoBacklog] = useState(0)
  const mexeuNoBacklog = useCallback(() => setVersaoDoBacklog((n) => n + 1), [])

  const quadro = vistaEfetiva === 'quadro'
  // A ordem das raias de prioridade e a do projeto: lida so quando elas estao na tela.
  const { data: prioridades } = useAsyncResource(
    useCallback(
      async () =>
        quadro && agrupar === 'priority'
          ? await projectPriorityService.listPriorities(project.PublicId)
          : null,
      [project.PublicId, quadro, agrupar],
    ),
  )
  // As raias por responsavel tem o time inteiro: quem esta sem card tambem ganha a
  // dele. A mesma lista que o card aberto le para escolher o responsavel. Falhando,
  // ficam so as raias de quem tem card.
  const { data: pessoasDasRaias } = useAsyncResource(
    useCallback(
      async () =>
        quadro && agrupar === 'assignee'
          ? await projectTeamService.listMembers(project.PublicId)
          : null,
      [project.PublicId, quadro, agrupar],
    ),
  )
  const backlog = vistaEfetiva === 'backlog'
  // As sprints concluidas: so para ler, sem filtro nem ordem, como o backlog.
  const concluidas = vistaEfetiva === 'concluidas'
  const modoSprint = sprintsLigadas && quadro
  /**
   * **A sprint da Lista e do Quadro**, com as sprints ligadas: a em andamento; sem ela, a
   * proxima planejada (assim que a sprint e criada, os cards dela aparecem); sem nenhuma
   * aberta, o backlog. O Backlog e as concluidas tem as abas delas.
   */
  const sprintAtual: SprintViewModel | null =
    sprintsLigadas && sprints.sprints !== null
      ? (sprints.ativa ?? sprints.sprints.find((sprint) => sprint.State === 'Planned') ?? null)
      : null
  /** O recorte que a leitura leva: a em andamento, a planejada, ou todo card sem sprint. */
  const recorteDaSprint: string | undefined =
    !sprintsLigadas || sprints.sprints === null
      ? undefined
      : sprintAtual === null
        ? 'none'
        : sprintAtual.State === 'Active'
          ? 'active'
          : sprintAtual.PublicId
  /** O card esta na sprint que a Lista e o Quadro mostram? Sem as sprints, todos estao. */
  const naSprintDaTela = (sprint: { PublicId: string; State: string } | null | undefined) =>
    recorteDaSprint === undefined
      ? true
      : recorteDaSprint === 'none'
        ? !sprint
        : recorteDaSprint === 'active'
          ? sprint?.State === 'Active'
          : sprint?.PublicId === recorteDaSprint
  // A lista, o quadro e a contagem esperam saber o que mostrar: o ciclo diz se ha sprint e,
  // com ela, a lista das sprints diz qual. Lidos antes, sairiam sem o recorte e de novo com
  // ele, e a tela piscava com os cards de todas as sprints.
  const contagemSabeASprint =
    (ciclo !== null || cicloFalhou) &&
    (!sprintsLigadas || sprints.sprints !== null || sprints.failed)
  // A lista das sprints nao veio: a tela diz, em vez de carregar para sempre.
  const sprintsFalharam = sprintsLigadas && sprints.failed && !concluidas
  // O quadro sem saber a sprint nao tem o que filtrar nem arrastar: a barra sai.
  const quadroSemSprint = quadro && sprintsFalharam

  // Os filtros da tela — os mesmos na lista, no quadro e na contagem das colunas. O
  // endereco vence o lembrado na aba: o link com os filtros mostra a vista de quem o
  // mandou. Com o card aberto, o endereco e o do card, e nao se escreve nele.
  const location = useLocation()
  const filtros = useWorkFilters(project.PublicId, location.search)
  const cardAberto = useOutlet() !== null
  useFiltersInAddress(filtros.view, filtros.applyView, !cardAberto)
  const comFiltro = filtros.key !== ''
  // O que so a lista recorta, as colunas, lembrado com os filtros. A sprint nao: com as
  // sprints ligadas, a lista e a da sprint da tela.
  const colunasDaLista = filtros.list.columns
  const comFiltroNaLista = comFiltro || colunasDaLista.length > 0
  // A chave do que vale para a lista: os filtros, as colunas, a ordem e a sprint da tela.
  // Vazia quando e a lista de sempre, e so ai o card novo entra no topo sem reler.
  const chaveDaLista =
    comFiltroNaLista || filtros.sort || recorteDaSprint
      ? JSON.stringify([filtros.key, [...colunasDaLista].sort(), recorteDaSprint, filtros.sort])
      : ''
  /** O "Ver na lista" do quadro e o "Ver todos" do vazio: uma coluna so, ou nenhuma. */
  const setFiltro = (chave: string | null) =>
    filtros.setList((atual) => ({ ...atual, columns: chave ? [chave] : [] }))

  // Os marcados para o lote, so na lista dos que estao em trabalho. Trocar o que a
  // lista mostra desmarca tudo: ninguem muda em lote o que nao esta vendo.
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set())
  const recorteDaLista = `${project.PublicId}|${chaveDaLista}|${vistaEfetiva}`
  /** A carga sozinha do fim da lista falhou: so o botao continua, ate o recorte mudar. */
  const [semCargaSozinha, setSemCargaSozinha] = useState(false)
  const [recorteMarcado, setRecorteMarcado] = useState(recorteDaLista)
  if (recorteMarcado !== recorteDaLista) {
    setRecorteMarcado(recorteDaLista)
    setMarcados(new Set())
    setSemCargaSozinha(false)
  }
  /**
   * O que nao mudou no ultimo lote — ou o que nao voltou no "Desfazer" —, mostrado
   * aqui: a barra pode ter saido da tela.
   */
  const [falhasDoLote, setFalhasDoLote] = useState<{
    mudaram: number
    falhas: Falha[]
    desfazendo?: boolean
  } | null>(null)
  const selecao = {
    marcados,
    definir: (ids: string[], marcar: boolean) =>
      setMarcados((atual) => {
        const novo = new Set(atual)
        for (const id of ids) {
          if (marcar) novo.add(id)
          else novo.delete(id)
        }
        return novo
      }),
  }

  // Depois de uma mudanca, a contagem e relida sem sair da tela (`revalidate`): pelo
  // vazio, o quadro saia da tela e voltava lido do zero a cada movimento. Os filtros
  // entram pela referencia, e trocar de filtro tambem rele sem sair da tela.
  const filtrosDaContagem = useRef<{
    aplicados: typeof filtros.applied
    ligado: boolean
    sprint?: string
  }>({
    aplicados: filtros.applied,
    ligado: comFiltro,
  })
  filtrosDaContagem.current = {
    aplicados: filtros.applied,
    ligado: comFiltro,
    sprint: recorteDaSprint,
  }
  const {
    data: contagensLidas,
    failed: contagensFalharam,
    reload: recarregarContagens,
    revalidate: renovarContagemDasColunas,
  } = useAsyncResource(
    useCallback(
      async () =>
        contagemSabeASprint
          ? {
              projeto: project.PublicId,
              linhas:
                filtrosDaContagem.current.ligado || filtrosDaContagem.current.sprint
                  ? await projectReportService.listReportCounts(
                      project.PublicId,
                      filtrosDaContagem.current.ligado
                        ? filtrosDaContagem.current.aplicados
                        : undefined,
                      filtrosDaContagem.current.sprint,
                    )
                  : await projectReportService.listReportCounts(project.PublicId),
            }
          : null,
      [project.PublicId, contagemSabeASprint],
    ),
  )
  // A contagem de outro projeto nao serve: na troca, ela ainda e a do anterior por
  // uma renderizacao, e o quadro pediria as colunas dele ao projeto novo.
  const contagens = contagensLidas?.projeto === project.PublicId ? contagensLidas.linhas : null

  // **A lista em blocos** (ver `useGroupedReportList`): cada bloco e lido com o recorte
  // dele, e a fonte dos blocos (as colunas, o time, as prioridades, os tipos) vem antes.
  // A fonte que falha devolve a tabela corrida, em vez de uma lista que nunca chega.
  const naLista = !quadro && !backlog && !concluidas
  const pessoasDosBlocos = useAsyncResource(
    useCallback(
      async () =>
        fonteDosBlocos(naLista && blocosDaLista === 'assignee', () =>
          projectTeamService.listMembers(project.PublicId),
        ),
      [project.PublicId, naLista, blocosDaLista],
    ),
  )
  const prioridadesDosBlocos = useAsyncResource(
    useCallback(
      async () =>
        fonteDosBlocos(naLista && blocosDaLista === 'priority', () =>
          projectPriorityService.listPriorities(project.PublicId),
        ),
      [project.PublicId, naLista, blocosDaLista],
    ),
  )
  const tiposDosBlocos = useAsyncResource(
    useCallback(
      async () =>
        fonteDosBlocos(naLista && blocosDaLista === 'type', () =>
          projectReportTypeService.listReportTypes(project.PublicId),
        ),
      [project.PublicId, naLista, blocosDaLista],
    ),
  )
  const fonteFalhou =
    (blocosDaLista === 'state' && contagens === null && contagensFalharam) ||
    (blocosDaLista === 'assignee' && pessoasDosBlocos.failed) ||
    (blocosDaLista === 'priority' && prioridadesDosBlocos.failed) ||
    (blocosDaLista === 'type' && tiposDosBlocos.failed)
  const emBlocos = naLista && blocosDaLista !== 'none' && !fonteFalhou
  // Enquanto o ciclo nao diz se ha sprint, os blocos esperam: sem isso, o projeto em Scrum
  // lia os blocos por coluna e logo trocava para os por sprint.
  const cicloSabido = ciclo !== null || cicloFalhou
  const definicoesDosBlocos = useMemo(
    () =>
      emBlocos && cicloSabido
        ? buildListGroups(
            blocosDaLista,
            {
              colunas: contagens,
              pessoas: pessoasDosBlocos.data ?? null,
              prioridades: prioridadesDosBlocos.data ?? null,
              tipos: tiposDosBlocos.data ?? null,
            },
            {
              columns: colunasDaLista,
              assignees: filtros.applied.assignees,
              priorities: filtros.applied.priorities,
              types: filtros.applied.types,
            },
          )
        : null,
    [
      emBlocos,
      cicloSabido,
      blocosDaLista,
      contagens,
      pessoasDosBlocos.data,
      prioridadesDosBlocos.data,
      tiposDosBlocos.data,
      colunasDaLista,
      filtros.applied,
    ],
  )

  // O quadro tem as proprias leituras: a lista so e lida na vista dela, e de novo a
  // cada volta — o que o quadro mudou nao passa por ela.
  const listaCorrida = useReportInbox(
    project.PublicId,
    null,
    false,
    naLista && !emBlocos && contagemSabeASprint,
    filtros.applied,
    chaveDaLista,
    {
      columns: colunasDaLista,
      sprint: recorteDaSprint,
      sort: filtros.sort ?? undefined,
    },
  )
  const listaEmBlocos = useGroupedReportList({
    publicId: project.PublicId,
    enabled: emBlocos && contagemSabeASprint,
    by: blocosDaLista,
    definitions: definicoesDosBlocos,
    filters: filtros.applied,
    filtersKey: filtros.key,
    sort: filtros.sort ?? null,
    sprint: recorteDaSprint ?? null,
  })
  const {
    reports,
    total,
    loading,
    failed,
    loadingMore,
    refreshing: relendoALista,
    hasMore,
    reload,
    refresh: releituraDaLista,
    loadMore,
    loadAll,
    apply,
    prepend,
  } = emBlocos ? listaEmBlocos : listaCorrida
  // Os blocos como a tabela os desenha. **Bloco vazio some**: com a busca, ficam so os que
  // acharam algo, e sem ela a coluna sem card nao ocupa uma linha a toa.
  const gruposDaTabela: GrupoDaTabela[] | null =
    emBlocos && listaEmBlocos.groups
      ? listaEmBlocos.groups
          .filter((grupo) => grupo.total > 0 || grupo.failed)
          .map((grupo) => paraATabela(grupo, contagens, listaEmBlocos))
      : null
  const linhasDosBlocos = gruposDaTabela
    ? gruposDaTabela.filter((grupo) => !grupo.recolhido).flatMap((grupo) => grupo.linhas)
    : []
  // A lista relendo com outro filtro, ou a busca esperando a pessoa parar de digitar:
  // a tabela esmaece, o campo diz "Buscando…" e o lote espera.
  const buscando = naLista && (relendoALista || filtros.typing)

  // Os arquivados, no modal: lista e filtros so deles, lidos so com ele aberto. A lista de
  // tras e os filtros da tela nao mudam com o que se procura la.
  const filtrosDoArquivo = useArchivedFilters()
  const arquivo = useReportInbox(
    project.PublicId,
    null,
    true,
    arquivados,
    filtrosDoArquivo.applied,
    filtrosDoArquivo.key,
    { sort: filtrosDoArquivo.sort ?? undefined },
  )

  // O recorte da lista (filtro, ordem, coluna, sprint). **So vale na tela quando
  // a lista dele chega**: ate la a antiga fica parada, esmaecida se demorar, e nao renasce
  // com os dados de antes. Ao chegar, as linhas entram juntas e a area muda de altura com
  // transicao (ver `AlturaSuave`), em vez de saltar.
  const trocaNaTela = useTrocaQuandoChegar(
    JSON.stringify([filtros.applied, filtros.sort, colunasDaLista, recorteDaSprint]),
    reports,
    buscando,
  )

  // O "Desfazer" do lote: roda daqui, e nao da barra, que pode ter saido da tela.
  const desfazerLote = useBulkUndo(
    () => {
      void releituraDaLista()
      renovarContagens()
      if (sprintsLigadas) {
        sprints.revalidate()
        mexeuNoBacklog()
      }
    },
    (resultado) => setFalhasDoLote({ ...resultado, desfazendo: true }),
  )

  const colunasDoQuadro = useMemo(() => (contagens ? boardColumns(contagens) : null), [contagens])
  // Com filtro, o quadro diz "2 de 10": a contagem sem os filtros (com o recorte da
  // sprint), relida junto da dos filtros a cada mudanca — e nao quando so o filtro
  // muda, que nao mexe nela.
  const comFiltroNoQuadro = quadro && comFiltro
  const { data: semFiltroLidas, revalidate: renovarSemFiltro } = useAsyncResource(
    useCallback(
      async () =>
        comFiltroNoQuadro && contagemSabeASprint
          ? {
              projeto: project.PublicId,
              linhas: await projectReportService.listReportCounts(
                project.PublicId,
                undefined,
                recorteDaSprint,
              ),
            }
          : null,
      [project.PublicId, comFiltroNoQuadro, recorteDaSprint, contagemSabeASprint],
    ),
  )
  /**
   * Depois de uma mudanca — um card movido, o aviso de outra pessoa —: a contagem das
   * colunas relida sem sair da tela e, com filtro no quadro, a sem filtro junto.
   */
  const renovarContagens = useCallback(() => {
    renovarContagemDasColunas()
    if (comFiltroNoQuadro) renovarSemFiltro()
  }, [renovarContagemDasColunas, renovarSemFiltro, comFiltroNoQuadro])
  const semFiltroDoQuadro = useMemo(
    () =>
      semFiltroLidas?.projeto === project.PublicId
        ? Object.fromEntries(
            semFiltroLidas.linhas.map((linha) => [
              linha.StatePublicId ?? WITHOUT_STATE_FILTER,
              linha.Total,
            ]),
          )
        : null,
    [semFiltroLidas, project.PublicId],
  )
  // O card que outra pessoa mudou acende — e e anunciado — quando a releitura chega, e
  // nao quando o aviso chega: no quadro, ela pode esperar o arraste terminar.
  const [destacados, destacar] = useDestaques()
  const [anuncio, anunciar] = useAnnouncer()
  /** Quando a ultima mudanca de outra pessoa entrou na tela — ver `guardaDoClique`. */
  const mudouAgora = useRef(Number.NEGATIVE_INFINITY)
  const acender = useCallback(
    (mudados: ({ id: string } & RemoteChange)[]) => {
      mudouAgora.current = performance.now()
      for (const { id } of mudados) destacar(id)
      // No quadro, cada um vem com o que aconteceu e onde ("chegou em A fazer").
      anunciar(describeRemoteChange(mudados))
    },
    [destacar, anunciar],
  )
  // A sprint da tela entra na chave: ligar, desligar, iniciar ou concluir rele as colunas.
  const chaveDoQuadro = `${comFiltro ? filtros.key : ''}${recorteDaSprint ? `|${recorteDaSprint}` : ''}`
  const board = useBoard(
    project.PublicId,
    colunasDoQuadro,
    quadro && contagemSabeASprint && !sprintsFalharam,
    acender,
    filtros.applied,
    chaveDoQuadro,
    recorteDaSprint,
  )

  // O filtro mudou: a contagem das colunas e relida, sem tirar o quadro da tela. Antes
  // de a contagem sair (o quadro esperando o ciclo), nao ha o que reler: a primeira
  // leitura ja vai com a chave de agora.
  const chaveDaContagem = chaveDoQuadro
  const contagemLida = useRef<string | null>(null)
  useEffect(() => {
    if (!contagemSabeASprint) {
      contagemLida.current = null
      return
    }
    if (contagemLida.current === null) {
      contagemLida.current = chaveDaContagem
      return
    }
    if (contagemLida.current === chaveDaContagem) return
    contagemLida.current = chaveDaContagem
    renovarContagemDasColunas()
  }, [chaveDaContagem, contagemSabeASprint, renovarContagemDasColunas])

  // ─── O tempo real ──────────────────────────────────────────────────────────
  // O que outra pessoa muda chega como aviso, so com os identificadores, e cada parte
  // da tela rele o que e dela: o quadro, as colunas que o card tocou; a lista, as
  // paginas que estao na tela; a contagem, sem sair da tela. Avisos proximos viram uma
  // releitura so.
  const navigate = useNavigate()
  const juntarContagens = useJuntar(renovarContagens)
  // As sprints tambem: fechar uma sprint manda um aviso por card, e cada um relia a
  // lista de sprints — mil avisos eram mil pedidos.
  const juntarSprints = useJuntar(() => {
    sprints.revalidate()
    mexeuNoBacklog()
  })
  /** Os cards dos avisos que a lista ainda vai reler, para acender quando ela chegar. */
  const acenderNaLista = useRef(new Set<string>())
  const juntarLista = useJuntar(() => {
    if (quadro) return
    const ids = [...acenderNaLista.current]
    acenderNaLista.current.clear()
    void releituraDaLista().then((lista) => {
      if (lista === null || ids.length === 0) return
      acender(ids.map((id) => ({ id, numero: lista.find((card) => card.PublicId === id)?.Number })))
    })
  })

  // Com o modal aberto, os arquivados tambem: o card que outra pessoa arquivou aparece la,
  // e o desarquivado sai.
  const juntarArquivo = useJuntar(() => {
    void arquivo.refresh()
  })

  const aoVivo = useWorkRealtime(project.PublicId, (evento) => {
    switch (evento.kind) {
      case 'card': {
        const { ReportPublicId, StatePublicId, Archived, ParentPublicId } = evento.notice
        // A subtarefa mora dentro do pai, e nao no quadro nem na lista: o pai tem aviso
        // proprio, e e ele que se rele. O card aberto continua ouvindo a subtarefa.
        if (ParentPublicId) break
        board.remoteChange(
          ReportPublicId,
          Archived ? null : (StatePublicId ?? WITHOUT_STATE_FILTER),
        )
        if (!quadro) acenderNaLista.current.add(ReportPublicId)
        juntarLista()
        if (arquivados) juntarArquivo()
        juntarContagens()
        if (sprintsLigadas) juntarSprints()
        break
      }
      case 'project':
      case 'resync':
        // A configuracao mudou, ou a conexao voltou e pode ter perdido avisos: tudo.
        renovarContagens()
        renovarCiclo()
        sprints.revalidate()
        mexeuNoBacklog()
        board.reloadAll()
        juntarLista()
        if (arquivados) juntarArquivo()
        anunciar(
          evento.kind === 'project'
            ? 'A configuração do projeto mudou, e a tela foi relida.'
            : 'A atualização ao vivo voltou, e a tela foi relida.',
        )
        break
      case 'access-lost':
        // O aviso fica no hub, e nao num toast que some: quem estava no meio de um
        // comentario precisa saber por que a tela fechou.
        navigate('/projects', { replace: true, state: { leftProject: project.Name } })
        break
    }
  })

  /**
   * O card que mudou no dialogo, nas duas vistas: a lista troca a linha, e o quadro
   * troca os dados — e muda o card de coluna, quando foi o caso.
   */
  const aoMudar = (
    mudou: ReportSummaryViewModel | ReportDetailViewModel,
    origem?: { subtarefa: boolean },
  ) => {
    // Com filtro de responsavel ou busca, o pai entra no recorte tambem pelas
    // subtarefas — e so a API sabe se ele continua nele depois de uma subtarefa mudar
    // de responsavel ou de titulo. Ai a lista e o quadro sao relidos, e nao so trocados.
    const recortePorSubtarefa =
      filtros.applied.assignees.length > 0 || filtros.applied.search.trim() !== ''
    const reler = () => {
      juntarLista()
      board.reloadAll()
      renovarContagens()
    }

    // A subtarefa aberta mudou: ela nao esta na lista nem no quadro — quem muda e a
    // frente do pai (o progresso), relido sem gravar leitura.
    if (mudou.Parent) {
      // O progresso da subtarefa conta no backlog do pai ("0/1").
      if (sprintsLigadas) mexeuNoBacklog()
      if (recortePorSubtarefa) {
        reler()
        return
      }
      projectReportService
        .refreshReport(project.PublicId, mudou.Parent.PublicId)
        .then((pai) => {
          // So o pai que esta na lista: o de fora do recorte nao tem linha a trocar.
          if (reports?.some((item) => item.PublicId === pai.PublicId)) apply(pai)
          board.apply(pai)
        })
        .catch(() => {})
      return
    }
    if (origem?.subtarefa && recortePorSubtarefa) {
      reler()
      if (sprintsLigadas) mexeuNoBacklog()
      return
    }
    apply(mudou)
    board.apply(mudou)
    // Com a sprint ligada, o card que saiu da sprint da tela sai do quadro (a coluna dele e
    // relida com o recorte) e da lista.
    if (!naSprintDaTela(mudou.Sprint)) {
      if (quadro) board.remoteChange(mudou.PublicId, null)
      else juntarLista()
    }
    if (sprintsLigadas) {
      sprints.revalidate()
      mexeuNoBacklog()
    }
    // A contagem muda em duas colunas de uma vez — ou numa so, quando o card vai
    // para o arquivo —, e ela nao se recalcula sozinha. Sem isto, as contagens do
    // filtro de coluna e do quadro passariam a discordar da lista na frente de quem
    // esta olhando.
    renovarContagens()
  }

  /**
   * O card aberto pelos arquivados mudou: a lista deles troca a linha, ou tira o
   * desarquivado. O que volta para o Trabalho entra na lista, no quadro e nas contagens
   * de tras. A subtarefa nao tem linha la: a lista e relida.
   */
  const aoMudarNoArquivo = (mudou: ReportSummaryViewModel | ReportDetailViewModel) => {
    if (mudou.Parent) {
      void arquivo.refresh()
      return
    }
    if (arquivo.reports?.some((item) => item.PublicId === mudou.PublicId)) arquivo.apply(mudou)
    if (mudou.ArchivedAt !== null) return
    juntarLista()
    board.reloadAll()
    renovarContagens()
    if (sprintsLigadas) {
      sprints.revalidate()
      mexeuNoBacklog()
    }
  }

  /**
   * O card que acabou de nascer, na lista. **Na lista de sempre, vai para o topo** sem
   * reler — e o mais novo. Com filtro, coluna, sprint ou outra ordem, a lista e relida:
   * so a API sabe se ele passa nos filtros e onde ele cai na ordem — e por la ele nao
   * entra numa lista em que nao cabe ("Vencidos" com um card sem prazo). Devolve se ele
   * esta na lista, ou nulo quando nao da para saber (outra vista, a leitura falhou).
   */
  const entrarNaLista = async (card: ReportSummaryViewModel): Promise<boolean | null> => {
    if (!naLista) return null
    if (chaveDaLista === '' && !emBlocos) {
      prepend(card)
      return true
    }
    const lista = await releituraDaLista()
    return lista === null ? null : lista.some((item) => item.PublicId === card.PublicId)
  }

  /**
   * O aviso do card criado diz **onde ele foi parar** quando ele nao vai ficar a vista,
   * e da a acao: abrir, ou leva-lo para a sprint do quadro. Sem isso, o card criado no
   * quadro ia para o backlog e sumia — e quem nao o via criava outro.
   */
  const avisarCriado = (
    card: ReportDetailViewModel,
    naLista: boolean | null,
    noQuadro: boolean,
  ) => {
    const abrir = { label: 'Abrir', run: () => navigate(card.PublicId) }
    const onde = sprintsLigadas ? (card.Sprint ? ` na ${card.Sprint.Name}` : ' no backlog') : ''
    const atual = sprintAtual
    // Fora da sprint da tela: nem a lista nem o quadro o mostram, e o aviso leva para ela.
    if ((quadro && !noQuadro) || (!quadro && !naSprintDaTela(card.Sprint))) {
      toast.done(
        `#${card.Number} criado${onde}, e não aparece ${quadro ? 'no quadro' : 'na lista'} da sprint.`,
        atual
          ? { action: { label: `Levar para a ${atual.Name}`, run: () => levarParaASprint(card) } }
          : { action: abrir },
      )
      return
    }
    // So com filtro: com so outra ordem, o card esta na lista, so mais abaixo — e culpar
    // um filtro que nao ha mandava a pessoa procurar o que desligar.
    if (naLista === false && comFiltroNaLista) {
      toast.done(
        `#${card.Number} criado${onde}. Ele não aparece aqui porque os filtros estão ligados.`,
        { action: abrir },
      )
      return
    }
    toast.done(`#${card.Number} criado${onde}.`, { action: abrir })
  }

  /** O "Levar para a Sprint 2" do aviso: o card vai para a sprint da tela, no fim dela. */
  const levarParaASprint = (card: ReportDetailViewModel) => {
    const ativa = sprintAtual
    if (!ativa) return
    projectReportService
      .setSprint(project.PublicId, card.PublicId, { SprintPublicId: ativa.PublicId })
      .then((movido) => {
        if (quadro) board.insert(movido)
        else juntarLista()
        sprints.revalidate()
        mexeuNoBacklog()
        renovarContagens()
        toast.done(`#${card.Number} foi para a ${ativa.Name}.`)
      })
      .catch((falha) => toast.error(describeError(falha)))
  }

  const painel = useId()

  // ─── A contagem nas abas ──────────────────────────────────────────────────
  // So com o que a tela ja leu: nenhuma leitura a mais para um numero na aba. A lista
  // diz o total dela quando esta na tela; fora dela, a soma das colunas — que e a mesma
  // conta, com os mesmos filtros —, enquanto a lista nao recorta coluna nem sprint e a
  // contagem nao e a da sprint do quadro. O backlog diz o que a ultima leitura dele
  // trouxe, sem a busca dele.
  const [contagemDoBacklog, setContagemDoBacklog] = useState<{
    projeto: string
    total: number
  } | null>(null)
  const somaDasColunas = contagens ? contagens.reduce((soma, linha) => soma + linha.Total, 0) : null
  const contagemDaLista = naLista
    ? reports
      ? total
      : null
    : colunasDaLista.length === 0
      ? somaDasColunas
      : null
  const contagemNasAbas: Partial<Record<Vista, number | null>> = {
    lista: contagemDaLista,
    backlog: contagemDoBacklog?.projeto === project.PublicId ? contagemDoBacklog.total : null,
  }

  // Os atalhos da tela: "/" vai a busca — a da barra, ou a do backlog, que tem o mesmo
  // id —, "c" abre o "Novo card", "?" mostra os atalhos e Esc desmarca o lote. Nao valem
  // com o foco num campo de texto ou numa caixa de escolha (a letra escolhe a opcao), com
  // um dialogo, menu ou lista de opcoes aberta, nem com Ctrl, ⌘ ou Alt — a tecla e de
  // quem esta escrevendo, ou de outro atalho. A caixa de marcar da tabela nao e campo de
  // texto: quem marca cards pelo teclado usa os atalhos dali.
  const atalhos = useRef({ arquivados, marcados: marcados.size })
  atalhos.current = { arquivados, marcados: marcados.size }
  useEffect(() => {
    const aoTeclar = (evento: globalThis.KeyboardEvent) => {
      if (evento.defaultPrevented || evento.ctrlKey || evento.metaKey || evento.altKey) return
      const alvo = evento.target as HTMLElement | null
      if (
        alvo?.closest(
          'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"], [role="menu"], [role="combobox"]',
        )
      )
        return
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      )
        return
      if (evento.key === '/') {
        // Sem a busca na tela (o quadro sem sprint), a tecla nao e de ninguem.
        const busca = document.getElementById(`${painel}-busca`)
        if (!busca) return
        evento.preventDefault()
        busca.focus()
      } else if ((evento.key === 'c' || evento.key === 'C') && !atalhos.current.arquivados) {
        evento.preventDefault()
        setCriando({})
      } else if (evento.key === '?') {
        evento.preventDefault()
        setVendoAtalhos(true)
      } else if (evento.key === 'Escape' && atalhos.current.marcados > 0) {
        // O lote marcado sai pelo Esc, como a selecao de qualquer lista; com um dialogo
        // ou menu aberto (conferido acima), o Esc e dele.
        evento.preventDefault()
        setMarcados(new Set())
      }
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [painel])

  // O clique num card logo depois de a mudanca de outra pessoa entrar na tela nao abre
  // nada: o card novo no topo empurra os de baixo, e o clique mirado num cairia no
  // vizinho — e abrir grava leitura. O clique seguinte vale.
  const guardaDoClique = (evento: ReactMouseEvent) => {
    if (performance.now() - mudouAgora.current > CLIQUE_DEPOIS_DA_MUDANCA_MS) return
    if (!(evento.target as Element).closest('a[href*="/reports/"], tbody tr')) return
    evento.preventDefault()
    evento.stopPropagation()
  }

  /**
   * A linha da sprint da tela, em cima da lista e do quadro: a em andamento (com o
   * "Concluir"), a planejada (com o "Iniciar") ou, sem sprint aberta, o aviso do backlog.
   */
  const barraDaSprint = sprintAtual ? (
    <SprintBar
      sprint={sprintAtual}
      aoConcluir={() => setConcluindo(true)}
      aoIniciar={setIniciando}
      aoIrAoBacklog={() => setVista('backlog')}
    />
  ) : sprintsLigadas && sprints.sprints !== null ? (
    <BacklogBar aoIrAoBacklog={() => setVista('backlog')} />
  ) : null

  const conteudo = (
    <>
      {failed && !quadro && (
        <div className="max-w-170 rounded-xl border border-border bg-surface-raised p-5">
          <p className="mb-3.5 text-fg-muted text-body leading-relaxed">
            Não deu para carregar os cards agora. Nada se perdeu: a falha foi ao consultar, e o que
            chegou continua guardado.
          </p>
          <Button
            onClick={() => {
              reload()
              recarregarContagens()
            }}
          >
            Tentar de novo
          </Button>
        </div>
      )}

      {concluidas ? (
        <CompletedSprints
          projectPublicId={project.PublicId}
          colunas={contagens}
          soonDays={destaque}
          versao={versaoDoBacklog}
        />
      ) : sprintsFalharam ? (
        <SprintsFailed aoTentar={sprints.reload} />
      ) : backlog ? (
        <SprintBacklog
          projectPublicId={project.PublicId}
          sprints={sprints.sprints}
          colunas={contagens}
          versao={versaoDoBacklog}
          aoMudou={() => {
            sprints.revalidate()
            mexeuNoBacklog()
            renovarContagens()
          }}
          soonDays={destaque}
          sprintWeeks={ciclo?.SprintLengthWeeks}
          searchInputId={`${painel}-busca`}
          aoContarBacklog={(total) => setContagemDoBacklog({ projeto: project.PublicId, total })}
        />
      ) : quadro ? (
        colunasDoQuadro === null ? (
          contagensFalharam ? (
            <div className="max-w-170 rounded-xl border border-border bg-surface-raised p-5">
              <p className="mb-3.5 text-fg-muted text-body leading-relaxed">
                Não deu para carregar o quadro agora. Nada se perdeu: a falha foi ao consultar.
              </p>
              <Button onClick={recarregarContagens}>Tentar de novo</Button>
            </div>
          ) : (
            <BoardSkeleton />
          )
        ) : (
          <>
            {modoSprint && barraDaSprint}
            <ReportsBoard
              projectPublicId={project.PublicId}
              board={board}
              columns={colunasDoQuadro}
              soonDays={destaque}
              lastColumnDays={ciclo?.LastColumnVisibleDays ?? 0}
              aoMudarColunas={renovarContagens}
              aoVerNaLista={(chave) => {
                setFiltro(chave)
                setVista('lista')
                // O botao que levou ate la some com o quadro: o foco vai para a aba da
                // lista, e nao para o comeco da pagina.
                document.getElementById(`${painel}-lista`)?.focus()
              }}
              aoCriar={(chave, titulo) => setCriando({ coluna: chave, titulo })}
              // O campo do alto da coluna: o card ja nasceu na coluna (e, com a sprint
              // ligada, na sprint em andamento). Acende, e o leitor de tela ouve onde.
              aoCriadoNaColuna={(card, coluna) => {
                if (naSprintDaTela(card.Sprint)) board.insert(card)
                destacar(card.PublicId)
                anunciar(`#${card.Number} criado em ${coluna}.`)
                if (sprintsLigadas) {
                  sprints.revalidate()
                  mexeuNoBacklog()
                }
                renovarContagens()
              }}
              sprintPublicId={modoSprint ? sprintAtual?.PublicId : undefined}
              destacados={destacados}
              agrupar={agrupar}
              prioridades={prioridades}
              pessoas={pessoasDasRaias}
              filtro={comFiltro ? { semFiltro: semFiltroDoQuadro } : null}
              revelar={revelarNoQuadro}
            />
          </>
        )
      ) : (
        <AlturaSuave chave={trocaNaTela}>
          {/* A sprint da lista, como no quadro: sem a linha, 1 card de um projeto com 24
              parecia que o resto tinha sumido. */}
          {barraDaSprint}
          {loading && <ReportsTableSkeleton />}

          {reports?.length === 0 && (
            <div className="max-w-170">
              {/* So uma coluna escolhida, e nada mais: o vazio e o daquela coluna. */}
              {!comFiltro && colunasDaLista.length === 1 ? (
                <ColunaVazia
                  nome={nomeDaColuna(contagens, colunasDaLista[0] ?? '')}
                  aoVerTodos={() => setFiltro(null)}
                />
              ) : comFiltroNaLista ? (
                <SemCardNoFiltro
                  arquivados={false}
                  busca={filtros.applied.search.trim()}
                  outros={
                    filtros.activeShared -
                    (filtros.applied.search.trim() ? 1 : 0) +
                    (colunasDaLista.length > 0 ? 1 : 0)
                  }
                  aoLimpar={filtros.clear}
                />
              ) : sprintAtual ? (
                // A Lista segue a sprint da vez: vazia, e a sprint que nao tem card, e nao o
                // projeto. O convite para instalar falaria de outra coisa.
                <SprintVazia nome={sprintAtual.Name} aoIrAoBacklog={() => setVista('backlog')} />
              ) : (
                <EmptyState installs={canConfigure(project)} aoCriar={() => setCriando({})} />
              )}
            </div>
          )}

          {reports && reports.length > 0 && (
            <>
              <ReportsTable
                reports={gruposDaTabela ? linhasDosBlocos : reports}
                grupos={gruposDaTabela ?? undefined}
                colunas={contagens}
                soonDays={destaque}
                destacados={destacados}
                selecao={selecao}
                ordem={filtros.sort}
                aoOrdenar={filtros.sortBy}
                comSprint={sprintsLigadas}
                buscando={buscando}
                // Muda quando a lista de outro recorte chega, e nao quando chega mais uma
                // pagina: so a troca de recorte faz as linhas entrarem de novo.
                troca={trocaNaTela}
              />

              {/* Quem saiu do time continua nos cards dele, e nenhum bloco do time de agora
                  os pega: a tela diz quantos sao, em vez de deixa-los sumir calados. */}
              {emBlocos && listaEmBlocos.outside > 0 && (
                <p className="mt-2 text-caption text-fg-muted leading-relaxed">
                  {listaEmBlocos.outside === 1
                    ? 'Há 1 card com uma pessoa que saiu do time, e ele aparece na lista sem blocos.'
                    : `Há ${listaEmBlocos.outside} cards com pessoas que saíram do time, e eles aparecem na lista sem blocos.`}
                </p>
              )}

              {/* Depois da tabela, presa embaixo da tela: marcar nao empurra as linhas. */}
              {reports.some((report) => marcados.has(report.PublicId)) && (
                <BulkActions
                  projectPublicId={project.PublicId}
                  cards={reports.filter((report) => marcados.has(report.PublicId))}
                  colunas={contagens}
                  colunasFalharam={contagensFalharam}
                  aoRecarregarColunas={recarregarContagens}
                  sprints={sprintsLigadas ? (sprints.sprints ?? []) : null}
                  carregados={reports.length}
                  total={total}
                  comFiltro={comFiltroNaLista}
                  aoSelecionarTodos={async () => {
                    const todos = await loadAll()
                    if (todos)
                      selecao.definir(
                        todos.map((report) => report.PublicId),
                        true,
                      )
                  }}
                  bloqueado={buscando}
                  podeAdministrar={canConfigure(project)}
                  aoTerminar={(resultado) => {
                    // A selecao fica: da para fazer outra mudanca nos mesmos cards.
                    if (resultado.falhas.length > 0) setFalhasDoLote(resultado)
                    void releituraDaLista()
                    renovarContagens()
                    if (sprintsLigadas) {
                      sprints.revalidate()
                      mexeuNoBacklog()
                    }
                  }}
                  aoDesfazer={(lote) => void desfazerLote.desfazer(lote)}
                  aoLimpar={() => setMarcados(new Set())}
                />
              )}

              <footer className="mt-3 flex flex-wrap items-center gap-3">
                {hasMore && (
                  <Button
                    disabled={loadingMore}
                    onClick={() => {
                      loadMore().catch((error) => toast.error(describeError(error)))
                    }}
                  >
                    {loadingMore ? 'Carregando…' : 'Carregar mais'}
                  </Button>
                )}

                <span className="text-detail text-fg-muted tabular-nums">
                  {reports.length} de {total} {total === 1 ? 'card' : 'cards'}
                </span>

                {/* O "Desfazer" do lote anda aqui: a barra pode ter saido da tela. */}
                <span role="status" className="text-detail text-fg-muted tabular-nums">
                  {desfazerLote.desfazendo
                    ? `Desfazendo ${desfazerLote.desfazendo.feitos} de ${desfazerLote.desfazendo.total}…`
                    : ''}
                </span>
              </footer>

              {/* Perto do fim da lista, a proxima pagina vem sozinha; o botao continua
                  para o teclado e para quando a leitura falha. */}
              {hasMore && !loadingMore && !semCargaSozinha && (
                <CarregarSozinho
                  aoChegar={() => {
                    loadMore().catch(() => {
                      // A falha para a carga sozinha — senao ela tentaria sem parar — e
                      // fica com o botao: quem clicar ve a mensagem.
                      setSemCargaSozinha(true)
                    })
                  }}
                />
              )}
            </>
          )}
        </AlturaSuave>
      )}
    </>
  )

  // O guia desta tela: so o que a vista da vez mostra. O backlog nao tem a barra de
  // filtros nem as vistas salvas; o quadro sem sprint em andamento, nem a barra.
  useScreenGuide(
    'trabalho',
    arquivados
      ? null
      : [
          {
            alvo: 'vistas',
            titulo: 'Jeitos de ver',
            texto: sprintsLigadas
              ? 'Veja os cards em lista ou no quadro, e organize o backlog das sprints.'
              : 'Veja os mesmos cards em lista ou no quadro, como preferir.',
          },
          ...(!backlog && !concluidas
            ? [
                {
                  alvo: 'vistas-salvas',
                  titulo: 'Vistas salvas',
                  texto: 'Guarde um recorte de filtros com nome, para voltar a ele num clique.',
                },
              ]
            : []),
          ...(!backlog && !concluidas && !quadroSemSprint
            ? [
                {
                  alvo: 'filtros',
                  titulo: 'Achar cards',
                  texto: 'Busque por texto ou número e combine filtros, que ficam no endereço.',
                },
              ]
            : []),
          {
            alvo: 'cards',
            titulo: backlog
              ? 'O backlog'
              : concluidas
                ? 'As sprints concluídas'
                : quadro
                  ? 'O quadro'
                  : 'Os cards',
            texto: backlog
              ? 'Arraste para dar a ordem do time e leve os cards para a sprint.'
              : concluidas
                ? 'O que cada sprint entregou, e os cards dela, só para consultar.'
                : quadro
                  ? 'Arraste um card entre as colunas, e quem relatou vê o andamento mudar.'
                  : 'Cada relato e cada tarefa do time, e um clique abre o card.',
          },
          {
            alvo: 'arquivados',
            titulo: 'Os arquivados',
            texto: 'Os cards que saíram do Trabalho ficam aqui, e podem voltar quando quiser.',
          },
          {
            alvo: 'atalhos',
            titulo: 'Atalhos',
            texto: 'Teclas que poupam cliques, como c para um card novo e / para buscar.',
          },
          {
            alvo: 'novo-card',
            titulo: 'Novo card',
            texto: 'Crie uma tarefa do time sem esperar um relato chegar.',
          },
          {
            alvo: 'guia',
            titulo: 'Guia por tela',
            texto: 'Cada tela tem o seu guia, sempre neste botão, com o nome dela.',
          },
        ],
  )

  return (
    // O quadro ocupa a altura que sobra da janela: as colunas rolam por dentro, e a
    // barra de rolar para os lados fica no pe da tela (ver `ReportsBoard`).
    // Na lista, a folga do pe fica aqui: a casca da altura fixa ao Trabalho por causa do
    // quadro, e a lista longa passaria por cima do espaco de baixo dela.
    <div className={cn(quadro ? 'flex h-full flex-col' : 'pb-24 lg:pb-28')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 id={`${painel}-titulo`} className="font-semibold text-screen tracking-tight">
          Trabalho
        </h1>
        <div className="flex items-center gap-2">
          {/* Os arquivados no alto, com Atalhos e o Novo card: na barra de filtros eles
              dividiam a linha com a busca, e trocavam a pagina inteira. */}
          <BotaoArquivados aoAbrir={() => setArquivados(true)} />
          {/* Os atalhos a vista: quem nao sabe que existem nao aperta o "?". */}
          <span className="flex" {...guideTarget('atalhos')}>
            <ShortcutsButton onClick={() => setVendoAtalhos(true)} />
          </span>
          {/* A letra e o respiro dos vizinhos (Arquivados e Atalhos): com os do tamanho
              padrao, o fundo cheio o fazia parecer bem maior que os botoes ao lado. */}
          <Button
            variant="primary"
            className="px-3 text-detail"
            onClick={() => setCriando({})}
            title="Atalho: c"
            aria-keyshortcuts="c"
            {...guideTarget('novo-card')}
          >
            Novo card
          </Button>
        </div>
      </div>

      {/* So da tela pequena para cima: no celular, numa tela aberta todo dia, a frase
          empurrava a lista para baixo, e o titulo e o Novo card ja dizem onde se esta. */}
      <p className="-mt-1 mb-4 max-w-[68ch] text-detail text-fg-muted max-sm:hidden">
        Os relatos de quem usa o seu sistema e os cards que o time cria, num lugar só.
      </p>

      <SistemaAindaSemRelato project={project} />

      {/* As abas e, ao lado, as vistas salvas: a escolha de como ver, e a de o que ver.
          No celular as vistas descem para a linha de baixo: ao lado das abas sobravam
          70 px, e o campo do nome empurrava a tela para o lado. O traco vai com as abas. */}
      <div className="flex min-w-0 flex-wrap items-end gap-x-4 sm:flex-nowrap sm:border-border sm:border-b">
        <div
          className="max-sm:w-full max-sm:border-border max-sm:border-b"
          {...guideTarget('vistas')}
        >
          <Abas
            vista={vistaEfetiva}
            painel={painel}
            aoEscolher={setVista}
            // Tambem enquanto o ciclo chega, com o backlog (ou as concluidas) lembrado: a aba ja
            // aparece marcada.
            comBacklog={sprintsLigadas || backlog || concluidas}
            contagens={contagemNasAbas}
          />
        </div>
        {!backlog && !concluidas && (
          <div className="min-w-0 max-sm:w-full" {...guideTarget('vistas-salvas')}>
            <SavedViews
              projectPublicId={project.PublicId}
              pessoa={pessoa}
              atual={filtros.view}
              aoAplicar={filtros.applyView}
            />
          </div>
        )}
        {!backlog && !concluidas && (
          <div ref={setLugarDoLimpar} className="ml-auto flex min-w-0 max-sm:hidden" />
        )}
      </div>

      {/* O backlog tem a ordem do time, e nao recorte: os filtros sao da lista e do quadro.
          O backlog tem a busca dele, que esconde sem mudar a ordem. */}
      {!backlog && !concluidas && !quadroSemSprint && (
        <div {...guideTarget('filtros')}>
          <WorkFilterBar
            projectPublicId={project.PublicId}
            filters={filtros.filters}
            // So contam os que valem aqui: no quadro, as colunas e a sprint da lista nao
            // valem, nem a sprint com as sprints desligadas.
            active={filtros.activeShared + (quadro ? 0 : colunasDaLista.length > 0 ? 1 : 0)}
            onChange={filtros.setFilters}
            onClear={filtros.clear}
            // Na lista, a coluna, a sprint e a ordem moram na mesma barra: uma linha a
            // menos antes do primeiro card.
            lista={
              quadro
                ? undefined
                : {
                    filters: filtros.list,
                    onChange: filtros.setList,
                    colunas: contagens,
                    colunasFalharam: contagensFalharam,
                    aoRecarregarColunas: recarregarContagens,
                    // A sprint nao e filtro da lista: com as sprints ligadas, a lista ja e a da
                    // sprint da tela, e as outras estao no Backlog e nas concluidas.
                    sprints: null,
                    ordem: filtros.sort,
                    aoOrdenar: filtros.setSort,
                    blocos: {
                      valor: blocosDaLista,
                      aoEscolher: (valor) => setBlocosDaLista(valor as ListGroupBy),
                      opcoes: [
                        { value: 'none', label: 'Sem blocos' },
                        { value: 'state', label: 'Por coluna' },
                        { value: 'assignee', label: 'Por responsável' },
                        { value: 'priority', label: 'Por prioridade' },
                        { value: 'type', label: 'Por tipo' },
                      ],
                    },
                  }
            }
            buscando={buscando}
            searchInputId={`${painel}-busca`}
            origemBloqueada={(quadro ? Object.values(board.cards) : (reports ?? [])).some(
              (card) => card.BlockedOrigin,
            )}
            limparEm={lugarDoLimpar}
            vista={
              quadro ? (
                <Select
                  ariaLabel="Raias do quadro"
                  size="sm"
                  value={agrupar}
                  onChange={(valor) => setAgrupar(valor as LaneBy)}
                  options={[
                    { value: 'none', label: 'Sem raias' },
                    { value: 'assignee', label: 'Raias por responsável' },
                    { value: 'priority', label: 'Raias por prioridade' },
                  ]}
                />
              ) : undefined
            }
          />
        </div>
      )}

      {/* A chave troca com a vista: o painel novo entra esmaecendo, em vez de a lista
          virar quadro de uma vez. */}
      <div
        key={vistaEfetiva}
        id={painel}
        role="tabpanel"
        aria-labelledby={`${painel}-${vistaEfetiva}`}
        data-work-area
        {...guideTarget('cards')}
        onClickCapture={guardaDoClique}
        className={cn('animate-panel-in', quadro && 'flex min-h-0 flex-1 flex-col')}
      >
        {conteudo}
      </div>

      {/* O relato aberto e uma rota filha, e nao um estado desta tela: assim ele
          tem endereco proprio, o botao voltar do navegador fecha o dialogo em vez
          da tela inteira, e a lista — ou o quadro — continua montada atras com o
          recorte e a rolagem onde estavam. */}
      <Outlet
        context={{
          projectPublicId: project.PublicId,
          // Aberto pelos arquivados, o card conversa com a lista deles: o anterior e o
          // proximo andam entre os arquivados, e o que muda troca a linha de la.
          reports: arquivados ? arquivo.reports : quadro ? Object.values(board.cards) : reports,
          // As colunas saem da contagem que esta tela ja carregou: mesma ordem, e
          // sem uma segunda requisicao para perguntar o que ja esta na mao.
          colunas: contagens,
          aoMudar: arquivados ? aoMudarNoArquivo : aoMudar,
          assinarAvisos: aoVivo.assinar,
          semAoVivo: aoVivo.semAoVivo,
          // O anterior e o proximo do card aberto seguem o que esta na tela: a lista
          // como esta, ou o quadro coluna por coluna.
          ordem: arquivados
            ? arquivo.reports?.map((report) => report.PublicId)
            : quadro
              ? (colunasDoQuadro ?? []).flatMap((coluna) => board.items[coluna.key] ?? [])
              : reports?.map((report) => report.PublicId),
          podeConfigurar: canConfigure(project),
          soonDays: destaque,
          sprints: sprintsLigadas ? (sprints.sprints ?? []) : null,
        }}
      />

      <ModalDosArquivados
        aberto={arquivados}
        aoFechar={() => {
          setArquivados(false)
          filtrosDoArquivo.reset()
        }}
        projectPublicId={project.PublicId}
        filtros={filtrosDoArquivo}
        lista={arquivo}
        colunas={contagens}
        colunasFalharam={contagensFalharam}
        aoRecarregarColunas={recarregarContagens}
        soonDays={destaque}
        comSprint={sprintsLigadas}
      />

      {falhasDoLote && (
        <BulkFailures
          mudaram={falhasDoLote.mudaram}
          falhas={falhasDoLote.falhas}
          desfazendo={falhasDoLote.desfazendo}
          aoFechar={() => setFalhasDoLote(null)}
        />
      )}

      {concluindo && sprints.ativa && (
        <CloseSprintDialog
          projectPublicId={project.PublicId}
          sprint={sprints.ativa}
          planejadas={(sprints.sprints ?? []).filter((sprint) => sprint.State === 'Planned')}
          aoFechar={() => {
            setConcluindo(false)
            sprints.revalidate()
            mexeuNoBacklog()
            board.reloadAll()
            renovarContagens()
          }}
          aoCancelar={() => setConcluindo(false)}
          aoIniciar={setIniciando}
        />
      )}

      {iniciando && (
        <SprintDialog
          projectPublicId={project.PublicId}
          sprint={iniciando}
          mode="start"
          semanas={ciclo?.SprintLengthWeeks}
          aoSalvar={() => {
            setIniciando(null)
            sprints.revalidate()
            mexeuNoBacklog()
            board.reloadAll()
            renovarContagens()
          }}
          aoCancelar={() => setIniciando(null)}
        />
      )}

      <ShortcutsDialog open={vendoAtalhos} onOpenChange={setVendoAtalhos} atalhos={ATALHOS} />

      {/* So quando a conexao fica fora de verdade (alguns segundos): a queda curta
          volta sozinha, e um selo que pisca a cada uma ensina a nao olhar para ele. */}
      <LiveBadge estado={aoVivo.semAoVivo} />
      <LiveAnnouncer anuncio={anuncio} />

      {criando && (
        <NewCardDialog
          projectPublicId={project.PublicId}
          colunas={contagens}
          colunaInicial={criando.coluna}
          tituloInicial={criando.titulo}
          // Com a sprint ligada, o dialogo diz onde o card entra: de saida, o "Criar" de
          // uma coluna do quadro cria na sprint em andamento, e o "Novo card", no backlog
          // — e a pessoa pode trocar.
          sprints={sprintsLigadas ? (sprints.sprints ?? []) : null}
          sprintInicial={criando.coluna && modoSprint ? (sprintAtual?.PublicId ?? null) : null}
          aoCriar={(card) => {
            setCriando(null)
            // No topo da coluna dele no quadro — que, com a sprint ligada, so mostra a
            // sprint em andamento. Na lista, so se passar nos filtros.
            const noQuadro = naSprintDaTela(card.Sprint)
            if (noQuadro) board.insert(card)
            // Pelo "Mais detalhes" de uma coluna do quadro: o quadro rola ate ele, aceso.
            if (noQuadro && quadro && criando.coluna !== undefined) {
              destacar(card.PublicId)
              setRevelarNoQuadro(card.PublicId)
            }
            if (sprintsLigadas) {
              sprints.revalidate()
              mexeuNoBacklog()
            }
            renovarContagens()
            void entrarNaLista(card).then((naLista) => avisarCriado(card, naLista, noQuadro))
          }}
          aoCancelar={() => setCriando(null)}
        />
      )}
    </div>
  )
}

/**
 * Uma escolha de quem olha — a ultima vista, as raias do quadro —, guardada neste
 * navegador por projeto. **Preferencia de quem olha**, e nao regra do projeto: cada
 * pessoa do time trabalha como prefere. O navegador pode negar o armazenamento —
 * janela privada, dados bloqueados —, e ai a tela so nao lembra.
 */
/** Le a fonte dos blocos so quando o agrupamento escolhido precisa dela. */
function fonteDosBlocos<T>(precisa: boolean, ler: () => Promise<T>): Promise<T> | null {
  return precisa ? ler() : null
}

/** Um bloco da lista, do jeito que a tabela desenha: o titulo, as linhas e as acoes dele. */
function paraATabela(
  grupo: ListGroupView,
  colunas: ReportStateCountViewModel[] | null,
  acoes: {
    toggle: (definicao: ListGroupDefinition) => void
    showMore: (chave: string) => Promise<void>
    retry: (chave: string) => void
  },
): GrupoDaTabela {
  const { definition } = grupo
  return {
    chave: definition.key,
    rotulo: <RotuloDoBloco definicao={definition} colunas={colunas} />,
    nome: definition.label,
    total: grupo.total,
    linhas: grupo.reports,
    recolhido: grupo.collapsed,
    aoAlternar: () => acoes.toggle(definition),
    carregandoMais: grupo.loadingMore,
    aoMostrarMais: () => void acoes.showMore(definition.key),
    falhou: grupo.failed,
    aoTentarDeNovo: () => acoes.retry(definition.key),
  }
}

/**
 * O titulo do bloco, com a mesma marca que o card mostra na linha: o tom da coluna, a foto
 * da pessoa, o icone da prioridade ou do tipo. O que foi aposentado diz isso, porque ainda
 * pode segurar card antigo.
 */
function RotuloDoBloco({
  definicao,
  colunas,
}: {
  definicao: ListGroupDefinition
  colunas: ReportStateCountViewModel[] | null
}) {
  const { look, label } = definicao
  const aposentado = (texto: string) => (
    <span className="font-normal text-caption text-fg-muted">{texto}</span>
  )
  switch (look.kind) {
    case 'state':
      return (
        <>
          <StatusLozenge
            name={label}
            tone={statusTone(look.coluna.StatePublicId, colunas)}
            className="font-semibold text-body"
          />
          {look.coluna.StatePublicId !== null &&
            !look.coluna.IsActive &&
            aposentado('(desativada)')}
        </>
      )
    case 'assignee':
      return (
        <>
          {look.pessoa && (
            <PersonAvatar
              size="sm"
              pessoa={{
                UserPublicId: look.pessoa.UserPublicId,
                Name: look.pessoa.Name,
                AvatarUrl: look.pessoa.AvatarUrl,
                InTeam: true,
              }}
            />
          )}
          <span className="truncate">{label}</span>
        </>
      )
    case 'priority':
      return (
        <>
          {look.prioridade && (
            <PriorityIcon
              priority={{
                PublicId: look.prioridade.PublicId,
                Name: look.prioridade.Name,
                Color: look.prioridade.Color,
                IsActive: look.prioridade.IsActive,
              }}
            />
          )}
          <span className="truncate">{label}</span>
          {look.prioridade && !look.prioridade.IsActive && aposentado('(aposentada)')}
        </>
      )
    case 'type':
      return (
        <>
          <CardTypeIcon
            card={{
              Kind: look.tipo ? 'Report' : 'Team',
              Type: look.tipo
                ? {
                    PublicId: look.tipo.PublicId,
                    Name: look.tipo.Name,
                    Color: look.tipo.Color,
                    Icon: look.tipo.Icon,
                    IsActive: look.tipo.IsActive,
                  }
                : null,
            }}
          />
          <span className="truncate">{label}</span>
          {look.tipo && !look.tipo.IsActive && aposentado('(desativado)')}
        </>
      )
  }
}

function useEscolhaLembrada<T extends string>(chave: string, validas: readonly T[], padrao: T) {
  const ler = useCallback((): T => {
    try {
      const lida = window.localStorage.getItem(chave)
      return validas.find((valida) => valida === lida) ?? padrao
    } catch {
      return padrao
    }
  }, [chave, validas, padrao])

  const [escolha, setEscolhaEstado] = useState<T>(ler)

  // Outro projeto, outra lembranca.
  const [daChave, setDaChave] = useState(chave)
  if (daChave !== chave) {
    setDaChave(chave)
    setEscolhaEstado(ler())
  }

  const setEscolha = (nova: T) => {
    setEscolhaEstado(nova)
    try {
      window.localStorage.setItem(chave, nova)
    } catch {
      // Sem onde guardar, a escolha vale ate sair da tela.
    }
  }

  return [escolha, setEscolha] as const
}

/**
 * Lista e quadro, em abas: a escolha de **como ver**, e nao um filtro — por isso fica
 * acima da barra de ferramentas, e nao dentro dela.
 *
 * As setas trocam de aba e levam o foco junto, como em toda lista de abas; a aba
 * escolhida e a unica parada do Tab.
 *
 * **Cada aba diz quantos cards tem** ("Lista 42", "Backlog 17"), em algarismos de
 * largura igual: o numero muda sem a aba vizinha danca. Sem o numero ainda, so o nome.
 */
function Abas({
  vista,
  painel,
  aoEscolher,
  comBacklog,
  contagens = {},
}: {
  vista: Vista
  /** O id do painel que as abas controlam. */
  painel: string
  aoEscolher: (vista: Vista) => void
  /** Com a sprint ligada, a terceira e a quarta aba: o backlog e as sprints concluidas. */
  comBacklog: boolean
  /** Quantos cards cada aba tem; sem a aba, ou nulo, ainda nao se sabe. */
  contagens?: Partial<Record<Vista, number | null>>
}) {
  const opcoes: Vista[] = comBacklog
    ? ['lista', 'quadro', 'backlog', 'concluidas']
    : ['lista', 'quadro']
  const botoes = useRef<Partial<Record<Vista, HTMLButtonElement | null>>>({})

  const teclas = (evento: KeyboardEvent, atual: Vista) => {
    const indice = opcoes.indexOf(atual)
    const proxima =
      evento.key === 'ArrowRight'
        ? opcoes[(indice + 1) % opcoes.length]
        : evento.key === 'ArrowLeft'
          ? opcoes[(indice - 1 + opcoes.length) % opcoes.length]
          : evento.key === 'Home'
            ? opcoes[0]
            : evento.key === 'End'
              ? opcoes[opcoes.length - 1]
              : undefined
    if (!proxima) return
    evento.preventDefault()
    aoEscolher(proxima)
    botoes.current[proxima]?.focus()
  }

  return (
    <div role="tablist" aria-label="Vista" className="flex flex-none gap-5">
      {opcoes.map((opcao) => (
        <button
          key={opcao}
          ref={(no) => {
            botoes.current[opcao] = no
          }}
          id={`${painel}-${opcao}`}
          type="button"
          role="tab"
          aria-selected={vista === opcao}
          aria-controls={painel}
          tabIndex={vista === opcao ? 0 : -1}
          onClick={() => aoEscolher(opcao)}
          onKeyDown={(evento) => teclas(evento, opcao)}
          className={cn(
            '-mb-px flex h-9 items-center gap-1.5 whitespace-nowrap border-b-2 px-0.5 font-medium text-body transition-colors pointer-coarse:h-11',
            vista === opcao
              ? 'border-accent text-fg'
              : 'border-transparent text-fg-muted hover:text-fg',
          )}
        >
          {NOME_DA_ABA[opcao]}
          {typeof contagens[opcao] === 'number' && (
            <span className="font-normal text-fg-muted tabular-nums">{contagens[opcao]}</span>
          )}
        </button>
      ))}
    </div>
  )
}

/**
 * O nome da coluna escolhida, para a tela poder dize-lo.
 *
 * Cai no generico se a contagem ainda nao chegou: melhor uma frase sem o nome do
 * que a tela em branco esperando um dado que so serve para enfeitar a frase.
 */
function nomeDaColuna(
  contagens: ReportStateCountViewModel[] | null,
  filtro: string,
): string | null {
  const achada = (contagens ?? []).find(
    (item) => (item.StatePublicId ?? WITHOUT_STATE_FILTER) === filtro,
  )
  return achada?.StateName ?? null
}

/**
 * Nada passa nos filtros. Diz isso, e nao "nenhum card ainda": os cards existem, e a
 * saida e um clique. Com a busca, diz o que foi buscado — "nenhum passa nos filtros"
 * para quem so digitou uma palavra soava como filtro esquecido.
 */
function SemCardNoFiltro({
  arquivados,
  busca,
  outros,
  aoLimpar,
}: {
  arquivados: boolean
  /** A busca que vale, ja sem os espacos das pontas; vazia sem busca. */
  busca: string
  /** Quantos filtros, alem da busca, estao ligados. */
  outros: number
  aoLimpar: () => void
}) {
  const frase = busca
    ? `${arquivados ? 'Nenhum card arquivado encontrado' : 'Nenhum card encontrado'} para “${busca}”${outros > 0 ? ' com os filtros ligados' : ''}.`
    : arquivados
      ? 'Nenhum card arquivado passa nos filtros.'
      : 'Nenhum card passa nos filtros.'
  return (
    <div className="rounded-xl border border-border border-dashed bg-surface-raised p-6">
      <p className="mb-3.5 text-detail text-fg-muted leading-relaxed">
        {frase} Os outros continuam onde estão.
      </p>
      <Button onClick={aoLimpar}>
        {busca && outros === 0 ? 'Limpar a busca' : 'Limpar filtros'}
      </Button>
    </div>
  )
}

/**
 * O vazio de um recorte **nao e** o vazio do projeto.
 *
 * O `EmptyState` diz "nenhum relato ainda" e convida a instalar a ferramenta no
 * site. Na frente de uma coluna vazia de um projeto que ja recebeu relatos, isso e
 * mentira duas vezes: sobre o que existe, e sobre o que a pessoa precisa fazer.
 */
function ColunaVazia({ nome, aoVerTodos }: { nome: string | null; aoVerTodos: () => void }) {
  return (
    <div className="rounded-xl border border-border border-dashed bg-surface-raised p-6">
      <p className="mb-3.5 text-detail text-fg-muted leading-relaxed">
        {nome ? (
          <>
            Nenhum card em <strong className="font-medium text-fg">{nome}</strong> agora.
          </>
        ) : (
          'Nenhum card neste recorte agora.'
        )}{' '}
        Os outros continuam onde estão.
      </p>
      <Button onClick={aoVerTodos}>Ver todos</Button>
    </div>
  )
}

/** A sprint da vez sem nenhum card: o caminho e o Backlog, de onde os cards vem. */
function SprintVazia({ nome, aoIrAoBacklog }: { nome: string; aoIrAoBacklog: () => void }) {
  return (
    <div className="rounded-xl border border-border border-dashed bg-surface-raised p-6">
      <p className="mb-3.5 text-detail text-fg-muted leading-relaxed">
        <strong className="font-medium text-fg">{nome}</strong> ainda não tem cards, e eles vêm do
        Backlog.
      </p>
      <Button onClick={aoIrAoBacklog}>Ir para o Backlog</Button>
    </div>
  )
}

/** Os atalhos da tela de Trabalho e do card aberto, na ordem em que se usam. */
const ATALHOS: { teclas: string[]; oQue: string }[] = [
  { teclas: ['/'], oQue: 'Vai para a busca (também a do backlog)' },
  { teclas: ['c'], oQue: 'Abre o “Novo card”' },
  { teclas: ['J', 'K'], oQue: 'No card aberto, o próximo e o anterior' },
  {
    teclas: ['Espaço', '← ↑ → ↓'],
    oQue: 'No quadro e no backlog, espaço pega o card, as setas o levam e espaço solta',
  },
  { teclas: ['Shift', 'clique'], oQue: 'Na lista, marca do último marcado até ali' },
  { teclas: ['Esc'], oQue: 'Desmarca o lote; com um card ou menu aberto, fecha' },
  { teclas: ['?'], oQue: 'Mostra esta lista' },
]

/**
 * "Atalhos": o que o teclado faz na tela, numa lista so. O "?" abre, e o botao do alto
 * tambem — quem nao sabe que ha atalhos nao aperta o "?".
 */
/**
 * "Arquivados", no alto, ao lado de Atalhos e do Novo card: abre o modal dos arquivados
 * por cima da tela. Na barra de filtros ele dividia a linha com a busca e os filtros, e
 * trocava a pagina inteira. No celular, so o desenho da caixa, como era.
 */
function BotaoArquivados({ aoAbrir }: { aoAbrir: () => void }) {
  return (
    <button
      type="button"
      onClick={aoAbrir}
      aria-haspopup="dialog"
      aria-label="Arquivados"
      title="Os cards que saíram do Trabalho"
      {...guideTarget('arquivados')}
      className="flex h-9 flex-none items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-detail text-fg-muted transition-[background-color,color,transform] duration-150 ease-out hover:bg-surface-sunken hover:text-fg active:scale-[0.97] motion-reduce:transition-none max-sm:w-9 max-sm:px-0"
    >
      <svg
        viewBox="0 0 16 16"
        className="size-4 flex-none sm:hidden"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2" y="3" width="12" height="3" rx="1" />
        <path d="M3 6v6.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6M6.5 9h3" />
      </svg>
      <span className="max-sm:sr-only">Arquivados</span>
    </button>
  )
}

/** Nenhum card aceso: os avisos ao vivo acendem a lista de tras, e nao a dos arquivados. */
const NENHUM_ACESO: ReadonlySet<string> = new Set()

/**
 * Os arquivados num modal grande, por cima da tela de Trabalho: a lista, o quadro ou o
 * backlog continuam atras, como estavam. A busca e os filtros sao so daqui
 * (`useArchivedFilters`) e ficam presos no alto do modal enquanto a lista rola.
 *
 * Abrir um card abre o card por cima; o anterior e o proximo dele andam entre os
 * arquivados, e fechar o card volta para ca. O "/" vai para a busca daqui.
 */
function ModalDosArquivados({
  aberto,
  aoFechar,
  projectPublicId,
  filtros,
  lista,
  colunas,
  colunasFalharam,
  aoRecarregarColunas,
  soonDays,
  comSprint,
}: {
  aberto: boolean
  aoFechar: () => void
  projectPublicId: string
  filtros: ReturnType<typeof useArchivedFilters>
  lista: ReturnType<typeof useReportInbox>
  colunas: ReportStateCountViewModel[] | null
  colunasFalharam: boolean
  aoRecarregarColunas: () => void
  soonDays: number
  comSprint: boolean
}) {
  const [lugarDoLimpar, setLugarDoLimpar] = useState<HTMLDivElement | null>(null)
  const [semCargaSozinha, setSemCargaSozinha] = useState(false)
  const buscando = lista.refreshing || filtros.typing
  const troca = useTrocaQuandoChegar(filtros.key, lista.reports, buscando)
  const busca = filtros.applied.search.trim()
  const { reports, total } = lista

  // O "/" leva a busca daqui, como na tela; com o card aberto por cima, a tecla e dele.
  useEffect(() => {
    if (!aberto) return
    const aoTeclar = (evento: globalThis.KeyboardEvent) => {
      if (evento.key !== '/' || evento.defaultPrevented) return
      if (evento.ctrlKey || evento.metaKey || evento.altKey) return
      const campo = document.getElementById(BUSCA_DOS_ARQUIVADOS)
      const alvo = evento.target as HTMLElement | null
      if (!campo || !alvo || !campo.closest('[role="dialog"]')?.contains(alvo)) return
      if (alvo.closest('input, textarea, select, [contenteditable="true"]')) return
      evento.preventDefault()
      campo.focus()
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [aberto])

  return (
    <Modal
      open={aberto}
      onOpenChange={(abrir) => {
        if (!abrir) aoFechar()
      }}
      title="Arquivados"
      description="Os cards que saíram da tela de Trabalho. Abra um para ler, comentar ou desarquivar."
      closeButton
      width="w-[min(76rem,calc(100vw-2rem))]"
      // A altura e a mesma do comeco ao fim: filtrar nao encolhe nem estica a caixa.
      className="h-[min(56rem,calc(100dvh-2rem))]"
      // Com mouse, ja na busca; no toque, nao: o teclado subiria cobrindo a lista.
      initialFocus={() =>
        window.matchMedia?.('(pointer: fine)').matches
          ? document.getElementById(BUSCA_DOS_ARQUIVADOS)
          : null
      }
    >
      <div className="sticky top-0 z-sticky bg-surface-raised">
        {/* Quantos sao e, a direita, o "Limpar filtros": linha de altura fixa, para nada
            descer quando um filtro liga. */}
        <div className="flex h-8.75 min-w-0 items-center gap-4">
          {/* Vazia, quem fala e o aviso de baixo; com filtro, conta os que passam. */}
          <p className="flex-none text-detail text-fg-muted tabular-nums">
            {!reports || reports.length === 0
              ? ''
              : filtros.active > 0
                ? `${total} ${total === 1 ? 'encontrado' : 'encontrados'}`
                : `${total} ${total === 1 ? 'card arquivado' : 'cards arquivados'}`}
          </p>
          <div ref={setLugarDoLimpar} className="ml-auto flex min-w-0" />
        </div>
        <WorkFilterBar
          projectPublicId={projectPublicId}
          filters={filtros.filters}
          active={filtros.active}
          onChange={filtros.setFilters}
          onClear={filtros.clear}
          lista={{
            filters: NO_LIST_FILTERS,
            onChange: () => {},
            colunas,
            colunasFalharam,
            aoRecarregarColunas,
            sprints: null,
            ordem: filtros.sort,
            aoOrdenar: filtros.setSort,
          }}
          arquivados
          buscando={buscando}
          searchInputId={BUSCA_DOS_ARQUIVADOS}
          origemBloqueada={(reports ?? []).some((card) => card.BlockedOrigin)}
          limparEm={lugarDoLimpar}
        />
      </div>

      {lista.failed && (
        <div className="max-w-170 rounded-xl border border-border bg-surface-raised p-5">
          <p className="mb-3.5 text-fg-muted text-body leading-relaxed">
            Não deu para carregar os arquivados agora. Nada se perdeu: a falha foi ao consultar.
          </p>
          <Button onClick={lista.reload}>Tentar de novo</Button>
        </div>
      )}

      <AlturaSuave chave={troca}>
        {lista.loading && <ReportsTableSkeleton />}

        {reports?.length === 0 &&
          (filtros.active > 0 ? (
            <SemCardNoFiltro
              arquivados
              busca={busca}
              outros={filtros.active - (busca ? 1 : 0)}
              aoLimpar={filtros.clear}
            />
          ) : (
            <div className="rounded-xl border border-border border-dashed bg-surface-raised p-6">
              <p className="text-detail text-fg-muted leading-relaxed">
                Nenhum card arquivado. O que sai da tela de Trabalho aparece aqui.
              </p>
            </div>
          ))}

        {reports && reports.length > 0 && (
          <>
            <ReportsTable
              reports={reports}
              colunas={colunas}
              soonDays={soonDays}
              destacados={NENHUM_ACESO}
              ordem={filtros.sort}
              aoOrdenar={filtros.sortBy}
              comSprint={comSprint}
              buscando={buscando}
              troca={troca}
              cabecalhoPreso={false}
            />

            {/* So com mais para carregar: o total ja esta na linha do alto. */}
            {lista.hasMore && (
              <footer className="mt-3 flex flex-wrap items-center gap-3 pb-1">
                <Button
                  disabled={lista.loadingMore}
                  onClick={() => {
                    lista.loadMore().catch((error) => toast.error(describeError(error)))
                  }}
                >
                  {lista.loadingMore ? 'Carregando…' : 'Carregar mais'}
                </Button>
                <span className="text-detail text-fg-muted tabular-nums">
                  {reports.length} de {total} {total === 1 ? 'card' : 'cards'}
                </span>
              </footer>
            )}

            {lista.hasMore && !lista.loadingMore && !semCargaSozinha && (
              <CarregarSozinho
                aoChegar={() => {
                  lista.loadMore().catch(() => setSemCargaSozinha(true))
                }}
              />
            )}
          </>
        )}
      </AlturaSuave>
    </Modal>
  )
}

/** O id da busca do modal dos arquivados: o "/" e o foco ao abrir a alcancam por ele. */
const BUSCA_DOS_ARQUIVADOS = 'arquivados-busca'

/**
 * A proxima pagina sem clique: quando o fim da lista chega a uma tela de distancia, ela
 * vem sozinha. Observa dentro de quem rola — a area de trabalho, e nao a janela —, senao
 * a margem de uma tela nao valeria. Sem `IntersectionObserver` (navegador antigo, teste),
 * fica so o botao.
 */
function CarregarSozinho({ aoChegar }: { aoChegar: () => void }) {
  const marco = useRef<HTMLDivElement>(null)
  const chegar = useRef(aoChegar)
  chegar.current = aoChegar

  useEffect(() => {
    const no = marco.current
    if (!no || typeof IntersectionObserver === 'undefined') return
    let rola: HTMLElement | null = no.parentElement
    while (rola && !/(auto|scroll)/.test(getComputedStyle(rola).overflowY))
      rola = rola.parentElement
    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((entrada) => entrada.isIntersecting)) {
          observador.disconnect()
          chegar.current()
        }
      },
      { root: rola, rootMargin: '0px 0px 100% 0px' },
    )
    observador.observe(no)
    return () => observador.disconnect()
  }, [])

  return <div ref={marco} aria-hidden className="h-px" />
}

/**
 * Lista vazia nao e erro, e a tela diz o que fazer em vez de so constatar: quem
 * chega aqui no primeiro dia precisa saber que falta instalar, e nao que o
 * produto esta quebrado.
 */
function EmptyState({ installs, aoCriar }: { installs: boolean; aoCriar: () => void }) {
  return (
    <div className="rounded-xl border border-border border-dashed bg-surface-raised p-6">
      <h2 className="mb-1.5 font-semibold text-fg text-lead">Nada aqui ainda</h2>
      <p className="mb-4 text-detail text-fg-muted leading-relaxed">
        Assim que alguém enviar pela ferramenta instalada no seu sistema, o relato aparece aqui;
        aberto, ele mostra o protocolo, a página de onde saiu e o que a pessoa escreveu. O time
        também cria os próprios cards.
        {/* Quem e so membro nao instala nada: o link levaria a Instalacao, e a
            guarda o devolveria para ca — um clique que parece nao fazer nada. */}
        {!installs && ' Quem administra o projeto instala a ferramenta no sistema.'}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={aoCriar}>Criar um card</Button>
        {installs && (
          <Link
            to="../start"
            className="inline-flex items-center gap-1.5 font-medium text-detail text-fg underline-offset-4 hover:underline"
          >
            Ver como instalar no seu sistema
          </Link>
        )}
      </div>
    </div>
  )
}

/** Quanto tempo o card que outra pessoa mudou fica aceso. */
const DESTAQUE_MS = 2_000

/** Quanto esperar por mais avisos antes de reler: um movimento e o comentario logo depois. */
const JUNTAR_MS = 250

/** O mais que uma releitura espera: avisos sem parar nao a adiam para sempre. */
const JUNTAR_MAX_MS = 1_000

/** Quanto tempo, depois de a mudanca de outra pessoa entrar na tela, o clique num card nao vale. */
const CLIQUE_DEPOIS_DA_MUDANCA_MS = 600

/**
 * Os cards acesos agora, e quem acende um. Cada um apaga sozinho; acender de novo o
 * que ja esta aceso recomeca a conta.
 */
function useDestaques() {
  const [acesos, setAcesos] = useState<ReadonlySet<string>>(new Set())
  const apagar = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  useEffect(() => {
    const timers = apagar.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
    }
  }, [])

  const acender = useCallback((id: string) => {
    const anterior = apagar.current.get(id)
    if (anterior) clearTimeout(anterior)
    setAcesos((atual) => new Set(atual).add(id))
    apagar.current.set(
      id,
      setTimeout(() => {
        apagar.current.delete(id)
        setAcesos((atual) => {
          const sem = new Set(atual)
          sem.delete(id)
          return sem
        })
      }, DESTAQUE_MS),
    )
  }, [])

  return [acesos, acender] as const
}

/**
 * Junta chamadas proximas numa so: chamar varias vezes em seguida roda uma vez, um
 * instante depois da ultima — e nunca mais de `JUNTAR_MAX_MS` depois da primeira, para
 * um time agitado nao deixar a tela parada. Roda a versao de agora da funcao, e nao a
 * da primeira chamada.
 */
function useJuntar(fazer: () => void) {
  const atual = useRef(fazer)
  atual.current = fazer
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null)
  const primeira = useRef(0)

  useEffect(
    () => () => {
      if (espera.current !== null) clearTimeout(espera.current)
    },
    [],
  )

  return useCallback(() => {
    const agora = Date.now()
    if (espera.current === null) primeira.current = agora
    else clearTimeout(espera.current)
    const ms = Math.min(JUNTAR_MS, Math.max(0, primeira.current + JUNTAR_MAX_MS - agora))
    espera.current = setTimeout(() => {
      espera.current = null
      atual.current()
    }, ms)
  }, [])
}

/**
 * Para quem administra, enquanto o sistema nao manda relato (o de teste nao conta): uma
 * linha fina no topo do Trabalho com o caminho de volta aos primeiros passos. Some sozinha
 * quando o primeiro relato do sistema chega, pelo mesmo sinal da Instalacao.
 */
function SistemaAindaSemRelato({ project }: { project: ProjectViewModel }) {
  const administra = canConfigure(project)
  const sistemaManda = useScriptInstalled(project, administra)
  if (!administra || sistemaManda !== false) return null
  return (
    <div className="mb-4 flex animate-fade-in flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-border bg-surface-raised px-4 py-2.5">
      <p className="text-detail text-fg-muted">
        Seu sistema ainda não mandou nenhum relato, e os primeiros passos mostram o que falta.
      </p>
      <Link
        to={`/projects/${project.PublicId}/configure`}
        className="flex-none font-medium text-detail text-fg underline-offset-4 transition-colors hover:underline"
      >
        Ver os primeiros passos
      </Link>
    </div>
  )
}
