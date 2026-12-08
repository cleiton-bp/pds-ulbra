import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  MAX_STATE_NAME_LENGTH,
  type ProjectStateViewModel,
  type ProjectStatusMappingViewModel,
} from '@/contracts'
import {
  describeError,
  projectPublicStageService,
  projectReportService,
  projectReportTypeService,
  projectStateService,
  projectStatusMappingService,
} from '@/data'
import { BoardRules, CAMPOS_DO_QUADRO_CHAVES } from '@/features/projectStates/BoardRules'
import { type StateDraft, StateEditor } from '@/features/projectStates/StateEditor'
import { Button } from '@/shared/components/Button'
import { ConfirmDialog } from '@/shared/components/ConfirmDialog'
import { EditorWithPreview } from '@/shared/components/EditorWithPreview'
import { ForaDaPrevia } from '@/shared/components/ForaDaPrevia'
import { HowItWorks } from '@/shared/components/HowItWorks'
import { LeaveGuard } from '@/shared/components/LeaveGuard'
import { LiveBadge } from '@/shared/components/LiveBadge'
import { MiniBoard, type MiniBoardColumn } from '@/shared/components/MiniBoard'
import { Skeleton } from '@/shared/components/Skeleton'
import { SortableListItem } from '@/shared/components/SortableListItem'
import { TextField } from '@/shared/components/TextField'
import { toast } from '@/shared/components/toastStore'
import { VoltarDeOndeVeio } from '@/shared/components/VoltarDeOndeVeio'
import { useAsyncResource } from '@/shared/hooks/useAsyncResource'
import { useClosingItem } from '@/shared/hooks/useClosingItem'
import { useCurrentProject } from '@/shared/hooks/useCurrentProject'
import { useListOrder } from '@/shared/hooks/useListOrder'
import { useCycleSettingsDraft } from '@/shared/hooks/useSettingsDraft'
import { CYCLE_DEFAULTS } from '@/shared/lib/factoryDefaults'
import { semMovimento } from '@/shared/lib/rolagemSuave'
import { useScreenGuide } from '@/shared/tour/guideStore'

/** A coluna que se esta escrevendo no campo "Nova coluna", na previa. */
const NOVA_COLUNA = 'nova-coluna'
/** O nome do acordeao desta tela: uma coluna aberta de cada vez. Ver `SortableListItem`. */
const ACORDEAO = 'colunas'

/**
 * O que um atalho de outra tela manda no estado da navegacao para sugerir a coluna nova:
 * o campo "Nova coluna" chega com o nome escrito, e a pessoa so confirma.
 */
export interface ColunaSugerida {
  nomeSugerido: string
}

/**
 * As colunas do quadro. Na API e no codigo elas sao "estados"; na tela, **colunas**,
 * que e o nome que o time usa — a lista, o filtro e o quadro ja falavam assim.
 *
 * **Os nomes sao do cliente, e essa e a decisao que sustenta o resto.** O projeto
 * nasce com "A fazer", "Fazendo" e "Feito" para o quadro andar no primeiro minuto,
 * e o time renomeia, reordena e cria as que ja usa. Uma lista fixa, escrita por nos,
 * obrigaria todo time a descrever o processo dele com as nossas palavras.
 *
 * **Duas colunas, como Tipos de relato e Andamento público** (`EditorWithPreview`): a
 * lista a esquerda, e a direita o quadro que ela forma, com o que quem relatou ve
 * embaixo de cada coluna — a perda de detalhe entre as duas e de proposito, e so vendo
 * lado a lado da para conferir.
 *
 * **Cada coluna e um item de acordeao** (`SortableListItem`): fechada, diz o que quem
 * relatou ve e marca o que ela faz de diferente — a entrada de um tipo, a que encerra o
 * relato, a desativada. Antes nada disso aparecia, e a recusa de desativar a entrada so
 * chegava num aviso depois de tentar.
 *
 * **Nome e "Quem relatou ve" num Salvar so.** Eram dois jeitos de gravar na mesma linha
 * (um com Salvar, outro na hora). O mapa e versionado — cada gravacao e um retrato do
 * conjunto —, entao ele so e gravado quando a etapa mudou: renomear nao cria versao.
 *
 * **Desativar, e excluir so o que nao deixou rastro.** A coluna que nunca recebeu card
 * (marcada "Sem uso", a criada para testar) e a so do time ja desativada ganham o
 * "Excluir", com confirmacao e "Desfazer". As outras se desativam: card antigo aponta
 * para elas. Onde a pessoa esperaria o "Excluir" e ele nao aparece, a linha diz por que.
 * O dialogo de desativar diz quantos cards estao na coluna agora, que e o tamanho do
 * efeito. A coluna que e entrada de um tipo nao
 * se desativa, e a linha diz onde trocar em vez de oferecer um botao que so recusa.
 *
 * **Reordenar, criar e desativar valem na hora** (`useListOrder`, otimista com
 * desfazer), como diz o selo do titulo. A coluna nova ja nasce ligada a etapa da
 * coluna que vinha antes dela.
 *
 * **A coluna em que cada relato entra nao mora aqui.** Ela e do tipo de relato, na tela
 * Tipos de relato; esta tela so marca e aponta para la.
 */
export function ProjectStatesScreen() {
  // O guia desta tela: o passo cuja parte nao estiver na tela sai quando o guia abre.
  useScreenGuide('colunas', [
    {
      alvo: 'como-funciona',
      titulo: 'Como funciona',
      texto: 'A explicação completa fica aqui, recolhida até você precisar.',
    },
    {
      alvo: 'opcoes',
      titulo: 'As colunas',
      texto: 'As colunas do quadro e a etapa que cada uma mostra lá fora.',
    },
    {
      alvo: 'previa',
      titulo: 'O quadro',
      texto: 'O quadro do Trabalho com as colunas como estão agora.',
    },
    {
      alvo: 'guia',
      titulo: 'Guia por tela',
      texto: 'Cada tela tem o seu guia, sempre neste botão, com o nome dela.',
    },
  ])
  const project = useCurrentProject()
  const base = useId()
  const idResumo = (publicId: string) => `${base}-resumo-${publicId}`
  const idAtivo = (publicId: string) => `${base}-ativo-${publicId}`
  const idEntrada = (publicId: string) => `${base}-entrada-${publicId}`

  const {
    data: loaded,
    loading,
    failed,
    reload,
    revalidate: revalidarColunas,
  } = useAsyncResource(
    useCallback(() => projectStateService.listProjectStates(project.PublicId), [project.PublicId]),
  )

  // Copia local para criar, renomear e mover sem o esqueleto voltar:
  // `useAsyncResource` zera os dados a cada nova busca, e a lista inteira piscando
  // a cada seta faria a tela parecer que recarregou sozinha.
  const [states, setStates] = useState<ProjectStateViewModel[] | null>(null)
  useEffect(() => setStates(loaded), [loaded])

  // Quem chega por um atalho que sugere a coluna (o "?" da reabertura, em Encerramento,
  // sugere "Reaberto") encontra o nome ja escrito: so falta criar.
  const location = useLocation()
  const [name, setName] = useState(
    () => (location.state as Partial<ColunaSugerida> | null)?.nomeSugerido ?? '',
  )
  const [createError, setCreateError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  /** A coluna aberta e o rascunho dela. */
  const [aberto, setAberto] = useState<string | null>(null)
  const [rascunho, setRascunho] = useState<StateDraft | null>(null)
  const [erroNome, setErroNome] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  /** A troca que espera a confirmacao: abrir outra coluna (`destino`), ou fechar (`null`). */
  const [troca, setTroca] = useState<{ destino: string | null } | null>(null)
  // A coluna que acabou de fechar continua desenhada ate o fim do movimento.
  const { closing: fechando, markClosing } = useClosingItem<StateDraft>()

  const [retiring, setRetiring] = useState<ProjectStateViewModel | null>(null)
  /** A coluna cuja exclusao esta sendo perguntada. */
  const [excluindo, setExcluindo] = useState<ProjectStateViewModel | null>(null)
  /** Quantos cards estao na coluna que vai ser desativada. Nulo enquanto conta. */
  const [cardsNaColuna, setCardsNaColuna] = useState<number | null>(null)

  // Reordenar e otimista: a seta e o arrastar movem na hora, e a lista volta se o
  // servidor recusar. Enquanto o Salvar de uma coluna grava, a ordem espera.
  const ordem = useListOrder({
    items: states,
    setItems: setStates,
    idOf: (state) => state.PublicId,
    save: (Order) => projectStateService.reorderProjectStates(project.PublicId, { Order }),
    busy: salvando,
    focusFallback: idResumo,
  })

  // O que quem relatou ve em cada coluna: o mapa e as etapas do andamento. **Falhar aqui
  // nao impede mexer nas colunas** — a coluna so fica sem a escolha, e o nome continua.
  const { data: etapas, failed: etapasFalharam } = useAsyncResource(
    useCallback(
      () => projectPublicStageService.listPublicStages(project.PublicId),
      [project.PublicId],
    ),
  )
  const { data: mapaLido, failed: mapaFalhou } = useAsyncResource(
    useCallback(
      () => projectStatusMappingService.getStatusMapping(project.PublicId),
      [project.PublicId],
    ),
  )
  const [mapa, setMapa] = useState<ProjectStatusMappingViewModel | null>(null)
  useEffect(() => setMapa(mapaLido), [mapaLido])

  // Os tipos, para marcar a entrada de cada um. Falhando, as colunas so ficam sem a
  // marca, e a recusa da API continua sendo o aviso.
  const { data: tipos } = useAsyncResource(
    useCallback(
      () => projectReportTypeService.listReportTypes(project.PublicId),
      [project.PublicId],
    ),
  )

  // As regras do quadro (o grupo "Fim e prazos") e, do mesmo registro, quando o relato
  // encerra — para marcar a coluna que encerra.
  const regras = useCycleSettingsDraft(
    project.PublicId,
    CAMPOS_DO_QUADRO_CHAVES,
    'Regras do quadro salvas.',
  )

  const etapaDe = (statePublicId: string) =>
    mapa?.Entries.find((entry) => entry.StatePublicId === statePublicId)?.StagePublicId ?? null

  const primeiraAtiva = states?.find((state) => state.IsActive) ?? null
  const ultimaAtiva = states
    ? ([...states].reverse().find((state) => state.IsActive) ?? null)
    : null
  const encerraNaUltima = regras.published?.ClosureTrigger === 'LastColumn'

  /** Os tipos ativos cujo relato entra nesta coluna: a escolhida, ou a primeira ativa. */
  const tiposQueEntram = (state: ProjectStateViewModel) =>
    (tipos ?? [])
      .filter(
        (tipo) =>
          tipo.IsActive &&
          (tipo.InitialStatePublicId === state.PublicId ||
            (tipo.InitialStatePublicId === null && primeiraAtiva?.PublicId === state.PublicId)),
      )
      .map((tipo) => tipo.Name)

  /**
   * Os tipos que impedem desativar: os que escolheram esta coluna, **os desativados
   * tambem**, como na API — reativar um deles faria o relato cair numa coluna desativada.
   * A primeira ativa nao entra aqui: sem ela, a entrada so passa para a seguinte.
   */
  const tiposQuePrendem = (state: ProjectStateViewModel) =>
    (tipos ?? [])
      .filter((tipo) => tipo.InitialStatePublicId === state.PublicId)
      .map((tipo) => tipo.Name)

  const encerra = (state: ProjectStateViewModel) =>
    encerraNaUltima && ultimaAtiva?.PublicId === state.PublicId

  const colunaAberta =
    aberto !== null ? states?.find((state) => state.PublicId === aberto) : undefined

  /** A etapa que a coluna mostra agora: a do rascunho, na aberta; senao, a do mapa. */
  function etapaNaTela(state: ProjectStateViewModel): string | null {
    if (aberto === state.PublicId && rascunho?.etapa !== undefined) return rascunho.etapa || null
    return etapaDe(state.PublicId)
  }

  const mudouNome = (state: ProjectStateViewModel, draft: StateDraft) =>
    draft.nome.trim() !== state.Name
  const mudouEtapa = (state: ProjectStateViewModel, draft: StateDraft) =>
    mapa !== null && draft.etapa !== undefined && draft.etapa !== (etapaDe(state.PublicId) ?? '')

  const sujo =
    colunaAberta !== undefined &&
    rascunho !== null &&
    (mudouNome(colunaAberta, rascunho) || mudouEtapa(colunaAberta, rascunho))
  const podeSalvar = rascunho !== null && rascunho.nome.trim().length > 0

  /** O foco vai para `id` depois do proximo desenho: o alvo so existe depois dele. */
  function devolverFoco(id: string) {
    requestAnimationFrame(() => document.getElementById(id)?.focus())
  }

  /** Abre `destino` (ou fecha tudo, com `null`) sem perguntar: quem pergunta e `pedirTroca`. */
  function irPara(destino: string | null) {
    if (aberto !== null && rascunho) markClosing(aberto, rascunho)
    setErro(null)
    setErroNome(null)
    setAberto(destino)
    const alvo = destino === null ? undefined : states?.find((s) => s.PublicId === destino)
    setRascunho(alvo ? { nome: alvo.Name } : null)
  }

  /**
   * Abrir outra coluna, ou fechar a aberta. **Com mudanca por salvar, pergunta antes**: o
   * rascunho de uma coluna so vive enquanto ela esta aberta.
   */
  function pedirTroca(destino: string | null) {
    if (destino === aberto) return
    if (sujo) setTroca({ destino })
    else irPara(destino)
  }

  function confirmarTroca() {
    if (!troca) return
    const { destino } = troca
    const anterior = aberto
    irPara(destino)
    if (destino !== null) devolverFoco(idResumo(destino))
    else if (anterior !== null) devolverFoco(idResumo(anterior))
  }

  /** Cancelar e desistir de proposito: fecha sem perguntar, e o foco volta ao resumo. */
  function cancelar() {
    const alvo = aberto
    irPara(null)
    if (alvo) devolverFoco(idResumo(alvo))
  }

  const trocarColuna = (salva: ProjectStateViewModel) =>
    setStates((lista) =>
      (lista ?? []).map((item) => (item.PublicId === salva.PublicId ? salva : item)),
    )

  /**
   * O mapa com uma coluna ligada a outra etapa (ou a nenhuma).
   *
   * **Manda o mapa inteiro**, como a tela de Andamento publico: cada gravacao e uma
   * versao, e uma versao e o retrato do conjunto.
   */
  function gravarMapa(statePublicId: string, stagePublicId: string | null) {
    const outras = (mapa?.Entries ?? []).flatMap((entry) =>
      entry.StatePublicId !== statePublicId && entry.StagePublicId !== null
        ? [{ StatePublicId: entry.StatePublicId, StagePublicId: entry.StagePublicId }]
        : [],
    )
    return projectStatusMappingService.saveStatusMapping(project.PublicId, {
      Entries: stagePublicId
        ? [...outras, { StatePublicId: statePublicId, StagePublicId: stagePublicId }]
        : outras,
    })
  }

  /**
   * O Salvar da coluna aberta: renomeia se o nome mudou e grava o mapa se a etapa mudou —
   * **so o que mudou**, porque cada gravacao do mapa e uma versao.
   *
   * O nome vai primeiro, e e o erro mais provavel (repetido, em branco): fica no campo.
   * Se o nome gravou e o mapa nao, a mensagem diz o que ficou salvo, e o rascunho guarda
   * a etapa — o proximo Salvar tenta so ela.
   */
  async function salvar() {
    if (!colunaAberta || !rascunho || salvando || !podeSalvar) return

    const coluna = colunaAberta
    const draft = rascunho
    const renomear = mudouNome(coluna, draft)
    const religar = mudouEtapa(coluna, draft)

    if (!renomear && !religar) {
      irPara(null)
      devolverFoco(idResumo(coluna.PublicId))
      return
    }

    setSalvando(true)
    setErro(null)
    setErroNome(null)

    let renomeou = false
    try {
      if (renomear) {
        try {
          const salva = await projectStateService.renameProjectState(
            project.PublicId,
            coluna.PublicId,
            { Name: draft.nome.trim() },
          )
          trocarColuna(salva)
          // O nome que fica e o que a API devolveu (ela junta os espacos repetidos).
          setRascunho((atual) => (atual ? { ...atual, nome: salva.Name } : atual))
          renomeou = true
        } catch (failure) {
          setErroNome(describeError(failure))
          return
        }
      }

      if (religar) {
        try {
          setMapa(await gravarMapa(coluna.PublicId, draft.etapa || null))
        } catch (failure) {
          setErro(
            renomeou
              ? `O nome foi salvo, mas o que quem relatou vê não foi. ${describeError(failure)} Salve de novo para tentar só essa parte.`
              : describeError(failure),
          )
          return
        }
      }

      toast.done('Coluna salva.')
      irPara(null)
      devolverFoco(idResumo(coluna.PublicId))
    } finally {
      setSalvando(false)
    }
  }

  async function create() {
    const value = name.trim()
    if (value.length === 0 || creating) return

    setCreating(true)
    setCreateError(null)

    // Com duas ou mais ativas, a coluna nova entra antes da ultima, como na API: a que
    // encerra continua a mesma, e o que estava terminado continua terminado. Com uma so,
    // entra no fim. O que quem relatou ve nela comeca igual ao da ativa logo antes dela:
    // e a vizinha, e o mais perto do certo. O resumo mostra a escolha, e trocar e abrindo
    // a coluna.
    const ativas = (states ?? []).filter((state) => state.IsActive)
    const antesDe = ativas.length >= 2 ? ultimaAtiva : null
    const vizinha = antesDe ? (ativas[ativas.length - 2] ?? null) : ultimaAtiva
    const etapaVizinha = vizinha ? etapaDe(vizinha.PublicId) : null

    try {
      const created = await projectStateService.addProjectState(project.PublicId, { Name: value })
      // No lugar em que a API o colocou. Outro lugar aqui faria a tela discordar da
      // posicao que acabou de ser gravada.
      setStates((list) => {
        const lista = list ?? []
        const indice = antesDe
          ? lista.findIndex((state) => state.PublicId === antesDe.PublicId)
          : -1
        return indice < 0
          ? [...lista, created]
          : [...lista.slice(0, indice), created, ...lista.slice(indice)]
      })
      setName('')

      let aviso = antesDe ? `Coluna criada antes de “${antesDe.Name}”.` : ''
      if (etapaVizinha && mapa) {
        try {
          setMapa(await gravarMapa(created.PublicId, etapaVizinha))
          const rotulo = etapas?.find((etapa) => etapa.PublicId === etapaVizinha)?.Label
          if (rotulo)
            aviso = `${antesDe ? `Coluna criada antes de “${antesDe.Name}”` : 'Coluna criada'}, e nela quem relatou vê “${rotulo}”.`
        } catch (failure) {
          aviso = ''
          toast.error(describeError(failure))
        }
      }
      if (aviso) toast.done(aviso)
    } catch (failure) {
      // Nome em branco, comprido demais ou repetido pertence ao campo: ha o que
      // corrigir, e a correcao e ali.
      setCreateError(describeError(failure))
    } finally {
      setCreating(false)
    }
  }

  /**
   * Abre a pergunta de desativar ja contando os cards da coluna: e o tamanho do
   * efeito, e sem ele quem administra decidia no escuro. A contagem falhando, a
   * pergunta continua — so sem o numero.
   */
  function perguntarDesativar(state: ProjectStateViewModel) {
    setRetiring(state)
    setCardsNaColuna(null)
    projectReportService
      .listReportCounts(project.PublicId)
      .then((contagens) =>
        setCardsNaColuna(
          contagens.find((coluna) => coluna.StatePublicId === state.PublicId)?.Total ?? 0,
        ),
      )
      .catch(() => setCardsNaColuna(null))
  }

  async function setActive(state: ProjectStateViewModel, active: boolean) {
    try {
      const saved = active
        ? await projectStateService.activateProjectState(project.PublicId, state.PublicId)
        : await projectStateService.deactivateProjectState(project.PublicId, state.PublicId)

      trocarColuna(saved)
      // Desativar e reativar mudam o que as outras podem: a unica ativa, a so do time.
      revalidarColunas()
      toast.done(active ? 'Coluna de volta ao quadro.' : 'Coluna desativada.')
      // "Desativar" e "Reativar" sao o mesmo lugar do cabecalho: o foco fica nele.
      devolverFoco(idAtivo(state.PublicId))
    } catch (failure) {
      // O botao ja vem desabilitado na entrada de um tipo; a recusa aqui e a corrida
      // (alguem escolheu a coluna num tipo enquanto esta tela estava aberta), e a
      // mensagem da API diz o que fazer.
      toast.error(describeError(failure))
    }
  }

  /**
   * Exclui a coluna que nao deixou rastro. Sai da lista na hora, e o aviso traz o
   * "Desfazer": a coluna volta como estava, na mesma posicao.
   */
  async function excluir(state: ProjectStateViewModel) {
    try {
      await projectStateService.deleteProjectState(project.PublicId, state.PublicId)
      if (aberto === state.PublicId) setAberto(null)
      setStates((lista) => (lista ?? []).filter((item) => item.PublicId !== state.PublicId))
      // A que sobrou pode ter virado a unica ativa, ou a que encerra.
      revalidarColunas()
      toast.done(`Coluna “${state.Name}” excluída.`, {
        action: { label: 'Desfazer', run: () => void restaurar(state) },
      })
    } catch (failure) {
      // A recusa aqui e a corrida (um card entrou nela enquanto esta tela estava aberta),
      // e a mensagem da API diz o que fazer.
      toast.error(describeError(failure))
      revalidarColunas()
    }
  }

  async function restaurar(state: ProjectStateViewModel) {
    try {
      await projectStateService.restoreProjectState(project.PublicId, state.PublicId)
      revalidarColunas()
      toast.done(`Coluna “${state.Name}” de volta.`)
    } catch (failure) {
      toast.error(describeError(failure))
    }
  }

  /** O que a confirmacao de excluir diz: nada se perde, e o que muda em volta. */
  function descricaoDeExcluir(state: ProjectStateViewModel | null): string {
    if (!state) return ''
    if (!state.NeverUsed) {
      return 'Os cards que passaram por ela continuam com esse nome no histórico, e nada mais depende dela.'
    }
    return state.IsActive && encerra(state)
      ? 'Ela nunca recebeu card, então nada se perde, e a coluna anterior passa a encerrar o relato.'
      : 'Ela nunca recebeu card, então nada se perde.'
  }

  /**
   * Por que o "Excluir" nao aparece, numa frase. **So onde a pessoa o esperaria**: na
   * coluna desativada e na que nunca foi usada. Na ativa com cards o motivo seria so
   * barulho, porque o caminho dela e desativar.
   */
  function motivoDeNaoExcluir(state: ProjectStateViewModel, prendeTipo: boolean): ReactNode {
    if (state.CanDelete || (!state.NeverUsed && state.IsActive)) return null
    switch (state.DeleteBlockedBy) {
      case 'Cards':
        return 'Para excluir, mova antes os cards que ainda estão nela.'
      case 'TypeEntry':
        // A ativa ja diz onde trocar, na linha da entrada.
        return prendeTipo ? null : (
          <>
            É a entrada de um tipo de relato, então troque em{' '}
            <Link to="../report-types" className="text-fg underline underline-offset-4">
              Tipos de relato
            </Link>{' '}
            antes de excluir.
          </>
        )
      case 'ReopenTarget':
        return (
          <>
            Recebe o relato reaberto, então troque em{' '}
            <Link to="../cycle" className="text-fg underline underline-offset-4">
              Encerramento
            </Link>{' '}
            antes de excluir.
          </>
        )
      case 'OnlyActiveColumn':
        return 'É a única coluna ativa, e o quadro precisa de pelo menos uma.'
      case 'PublicStage':
        return 'Já teve cards e mostra uma etapa para quem relatou, então fica só desativada.'
      default:
        return null
    }
  }

  const etapasProntas = mapa !== null && etapas !== null ? etapas : null

  /** O resumo do cabecalho: o que quem relatou ve, em palavras. */
  function resumo(state: ProjectStateViewModel): string {
    if (etapasProntas === null) return ''
    const etapaId = etapaNaTela(state)
    const rotulo = etapasProntas.find((etapa) => etapa.PublicId === etapaId)?.Label
    return rotulo ? `Quem relatou vê: ${rotulo}` : 'Nada muda para quem relatou'
  }

  /** As marcas da coluna, e o caminho quando ela nao pode ser desativada. */
  function marcas(state: ProjectStateViewModel): ReactNode {
    const entram = tiposQueEntram(state)
    const prendem = state.IsActive ? tiposQuePrendem(state) : []
    const itens: ReactNode[] = []

    if (entram.length > 0) {
      itens.push(<Marca key="entrada">Entrada: {juntar(entram)}</Marca>)
    }
    if (encerra(state)) itens.push(<Marca key="encerra">Encerra o relato</Marca>)
    if (!state.IsActive) itens.push(<Marca key="desativada">Desativada</Marca>)
    // A coluna recem-criada, que ninguem usou: e o que explica o "Excluir" nela.
    if (state.NeverUsed) itens.push(<Marca key="sem-uso">Sem uso</Marca>)
    if (prendem.length > 0) {
      itens.push(
        <p
          key="porque"
          id={idEntrada(state.PublicId)}
          className="basis-full text-caption text-fg-muted leading-relaxed"
        >
          É a entrada de {juntar(prendem)}, então troque em{' '}
          <Link to="../report-types" className="text-fg underline underline-offset-4">
            Tipos de relato
          </Link>
          .
        </p>,
      )
    }
    const motivo = motivoDeNaoExcluir(state, prendem.length > 0)
    if (motivo) {
      itens.push(
        <p key="excluir" className="basis-full text-caption text-fg-muted leading-relaxed">
          {motivo}
        </p>,
      )
    }

    return itens.length > 0 ? itens : null
  }

  /** O editor da coluna aberta, ou o desenho dela fechando. */
  function editor(state: ProjectStateViewModel) {
    const comum = {
      state,
      currentStage: etapaDe(state.PublicId) ?? '',
      stages: etapasProntas,
      stagesFailed: etapasFalharam || mapaFalhou,
    }
    if (aberto === state.PublicId && rascunho) {
      return (
        <StateEditor
          {...comum}
          draft={rascunho}
          onChange={(draft) => {
            setRascunho(draft)
            if (erroNome) setErroNome(null)
          }}
          saving={salvando}
          nameError={erroNome}
          error={erro}
          autoFocus
          onSave={() => void salvar()}
          onCancel={cancelar}
        />
      )
    }
    if (fechando?.id === state.PublicId) {
      // So o desenho, para o movimento de fechar: nada aqui responde.
      return (
        <div inert>
          <StateEditor
            {...comum}
            draft={fechando.value}
            onChange={() => {}}
            saving={false}
            nameError={null}
            error={null}
            onSave={() => {}}
            onCancel={() => {}}
          />
        </div>
      )
    }
    return null
  }

  // A coluna nova aparece na previa enquanto o nome dela e escrito, no lugar onde a API vai
  // cria-la (antes da que encerra, quando o encerramento e pela ultima), realcada como a
  // aberta: sem isto, so depois de criar dava para ver onde ela ficava.
  const nomeNovo = name.trim()
  const novaNaPrevia = aberto === null && nomeNovo.length > 0
  const realcada = aberto ?? (novaNaPrevia ? NOVA_COLUNA : null)

  // A coluna realcada entra na vista do quadro de exemplo, devagar: aberta a quarta, o
  // quadro estreito so mostrava as duas primeiras, e a mudanca acontecia fora da vista.
  const quadroDaPrevia = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!realcada) return
    const coluna = quadroDaPrevia.current?.querySelector<HTMLElement>(
      `[data-column-id="${CSS.escape(realcada)}"]`,
    )
    const faixa = coluna?.parentElement
    if (!coluna || !faixa) return
    const fora = faixa.getBoundingClientRect()
    const dentro = coluna.getBoundingClientRect()
    const folga = 8
    const delta =
      dentro.left < fora.left + folga
        ? dentro.left - fora.left - folga
        : dentro.right > fora.right - folga
          ? dentro.right - fora.right + folga
          : 0
    if (Math.abs(delta) < 1) return
    const destino = faixa.scrollLeft + delta
    if (typeof faixa.scrollTo === 'function')
      faixa.scrollTo({ left: destino, behavior: semMovimento() ? 'auto' : 'smooth' })
    else faixa.scrollLeft = destino
  }, [realcada])

  // A previa: as colunas ativas na ordem, com a aberta como esta escrita agora.
  const naPrevia: MiniBoardColumn[] = (states ?? [])
    .filter((state) => state.IsActive)
    .map((state) => {
      const entram = tiposQueEntram(state)
      const etapaId = etapaNaTela(state)
      return {
        id: state.PublicId,
        name:
          aberto === state.PublicId && rascunho ? rascunho.nome.trim() || state.Name : state.Name,
        tags: [
          ...(entram.length > 0 ? [`Entrada: ${juntar(entram)}`] : []),
          ...(encerra(state) ? ['Encerra'] : []),
        ],
        publicStage:
          etapasProntas === null
            ? undefined
            : (etapasProntas.find((etapa) => etapa.PublicId === etapaId)?.Label ?? null),
      }
    })
  if (novaNaPrevia) {
    const antesDaQueEncerra = encerraNaUltima && naPrevia.length > 0
    naPrevia.splice(antesDaQueEncerra ? naPrevia.length - 1 : naPrevia.length, 0, {
      id: NOVA_COLUNA,
      name: nomeNovo,
      publicStage: null,
    })
  }

  return (
    <div className="max-w-6xl">
      {/* Quem veio do card (o "Ligar em Colunas") volta para ele por aqui. */}
      <VoltarDeOndeVeio />
      <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="font-semibold text-screen tracking-tight">Colunas</h1>
        {/* O selo diz como a lista grava: a ordem, criar e desativar valem na hora. */}
        <LiveBadge />
      </div>
      <p className="mb-2 text-body text-fg-muted">
        As colunas do quadro, na ordem em que o trabalho anda, e o que quem relatou vê em cada uma.
      </p>

      <HowItWorks className="" bodyClassName="max-w-170">
        <p>
          Clique numa coluna para abrir, uma de cada vez. O nome e o que quem relatou vê valem no
          Salvar dela; mudar a ordem (pela alça à esquerda ou pelas setas), criar e desativar valem
          na hora.
        </p>
        <p>
          “Quem relatou vê” é a etapa do andamento enquanto o relato está na coluna, e a coluna nova
          já nasce com a etapa da que vinha antes dela. As etapas, e o texto de cada uma, ficam em{' '}
          <Link to="../public-stages" className="text-fg underline underline-offset-4">
            Andamento público
          </Link>
          .
        </p>
        <p>
          A coluna em que cada relato entra se escolhe no tipo dele, em{' '}
          <Link to="../report-types" className="text-fg underline underline-offset-4">
            Tipos de relato
          </Link>
          . Sem escolha, ele entra na primeira coluna ativa. A entrada de um tipo não se desativa:
          troque a entrada lá antes.
        </p>
        <p>
          De fábrica, a última coluna ativa encerra o relato, e a coluna nova entra antes dela; em{' '}
          <Link to="../cycle#encerramento" className="text-fg underline underline-offset-4">
            Encerramento
          </Link>
          , dá para encerrar por um botão.
        </p>
        <p>
          Desativar não apaga: os cards continuam na coluna, e o nome fica no histórico. Dá para
          trazer de volta quando quiser.
        </p>
      </HowItWorks>

      <EditorWithPreview
        previewEmFolha
        className="mt-6"
        preview={
          states !== null ? (
            <section
              id="previa"
              className="scroll-mt-6 rounded-xl border border-border bg-surface-raised p-4"
            >
              <header className="mb-1 flex items-baseline justify-between gap-3">
                <h2 className="font-semibold text-fg text-lead">Prévia</h2>
                <span className="flex-none text-caption text-fg-muted">
                  {sujo ? 'ainda não salvo' : 'igual ao quadro'}
                </span>
              </header>
              {colunaAberta && !colunaAberta.IsActive ? (
                // Desativada, ela nao entra no quadro: a previa diz isso, em vez de nao realcar
                // nada.
                <ForaDaPrevia>
                  Esta coluna está desativada e não aparece no quadro até ser ativada de novo.
                </ForaDaPrevia>
              ) : (
                <p className="mb-3 text-detail text-fg-muted leading-relaxed">
                  Embaixo de cada coluna, o que quem relatou vê. O card é de exemplo.
                </p>
              )}
              {naPrevia.length > 0 ? (
                // Colunas mais largas que as do quadro de arrastar: o card e o prazo quebravam
                // em tres linhas cada. A aberta fica realcada e entra na vista (acima).
                <div ref={quadroDaPrevia}>
                  <MiniBoard
                    columns={naPrevia}
                    columnClassName="w-44"
                    highlightColumnId={realcada}
                    card={{
                      title: 'Erro ao finalizar a compra',
                      due: {
                        day: daquiA(2),
                        soonDays: regras.draft?.DueSoonDays ?? CYCLE_DEFAULTS.DueSoonDays,
                      },
                    }}
                  />
                </div>
              ) : (
                <p className="rounded-lg border border-border border-dashed px-3.5 py-5 text-center text-detail text-fg-muted">
                  Sem colunas ativas, o quadro fica vazio.
                </p>
              )}
            </section>
          ) : loading ? (
            <Skeleton className="h-72 w-full rounded-xl" />
          ) : null
        }
      >
        <section aria-labelledby={`${base}-titulo`}>
          <h2 id={`${base}-titulo`} className="mb-2 font-semibold text-lead">
            Na ordem do quadro
          </h2>

          {failed && (
            <div className="rounded-xl border border-border bg-surface-raised p-5">
              <p className="mb-3.5 text-body text-fg-muted leading-relaxed">
                Não deu para carregar as colunas deste projeto agora. A falha foi ao consultar: o
                quadro continua exatamente como estava.
              </p>
              <Button onClick={reload}>Tentar de novo</Button>
            </div>
          )}

          {loading && (
            <div className="flex flex-col gap-2">
              {['w-32', 'w-40', 'w-28'].map((width) => (
                <div
                  key={width}
                  className="flex h-16 items-center rounded-xl border border-border bg-surface-raised px-4"
                >
                  <Skeleton className={`h-3 ${width}`} />
                </div>
              ))}
            </div>
          )}

          {states !== null && states.length === 0 && (
            <p className="mb-4 rounded-xl border border-border border-dashed px-4 py-5 text-center text-detail text-fg-muted leading-relaxed">
              O quadro ainda não tem colunas. A primeira costuma ser onde o card chega para alguém
              olhar.
            </p>
          )}

          {states !== null && states.length > 0 && (
            // A ancora mora na lista, e nao num item: o Andamento público leva ate aqui, e um
            // item controlado pela tela nao abre pelo endereco.
            <ul id="colunas-no-andamento" className="mb-4 flex scroll-mt-6 flex-col gap-2">
              {states.map((state, index) => {
                const estaAberta = aberto === state.PublicId
                const prendem = state.IsActive ? tiposQuePrendem(state) : []
                return (
                  <SortableListItem
                    key={state.PublicId}
                    accordion={ACORDEAO}
                    summaryId={idResumo(state.PublicId)}
                    open={estaAberta}
                    onRequestToggle={() => pedirTroca(estaAberta ? null : state.PublicId)}
                    name={
                      <>
                        {/* O resumo e o botao de abrir: quem ouve escuta "Editar A fazer",
                            como no botao que existia antes. */}
                        <span className="sr-only">Editar </span>
                        <span>
                          {estaAberta && rascunho ? rascunho.nome.trim() || state.Name : state.Name}
                        </span>
                      </>
                    }
                    summary={resumo(state)}
                    inactive={!state.IsActive}
                    unsaved={estaAberta && sujo}
                    order={ordem.itemProps(index, state.Name)}
                    tags={marcas(state)}
                    bodyClassName="p-3.5"
                    actions={
                      <>
                        {state.CanDelete && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Excluir ${state.Name}`}
                            onClick={() => setExcluindo(state)}
                          >
                            Excluir
                          </Button>
                        )}
                        {state.IsActive ? (
                          <Button
                            id={idAtivo(state.PublicId)}
                            size="sm"
                            variant="ghost"
                            aria-label={`Desativar ${state.Name}`}
                            // A entrada de um tipo: o caminho esta escrito embaixo do nome,
                            // em vez de um botao que so recusa.
                            disabled={prendem.length > 0}
                            aria-describedby={
                              prendem.length > 0 ? idEntrada(state.PublicId) : undefined
                            }
                            onClick={() => perguntarDesativar(state)}
                          >
                            Desativar
                          </Button>
                        ) : (
                          <Button
                            id={idAtivo(state.PublicId)}
                            size="sm"
                            variant="ghost"
                            aria-label={`Reativar ${state.Name}`}
                            onClick={() => void setActive(state, true)}
                          >
                            Reativar
                          </Button>
                        )}
                      </>
                    }
                  >
                    {editor(state)}
                  </SortableListItem>
                )
              })}
            </ul>
          )}

          {states !== null && (
            <div className="flex items-end gap-2">
              <TextField
                id="nova-coluna"
                className="min-w-0 flex-1"
                label="Nova coluna"
                value={name}
                onChange={(value) => {
                  setName(value)
                  if (createError) setCreateError(null)
                }}
                placeholder="Ex.: Em revisão"
                error={createError}
                maxLength={MAX_STATE_NAME_LENGTH}
                disabled={creating}
                onSubmit={create}
              />
              <Button
                variant="primary"
                disabled={name.trim().length === 0 || creating}
                onClick={create}
              >
                Criar coluna
              </Button>
            </div>
          )}
        </section>

        <BoardRules regras={regras} />
      </EditorWithPreview>

      <ConfirmDialog
        open={retiring !== null}
        onOpenChange={(open) => {
          if (!open) setRetiring(null)
        }}
        title={retiring ? `Desativar “${retiring.Name}”` : 'Desativar coluna'}
        description={
          retiring && cardsNaColuna !== null && cardsNaColuna > 0
            ? `“${retiring.Name}” tem ${cardsNaColuna === 1 ? '1 card' : `${cardsNaColuna} cards`}. ${cardsNaColuna === 1 ? 'Ele continua' : 'Eles continuam'} nela, numa coluna marcada como desativada, até alguém arrastá-${cardsNaColuna === 1 ? 'lo' : 'los'}. Cards novos não entram mais nela, e nada é apagado: dá para trazer a coluna de volta quando quiser.`
            : 'Ela sai do quadro e deixa de receber card novo, mas não é apagada: o nome continua no histórico dos cards que já passaram por ela. Dá para trazer de volta quando quiser.'
        }
        confirmLabel="Desativar"
        onConfirm={() => (retiring ? setActive(retiring, false) : undefined)}
      />

      <ConfirmDialog
        open={excluindo !== null}
        onOpenChange={(open) => {
          if (!open) setExcluindo(null)
        }}
        title={excluindo ? `Excluir “${excluindo.Name}”` : 'Excluir coluna'}
        description={descricaoDeExcluir(excluindo)}
        confirmLabel="Excluir"
        tone="warn"
        onConfirm={() => (excluindo ? excluir(excluindo) : undefined)}
      />

      <ConfirmDialog
        open={troca !== null}
        onOpenChange={(open) => {
          if (!open) setTroca(null)
        }}
        title={`Descartar o que mudou em “${colunaAberta?.Name ?? 'coluna'}”?`}
        description="As mudanças desta coluna ainda não foram salvas e vão se perder. Para guardar, volte e clique em Salvar."
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        primary="cancel"
        onConfirm={confirmarTroca}
      />

      {/* Uma pergunta so ao sair, para a coluna aberta e para as regras: o roteador
          aceita um bloqueio de cada vez. */}
      <LeaveGuard when={sujo || regras.dirty} canSave={!sujo || podeSalvar} />
    </div>
  )
}

/** Uma marca da coluna, por extenso: "Entrada: Defeito", "Encerra o relato". */
function Marca({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-border px-1.5 py-0.5 text-caption text-fg-muted">
      {children}
    </span>
  )
}

/** "Defeito", "Defeito e Melhoria", "Defeito, Melhoria e Dúvida". */
function juntar(nomes: string[]): string {
  if (nomes.length <= 1) return nomes.join('')
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`
}

/** O dia daqui a `dias`, como o prazo do card o guarda (`2026-10-12`), no fuso de quem ve. */
function daquiA(dias: number): string {
  const dia = new Date()
  dia.setDate(dia.getDate() + dias)
  const mes = String(dia.getMonth() + 1).padStart(2, '0')
  return `${dia.getFullYear()}-${mes}-${String(dia.getDate()).padStart(2, '0')}`
}
