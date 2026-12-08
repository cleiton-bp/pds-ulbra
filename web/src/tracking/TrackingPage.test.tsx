// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  PublicAttachmentViewModel,
  PublicClosureViewModel,
  PublicReportViewModel,
  PublicStageViewModel,
} from '@/contracts'
import { TrackingPage } from '@/tracking/TrackingPage'

/**
 * O QUE ESTES TESTES TRAVAM, E POR QUE.
 *
 * **Recusado e falhou nao podem virar a mesma tela.** 404 e resposta definitiva —
 * este link nao abre nada, e oferecer "tentar de novo" manda a pessoa repetir o
 * que nunca vai mudar. Rede fora e o oposto: o relato dela esta registrado, e
 * tentar de novo e o que resolve. Tratar os dois igual passa em qualquer teste de
 * caminho feliz, e so aparece para quem estiver com problema.
 *
 * **Link pela metade nao vai a rede.** A resposta seria a mesma recusa, e a
 * asserticao aqui e sobre o servico **nao** ter sido chamado.
 *
 * **Projeto sem jornada continua nao prometendo andamento.** A jornada vazia e um
 * caso real — o cliente que nunca configurou —, e ali a frase volta a ser "nao ha
 * andamento" em vez de uma promessa de movimento que nao vai acontecer.
 *
 * **O que ja passou vem das datas, e nao da posicao.** Este e o erro facil de
 * cometer e impossivel de ver: pintar como percorrido tudo que esta antes do passo
 * atual parece certo e mente sempre que o relato pula uma etapa — o que acontece
 * quando o estado interno dele aponta direto para o meio da jornada.
 */

const dublê = vi.hoisted(() => ({
  abrir: vi.fn(),
  confirmar: vi.fn(),
  reabrir: vi.fn(),
  responder: vi.fn(),
  abrirPorCodigo: vi.fn(),
  anexos: vi.fn(),
  anexosPorCodigo: vi.fn(),
  midia: vi.fn(),
  acompanhar: vi.fn(),
  pararDeAcompanhar: vi.fn(),
}))

vi.mock('@/data/publicIndex', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data/publicIndex')>()

  return {
    ...real,
    reportService: {
      openReportTracking: dublê.abrir,
      confirmReport: dublê.confirmar,
      reopenReport: dublê.reabrir,
      replyToReport: dublê.responder,
      openByReporterCode: dublê.abrirPorCodigo,
    },
    // O acompanhamento ao vivo falso: o teste manda o relato novo como o servidor mandaria.
    liveTrackingService: { watch: dublê.acompanhar },
    // Sem isto a pagina buscaria os anexos de verdade, pela rede, em todo teste.
    publicMediaService: {
      listTrackingAttachments: dublê.anexos,
      listAttachmentsByReporterCode: dublê.anexosPorCodigo,
      loadTrackingMediaSettings: dublê.midia,
    },
  }
})

const relato: PublicReportViewModel = {
  TrackingCode: '7K2M-9QXP-4TRV',
  TypeName: 'Defeito',
  Answers: null,
  Title: null,
  Text: 'O botão de finalizar compra não responde.\nTentei duas vezes.',
  CreatedAt: '2026-09-12T13:24:00.000Z',
  // Sem jornada: e o projeto que nao configurou nenhuma, e continua sendo o caso
  // em que a pagina nao pode prometer movimento.
  Journey: [],
  // Aberto. O relato encerrado e o caso proprio, e tem teste proprio.
  Closure: null,
  // Sem conversa e sem pergunta aberta: a bola esta com a equipe.
  Conversation: [],
  InfoRequest: null,
  CanReply: false,
  // Nunca reaberto. A reabertura tem bloco proprio, e testes proprios.
  Reopenings: [],
  TrackingIntro: 'Este é o registro do que você enviou.',
  ReporterFirstName: null,
  ProjectName: null,
}

function passo(
  label: string,
  reachedAt: string | null,
  isCurrent = false,
  nextStep: string | null = null,
  replyReceived = false,
): PublicStageViewModel {
  return {
    Label: label,
    Description: `O que acontece em ${label}.`,
    NextStep: nextStep,
    ReachedAt: reachedAt,
    ReplyReceived: replyReceived,
    IsCurrent: isCurrent,
  }
}

/**
 * Um encerramento, com as acoes que a API calcula.
 *
 * **`Actions` nao e a configuracao do projeto**, e por isso o padrao daqui e
 * "pode tudo": e o que a API responde para um relato encerrado, num projeto que
 * permite reabrir, com a nota ligada. Cada teste sobrescreve o que for o assunto
 * dele.
 */
function fechamento(extra: Partial<PublicClosureViewModel> = {}): PublicClosureViewModel {
  return {
    Outcome: 'Done',
    Reason: 'Corrigido na versão desta semana.',
    ClosedAt: '2026-09-20T10:00:00.000Z',
    ConfirmedAt: null,
    Satisfaction: null,
    SatisfactionDeclined: false,
    Actions: {
      CanConfirm: true,
      CanReopen: true,
      AsksSatisfaction: true,
      SatisfactionStyle: 'Stars',
      SatisfactionRequired: false,
      ReopenRequiresComment: true,
    },
    ...extra,
  }
}

function abrirEm(endereco: string): void {
  window.history.replaceState({}, '', endereco)
}

afterEach(cleanup)

beforeEach(() => {
  for (const mock of Object.values(dublê)) mock.mockReset()
  dublê.acompanhar.mockReturnValue({ stop: dublê.pararDeAcompanhar })
  dublê.anexos.mockResolvedValue([])
  dublê.anexosPorCodigo.mockResolvedValue([])
  // Padrao: o projeto nao aceita anexo na resposta. Os testes que precisam ligam.
  dublê.midia.mockResolvedValue({
    IsEnabled: false,
    AllowsScreenCapture: false,
    AllowsOnInfoRequest: false,
    AllowsOnReopen: false,
    Kinds: [],
  })
})

describe('a pagina publica de acompanhamento', () => {
  it('mostra o protocolo, o tipo e o texto de quem relatou', async () => {
    dublê.abrir.mockResolvedValue(relato)
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText('7K2M-9QXP-4TRV')).toBeTruthy()
    expect(screen.getByText('Defeito')).toBeTruthy()
    expect(screen.getByText(/O botão de finalizar compra não responde/)).toBeTruthy()
    expect(dublê.abrir).toHaveBeenCalledWith({
      TrackingCode: '7K2M-9QXP-4TRV',
      Token: 'tok-secreto',
    })
  })

  it('o que a pessoa enviou fica recolhido, e abre ao clicar, com o protocolo sempre à vista', async () => {
    dublê.abrir.mockResolvedValue(relato)
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    const botao = await screen.findByRole('button', { name: 'Ver o que você enviou' })
    expect(botao.getAttribute('aria-expanded')).toBe('false')
    const bloco = document.getElementById(botao.getAttribute('aria-controls') ?? '')
    // Fechado, continua na página para a animação existir, mas fora do foco e do leitor.
    expect(bloco?.hasAttribute('inert')).toBe(true)
    expect(screen.getByText('7K2M-9QXP-4TRV')).toBeTruthy()

    fireEvent.click(botao)

    const aberto = screen.getByRole('button', { name: 'Esconder o que você enviou' })
    expect(aberto.getAttribute('aria-expanded')).toBe('true')
    expect(bloco?.hasAttribute('inert')).toBe(false)
    expect(within(bloco as HTMLElement).getByText('Defeito')).toBeTruthy()
  })

  it('mostra o titulo que a pessoa escreveu, quando escreveu, acima do texto', async () => {
    dublê.abrir.mockResolvedValue({ ...relato, Title: 'Finalizar compra travado' })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText('Finalizar compra travado')).toBeTruthy()
    expect(screen.getByText(/O botão de finalizar compra não responde/)).toBeTruthy()
  })

  it('sem titulo, a pagina mostra so o texto, sem lugar vazio', async () => {
    dublê.abrir.mockResolvedValue(relato)
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    const { container } = render(<TrackingPage />)

    await screen.findByText('7K2M-9QXP-4TRV')
    expect(container.querySelectorAll('p.font-semibold.text-lead')).toHaveLength(0)
  })

  it('sem jornada configurada, nao promete andamento', async () => {
    dublê.abrir.mockResolvedValue(relato)
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    const { container } = render(<TrackingPage />)
    await screen.findByText('7K2M-9QXP-4TRV')

    const texto = container.textContent ?? ''

    expect(texto).toMatch(/Ainda não há andamento/)
    // Nada de prometer movimento para um projeto que nao configurou jornada.
    expect(texto).not.toMatch(/se atualiza sozinha|será avisado|avisaremos/i)
  })

  it('desenha a jornada e marca onde o relato está', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z'),
        passo('Em análise', '2026-09-13T09:00:00.000Z', true, 'A equipe decide o que fazer.'),
        passo('Concluído', null),
      ],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText('Em análise')).toBeTruthy()
    expect(screen.getByLabelText('Passo atual')).toBeTruthy()
    expect(screen.getAllByLabelText('Já passou por aqui')).toHaveLength(1)
    expect(screen.getAllByLabelText('Ainda não chegou aqui')).toHaveLength(1)
  })

  it('com jornada, promete o que faz: acompanha ao vivo enquanto a tela está aberta', async () => {
    // A frase so pode prometer movimento porque a tela se inscreve para receber o
    // relato atualizado. Ela nao busca de novo sozinha: cada leitura grava um evento de
    // visualizacao, e a pagina registraria leituras que ninguem fez.
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [passo('Recebido', '2026-09-12T13:24:00.000Z', true), passo('Concluído', null)],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)
    await screen.findByText('Recebido')

    expect(screen.getByText(/Enquanto esta tela estiver aberta, ela mostra na hora/)).toBeTruthy()
    // A inscricao leva a mesma credencial que abriu o relato, e so ela.
    expect(dublê.acompanhar).toHaveBeenCalledTimes(1)
    expect(dublê.acompanhar.mock.calls[0]?.[0]).toEqual({
      TrackingCode: '7K2M-9QXP-4TRV',
      Token: 'tok-secreto',
    })
  })

  it('ao vivo: o relato que chega do servidor faz a linha andar, sem buscar de novo', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [passo('Recebido', '2026-09-12T13:24:00.000Z', true), passo('Em análise', null)],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    const { unmount } = render(<TrackingPage />)
    await screen.findByText('Recebido')
    const receber = dublê.acompanhar.mock.calls[0]?.[1] as (novo: PublicReportViewModel) => void

    act(() =>
      receber({
        ...relato,
        Journey: [
          passo('Recebido', '2026-09-12T13:24:00.000Z'),
          passo('Em análise', '2026-09-13T09:00:00.000Z', true),
        ],
      }),
    )

    // A etapa nova ja esta marcada, e quem usa leitor de tela ouve a mudanca.
    expect(screen.getAllByLabelText('Já passou por aqui')).toHaveLength(1)
    expect(screen.getByText('O andamento mudou para Em análise')).toBeTruthy()
    // Nenhuma leitura a mais: a tela so recebeu.
    expect(dublê.abrir).toHaveBeenCalledTimes(1)

    // Saiu da tela, parou de acompanhar.
    unmount()
    expect(dublê.pararDeAcompanhar).toHaveBeenCalledTimes(1)
  })

  // Um passo vazio antes do atual parecia algo ainda por acontecer: quem relatou ficava em
  // duvida. O pulado sai preenchido como os outros, so que sem data.
  it('passo pulado antes do atual aparece percorrido, mas sem data', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z'),
        // Pulado: o estado interno apontava direto para o passo seguinte.
        passo('Em análise', null),
        passo('Em desenvolvimento', '2026-09-13T09:00:00.000Z', true),
        passo('Concluído', null),
      ],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)
    await screen.findByText('Em desenvolvimento')

    // O "Recebido" e o pulado "Em análise"; so o "Concluído", depois do atual, falta.
    expect(screen.getAllByLabelText('Já passou por aqui')).toHaveLength(2)
    expect(screen.getAllByLabelText('Ainda não chegou aqui')).toHaveLength(1)
    // A data continua so de quando o relato chegou de verdade: o pulado fica sem ela.
    const pulado = screen.getByText('Em análise').closest('li') as HTMLElement
    expect(pulado.querySelector('.tabular-nums')).toBeNull()
  })

  it('o que vem depois aparece só no passo atual', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z', false, 'Alguém vai analisar em breve.'),
        passo('Em análise', '2026-09-13T09:00:00.000Z', true, 'A equipe decide o que fazer.'),
      ],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText('A equipe decide o que fazer.')).toBeTruthy()
    // No passo que já passou, o "depois" já aconteceu: repeti-lo é ruído.
    expect(screen.queryByText('Alguém vai analisar em breve.')).toBeNull()
  })

  it('quem já respondeu na etapa que esperava por ela lê que a resposta chegou, e não que é a vez dela', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Em atendimento', '2026-09-12T13:24:00.000Z'),
        passo(
          'Esperando você',
          '2026-09-13T09:00:00.000Z',
          true,
          'Assim que você responder, o atendimento continua de onde parou.',
          true,
        ),
      ],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(
      await screen.findByText('Sua resposta chegou à equipe, que continua de onde parou.'),
    ).toBeTruthy()
    expect(screen.queryByText('O que acontece em Esperando você.')).toBeNull()
    expect(
      screen.queryByText('Assim que você responder, o atendimento continua de onde parou.'),
    ).toBeNull()
  })

  it('o relato encerrado mostra o desfecho e, maior que ele, o motivo', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z'),
        passo('Concluído', '2026-09-20T10:00:00.000Z', true),
      ],
      Closure: fechamento({
        Outcome: 'WontDo',
        Reason: 'O comportamento é o esperado: o botão só libera depois do frete.',
      }),
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    // **O motivo e o que responde a pergunta de quem abriu a pagina.** O desfecho
    // sozinho e a recusa sem explicacao que este produto existe para nao repetir,
    // entao ele e etiqueta e o texto e corpo.
    expect(await screen.findByText(/O comportamento é o esperado/)).toBeTruthy()
    expect(screen.getByText('Não será feito')).toBeTruthy()
    expect(screen.getByText('Como terminou')).toBeTruthy()
  })

  // A pagina publicada antes da API nova, ou a API desfeita pela migracao: a resposta
  // chega sem a lista de reaberturas. Quem so queria confirmar ou responder nao pode
  // ficar com a pagina em branco por isso.
  it('resposta sem a lista de reaberturas abre a página mesmo assim', async () => {
    dublê.abrir.mockResolvedValue({ ...relato, Reopenings: undefined })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText(/O botão de finalizar compra/)).toBeTruthy()
    expect(screen.queryByText('Você reabriu este relato')).toBeNull()
  })

  it('o relato aberto não mostra encerramento nenhum', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [passo('Recebido', '2026-09-12T13:24:00.000Z', true), passo('Concluído', null)],
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    const { container } = render(<TrackingPage />)
    await screen.findByText('Recebido')

    // Estar na etapa terminal **nao** e estar encerrado, e e essa diferenca que o
    // bloco de fechamento existe para mostrar: ele so aparece quando ha fechamento.
    expect(container.textContent ?? '').not.toMatch(/Como terminou/)
  })

  it('com o link pela metade, recusa sem ir a rede', async () => {
    // Sem o fragmento: o endereco copiado sem o fim, que e o caso comum.
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV')

    render(<TrackingPage />)

    expect(await screen.findByText(/Este link não abre nenhum relato/)).toBeTruthy()
    expect(dublê.abrir).not.toHaveBeenCalled()
  })

  it('404 nao oferece tentar de novo: repetir nao muda a resposta', async () => {
    const { PanelError } = await import('@/data/publicIndex')
    dublê.abrir.mockRejectedValue(new PanelError('Este link nao abre nenhum relato.', 404))
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-errado')

    render(<TrackingPage />)

    expect(await screen.findByText(/Este link não abre nenhum relato/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  })

  it('falha de rede oferece tentar de novo, e diz que o relato segue registrado', async () => {
    const { PanelError } = await import('@/data/publicIndex')
    dublê.abrir.mockRejectedValue(new PanelError('Falha de rede ao abrir o relato.', 0))
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(screen.getByText(/continua registrado/)).toBeTruthy()
  })

  it('tentar de novo chama a rota outra vez', async () => {
    const { PanelError } = await import('@/data/publicIndex')
    dublê.abrir.mockRejectedValueOnce(new PanelError('Falha de rede.', 0))
    dublê.abrir.mockResolvedValueOnce(relato)
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)
    const botao = await screen.findByRole('button', { name: 'Tentar de novo' })
    botao.click()

    await waitFor(() => expect(screen.getByText('7K2M-9QXP-4TRV')).toBeTruthy())
    expect(dublê.abrir).toHaveBeenCalledTimes(2)
  })
})

/**
 * A VEZ DE QUEM RELATOU.
 *
 * **E o bloco que fecha a metafora**, e o que mais tem como apodrecer em silencio:
 * a nota tem **tres** estados — respondeu, recusou, nao respondeu — e todo atalho
 * natural junta dois deles. Recusa como nota zero, recusa como ausencia, ausencia
 * como recusa: qualquer um passa em teste de caminho feliz e produz um relatorio
 * que parece preciso e nao e.
 *
 * **O que a tela pode vem da API**, em `Actions`, ja cruzado com o estado do
 * relato. Nenhum teste aqui deduz "pode reabrir" da configuracao — eles dizem o
 * que a API responde, que e exatamente o contrato.
 */
describe('a resposta de quem relatou', () => {
  function encerrado(extra: Partial<PublicClosureViewModel> = {}) {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z'),
        passo('Concluído', '2026-09-20T10:00:00.000Z', true),
      ],
      Closure: fechamento(extra),
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')
  }

  it('pergunta antes de oferecer as duas saídas', async () => {
    encerrado()
    render(<TrackingPage />)

    // A pergunta diz o que está sendo decidido; dois botões soltos fariam a pessoa
    // escolher entre dois rótulos.
    expect(await screen.findByText('E para você, isso resolveu?')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sim, resolveu' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Não, ainda não' })).toBeTruthy()
  })

  it('sem nota a pedir, confirmar é um clique só', async () => {
    encerrado({ Actions: { ...fechamento().Actions, AsksSatisfaction: false } })
    dublê.confirmar.mockResolvedValue({ ...relato, Closure: null })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))

    await waitFor(() =>
      expect(dublê.confirmar).toHaveBeenCalledWith({
        TrackingCode: '7K2M-9QXP-4TRV',
        Token: 'tok-secreto',
        Satisfaction: null,
        SatisfactionDeclined: false,
      }),
    )
  })

  it('com nota a pedir, a escala aparece e o número escolhido viaja', async () => {
    encerrado()
    dublê.confirmar.mockResolvedValue({ ...relato, Closure: null })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Nota 4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() =>
      expect(dublê.confirmar).toHaveBeenCalledWith(
        expect.objectContaining({ Satisfaction: 4, SatisfactionDeclined: false }),
      ),
    )
  })

  // A API devolve o fechamento ja confirmado, e ele continua sendo o da tela. A
  // escala ficaria embaixo, pedindo uma nota que a API ja recusa — e o segundo
  // clique voltaria com erro.
  it('confirmado com nota, a escala sai e fica o que ela respondeu', async () => {
    encerrado()
    dublê.confirmar.mockResolvedValue({
      ...relato,
      Closure: fechamento({
        ConfirmedAt: '2026-09-21T09:00:00.000Z',
        Satisfaction: 4,
        Actions: { ...fechamento().Actions, CanConfirm: false, CanReopen: false },
      }),
    })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Nota 4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    expect(await screen.findByText(/Sua nota: 4 de 5/)).toBeTruthy()
    expect(screen.queryByText('Como foi o atendimento do seu relato?')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull()
  })

  it('recusar apaga a nota escolhida, e não vira nota zero', async () => {
    encerrado()
    dublê.confirmar.mockResolvedValue({ ...relato, Closure: null })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Nota 2' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Prefiro não responder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    // **O ponto do teste.** Mandar os dois juntos a API recusa — e a recusa
    // chegaria depois de a pessoa já ter respondido. E `Satisfaction: 0` seria pior
    // ainda: viraria a pior avaliação do relatório.
    await waitFor(() =>
      expect(dublê.confirmar).toHaveBeenCalledWith(
        expect.objectContaining({ Satisfaction: null, SatisfactionDeclined: true }),
      ),
    )
  })

  it('e escolher a nota depois de recusar desmarca a recusa', async () => {
    // **O caminho inverso, que é o que se esquece de testar.** A pessoa marca
    // "prefiro não responder", muda de ideia e clica numa estrela: sem limpar a
    // recusa, a tela manda os dois e a API recusa — depois de ela já ter
    // respondido duas vezes.
    encerrado()
    dublê.confirmar.mockResolvedValue({ ...relato, Closure: null })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Prefiro não responder' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Nota 5' }))

    // A caixa desmarca **na tela**, e não só no corpo da requisição: a pessoa
    // precisa ver que a escolha dela substituiu a recusa.
    expect(
      (screen.getByRole('checkbox', { name: 'Prefiro não responder' }) as HTMLInputElement).checked,
    ).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() =>
      expect(dublê.confirmar).toHaveBeenCalledWith(
        expect.objectContaining({ Satisfaction: 5, SatisfactionDeclined: false }),
      ),
    )
  })

  it('nota obrigatória trava o envio, e “prefiro não responder” destrava', async () => {
    encerrado({ Actions: { ...fechamento().Actions, SatisfactionRequired: true } })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))
    expect(screen.getByRole('button', { name: 'Enviar' }).hasAttribute('disabled')).toBe(true)
    // O asterisco vermelho na pergunta, e a palavra para o leitor de tela.
    const pergunta = screen.getByText(/Como foi o atendimento do seu relato\?/)
    expect(pergunta.textContent).toContain('*')
    expect(pergunta.textContent).toContain('(obrigatória)')

    // A saída existe mesmo sendo obrigatória: sem ela, obrigar vira clique sem
    // pensar e a média passa a medir o clique.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Prefiro não responder' }))
    expect(screen.getByRole('button', { name: 'Enviar' }).hasAttribute('disabled')).toBe(false)
  })

  it('reabrir sem contar o que houve não age, quando o projeto pede', async () => {
    encerrado()
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Não, ainda não' }))

    const reabrir = screen.getByRole('button', { name: 'Reabrir o relato' })
    expect(reabrir.hasAttribute('disabled')).toBe(true)
    // Pedido pelo projeto: o motivo leva o asterisco e e um campo obrigatorio.
    const motivo = screen.getByRole('textbox', { name: /O que ainda está acontecendo/ })
    expect(motivo.hasAttribute('required')).toBe(true)
    expect(document.querySelector('label[for="motivo-da-reabertura"]')?.textContent).toContain('*')

    fireEvent.change(screen.getByRole('textbox', { name: /O que ainda está acontecendo/ }), {
      target: { value: '  ' },
    })
    // Só espaço continua sendo nada escrito.
    expect(screen.getByRole('button', { name: 'Reabrir o relato' }).hasAttribute('disabled')).toBe(
      true,
    )
  })

  it('com o texto, reabrir manda o motivo e a tela passa a mostrar o que voltou', async () => {
    encerrado()
    dublê.reabrir.mockResolvedValue({
      ...relato,
      Journey: [passo('Recebido', '2026-09-12T13:24:00.000Z', true), passo('Concluído', null)],
      // Reaberto: o fechamento antigo continua guardado, mas não é mais o fim de nada.
      Closure: null,
    })
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Não, ainda não' }))
    fireEvent.change(screen.getByRole('textbox', { name: /O que ainda está acontecendo/ }), {
      target: { value: 'Voltou a travar depois da atualização.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir o relato' }))

    await waitFor(() =>
      expect(dublê.reabrir).toHaveBeenCalledWith({
        TrackingCode: '7K2M-9QXP-4TRV',
        Token: 'tok-secreto',
        Comment: 'Voltou a travar depois da atualização.',
      }),
    )

    // **A tela mostra o que ficou gravado**, e não o que ela mandou: a resposta da
    // API vira o relato, e o bloco do encerramento some porque não há mais fim.
    await waitFor(() => expect(screen.queryByText('Como terminou')).toBeNull())
  })

  // **O retorno é de quem relatou, por qualquer porta.** Quem volta pela lista pessoal
  // é a mesma pessoa do link; sem isto, o relato terminava sem a nota dela.
  it('aberto pela lista pessoal, a nota vai com o código pessoal, e não com o link', async () => {
    dublê.abrirPorCodigo.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z'),
        passo('Concluído', '2026-09-20T10:00:00.000Z', true),
      ],
      Closure: fechamento(),
    })
    dublê.confirmar.mockResolvedValue({ ...relato, Closure: null })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV&k=pk_DEMO#p=H7QK-3M2X-P9WD')
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Nota 5' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() =>
      expect(dublê.confirmar).toHaveBeenCalledWith({
        TrackingCode: '7K2M-9QXP-4TRV',
        Key: 'pk_DEMO',
        ReporterCode: 'H7QK-3M2X-P9WD',
        Satisfaction: 5,
        SatisfactionDeclined: false,
      }),
    )
  })

  it('aberto pela lista pessoal, reabrir também vai com o código pessoal', async () => {
    dublê.abrirPorCodigo.mockResolvedValue({
      ...relato,
      Journey: [
        passo('Recebido', '2026-09-12T13:24:00.000Z'),
        passo('Concluído', '2026-09-20T10:00:00.000Z', true),
      ],
      Closure: fechamento(),
    })
    dublê.reabrir.mockResolvedValue({ ...relato, Closure: null })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV&k=pk_DEMO#p=H7QK-3M2X-P9WD')
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Não, ainda não' }))
    fireEvent.change(screen.getByRole('textbox', { name: /O que ainda está acontecendo/ }), {
      target: { value: 'Ainda trava no celular.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir o relato' }))

    await waitFor(() =>
      expect(dublê.reabrir).toHaveBeenCalledWith({
        TrackingCode: '7K2M-9QXP-4TRV',
        Key: 'pk_DEMO',
        ReporterCode: 'H7QK-3M2X-P9WD',
        Comment: 'Ainda trava no celular.',
      }),
    )
  })

  it('projeto que não deixa reabrir não oferece a saída', async () => {
    encerrado({ Actions: { ...fechamento().Actions, CanReopen: false } })
    render(<TrackingPage />)

    expect(await screen.findByRole('button', { name: 'Sim, resolveu' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Não, ainda não' })).toBeNull()
  })

  it('quem já respondeu vê o que respondeu, e não os botões de novo', async () => {
    encerrado({
      ConfirmedAt: '2026-09-21T09:00:00.000Z',
      Satisfaction: 5,
      Actions: { ...fechamento().Actions, CanConfirm: false, CanReopen: false },
    })
    render(<TrackingPage />)

    expect(await screen.findByText(/Você confirmou que isso resolveu/)).toBeTruthy()
    expect(screen.getByText(/Sua nota: 5 de 5/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sim, resolveu' })).toBeNull()
  })

  it('quem recusou a nota aparece diferente de quem não respondeu', async () => {
    encerrado({
      ConfirmedAt: '2026-09-21T09:00:00.000Z',
      SatisfactionDeclined: true,
      Actions: { ...fechamento().Actions, CanConfirm: false, CanReopen: false },
    })
    render(<TrackingPage />)

    // Os três estados precisam ser distinguíveis na tela, senão ninguém repara que
    // eles também precisam ser distinguíveis na contagem.
    expect(await screen.findByText(/Você preferiu não dar uma nota/)).toBeTruthy()
  })

  it('falha ao responder não derruba o relato da tela', async () => {
    const { PanelError } = await import('@/data/publicIndex')
    encerrado({ Actions: { ...fechamento().Actions, AsksSatisfaction: false } })
    dublê.confirmar.mockRejectedValue(new PanelError('Falha de rede ao enviar a sua resposta.', 0))
    render(<TrackingPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }))

    // Rede caida nao repete a frase tecnica que veio da camada de dados: diz o que
    // conferir, e que nada se perdeu — o que e verdade aqui, porque o botao continua
    // na tela para tentar de novo.
    expect(
      await screen.findByText(
        'Sem conexão com o servidor agora. Confira a internet e tente de novo, porque nada se perdeu.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/Falha de rede/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Sim, resolveu' })).toBeTruthy()
    // O que falhou foi a resposta dela, e não a página: o relato continua ali.
    expect(screen.getByText('7K2M-9QXP-4TRV')).toBeTruthy()
  })
})

/**
 * A CONVERSA, E DE QUEM E A VEZ.
 *
 * **"Volta para o relator" sao dois casos, e nao um.** Precisar de contexto e
 * recusar de fato sao decisoes opostas — e chegando iguais do outro lado, a pessoa
 * entende que acabou e para de responder. O relato morre por ruido, que e o
 * problema que este produto existe para resolver. Por isso o pedido tem bloco
 * proprio, com cara de pergunta.
 *
 * **O aviso do prazo mora aqui porque nao ha para onde manda-lo.** Sem canal de
 * comunicacao, esta pagina e o unico lugar onde a pessoa descobre qualquer coisa.
 * E ele precisa dizer que encerrado assim continua reabrivel — senao vira ameaca.
 */
describe('a conversa sobre o relato', () => {
  function fala(publicId: string, doRelator: boolean, body: string) {
    return {
      PublicId: publicId,
      FromReporter: doRelator,
      Body: body,
      CreatedAt: '2026-09-18T12:00:00.000Z',
    }
  }

  it('sem conversa e sem pergunta, não há bloco nenhum', async () => {
    dublê.abrir.mockResolvedValue({ ...relato })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    const { container } = render(<TrackingPage />)
    await screen.findByText('7K2M-9QXP-4TRV')

    // Uma seção vazia dizendo "ninguém falou nada" ocupa a tela para não dizer nada.
    expect(container.textContent ?? '').not.toMatch(/Conversa sobre o seu relato/)
  })

  it('a pergunta aberta diz de quem é a vez, e até quando', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Conversation: [fala('m-1', false, 'Em qual navegador isso aconteceu?')],
      InfoRequest: {
        AskedAt: '2026-09-18T12:00:00.000Z',
        CloseAt: '2026-10-02T12:00:00.000Z',
        IsWarning: false,
      },
      CanReply: true,
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText('A equipe espera a sua resposta')).toBeTruthy()
    expect(screen.getByText(/Em qual navegador isso aconteceu/)).toBeTruthy()
    // **Não é ameaça.** Sem esta frase, quem não conseguiu responder a tempo acha
    // que perdeu o assunto — e o produto existe justamente para quem foi esquecido.
    expect(screen.getByText(/poderá reabrir por esta página depois/)).toBeTruthy()
  })

  it('e o bloco muda de tom quando o primeiro prazo passa', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Conversation: [fala('m-1', false, 'Consegue mandar um print?')],
      InfoRequest: {
        AskedAt: '2026-09-01T12:00:00.000Z',
        CloseAt: '2026-09-22T12:00:00.000Z',
        IsWarning: true,
      },
      CanReply: true,
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    // O aviso é esta frase, e não um envio: sem canal de comunicação, a página é o
    // único lugar onde a pessoa descobre qualquer coisa.
    expect(
      await screen.findByText(/Sem a sua resposta, este relato será encerrado em/),
    ).toBeTruthy()
  })

  it('responder manda o texto e a tela passa a mostrar o que ficou gravado', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Conversation: [fala('m-1', false, 'Em qual navegador?')],
      InfoRequest: {
        AskedAt: '2026-09-18T12:00:00.000Z',
        CloseAt: '2026-10-02T12:00:00.000Z',
        IsWarning: false,
      },
      CanReply: true,
    })
    dublê.responder.mockResolvedValue({
      ...relato,
      Conversation: [
        fala('m-1', false, 'Em qual navegador?'),
        fala('m-2', true, 'No Chrome do celular.'),
      ],
      // A vez voltou para a equipe.
      InfoRequest: null,
      CanReply: false,
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    fireEvent.change(await screen.findByRole('textbox', { name: 'A sua resposta' }), {
      target: { value: 'No Chrome do celular.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }))

    await waitFor(() =>
      expect(dublê.responder).toHaveBeenCalledWith({
        TrackingCode: '7K2M-9QXP-4TRV',
        Token: 'tok-secreto',
        Body: 'No Chrome do celular.',
      }),
    )

    // A resposta da API vira a tela: a pergunta some, a fala dela aparece, e a
    // caixa de escrever fecha — porque a vez não é mais dela.
    expect(await screen.findByText('No Chrome do celular.')).toBeTruthy()
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'A sua resposta' })).toBeNull(),
    )
  })

  // A frase da rede caida e a do painel (`describeError`), e diz "nada se perdeu".
  // Aqui isso so e verdade porque o que ela escreveu continua na caixa: o dia em que
  // a caixa limpar antes de a resposta ser gravada, a frase passa a mentir.
  it('responder sem conexão diz que nada se perdeu, e o texto continua na caixa', async () => {
    const { PanelError } = await import('@/data/publicIndex')
    dublê.abrir.mockResolvedValue({
      ...relato,
      Conversation: [fala('m-1', false, 'Em qual navegador?')],
      InfoRequest: {
        AskedAt: '2026-09-18T12:00:00.000Z',
        CloseAt: '2026-10-02T12:00:00.000Z',
        IsWarning: false,
      },
      CanReply: true,
    })
    dublê.responder.mockRejectedValue(new PanelError('Falha de rede ao enviar a sua resposta.', 0))
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    const caixa = await screen.findByRole('textbox', { name: 'A sua resposta' })
    fireEvent.change(caixa, { target: { value: 'No Chrome do celular.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }))

    expect(
      await screen.findByText(
        'Sem conexão com o servidor agora. Confira a internet e tente de novo, porque nada se perdeu.',
      ),
    ).toBeTruthy()
    expect((caixa as HTMLTextAreaElement).value).toBe('No Chrome do celular.')
    expect((screen.getByRole('button', { name: 'Responder' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
  })

  // A resposta vale por qualquer porta, como confirmar e reabrir: aberta pela lista
  // pessoal, ela vai com a chave e o codigo, e o link de quando relatou nao faz falta.
  it('pelo código pessoal, responder também vale, e vai com a chave e o código', async () => {
    dublê.abrirPorCodigo.mockResolvedValue({
      ...relato,
      Conversation: [fala('m-1', false, 'Em qual navegador?')],
      InfoRequest: {
        AskedAt: '2026-09-18T12:00:00.000Z',
        CloseAt: '2026-10-02T12:00:00.000Z',
        IsWarning: false,
      },
      CanReply: true,
    })
    dublê.responder.mockResolvedValue({
      ...relato,
      Conversation: [
        fala('m-1', false, 'Em qual navegador?'),
        fala('m-2', true, 'No Chrome do celular.'),
      ],
      InfoRequest: null,
      CanReply: false,
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV&k=pk_DEMO#p=H7QK-3M2X-P9WD')

    render(<TrackingPage />)

    expect(await screen.findByText('A equipe espera a sua resposta')).toBeTruthy()
    expect(screen.getByText(/poderá reabrir por esta página depois/)).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'A sua resposta' }), {
      target: { value: 'No Chrome do celular.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }))

    await waitFor(() =>
      expect(dublê.responder).toHaveBeenCalledWith({
        TrackingCode: '7K2M-9QXP-4TRV',
        Key: 'pk_DEMO',
        ReporterCode: 'H7QK-3M2X-P9WD',
        Body: 'No Chrome do celular.',
      }),
    )
    expect(await screen.findByText('No Chrome do celular.')).toBeTruthy()
  })

  it('sem pergunta aberta, a conversa aparece mas não dá para escrever', async () => {
    dublê.abrir.mockResolvedValue({
      ...relato,
      Conversation: [fala('m-1', false, 'Obrigado pelo aviso.')],
      InfoRequest: null,
      CanReply: false,
    })
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    expect(await screen.findByText('Conversa sobre o seu relato')).toBeTruthy()
    // Canal livre viraria uma caixa de entrada sem dono e sem moderação.
    expect(screen.queryByRole('textbox', { name: 'A sua resposta' })).toBeNull()
  })
})

describe('os arquivos na pagina de acompanhamento', () => {
  /**
   * **Cada porta pede os arquivos pelo que tem.** O link carrega o token; a lista
   * pessoal, a chave e o codigo. As duas leem a mesma lista, e cada arquivo cai no
   * seu lugar do mesmo jeito.
   *
   * **Pelo codigo, so ler.** Anexar, responder e reabrir pedem o link: a pagina nao
   * pergunta o que da para anexar, e nao mostra onde.
   */
  function anexo(extra: Partial<PublicAttachmentViewModel> = {}): PublicAttachmentViewModel {
    return {
      PublicId: 'a-1',
      Kind: 'Image',
      DisplaySize: 'Full',
      ContentType: 'image/png',
      SizeBytes: 120 * 1024,
      Url: 'http://armazenamento/a-1',
      ThumbnailUrl: 'http://armazenamento/a-1-thumb',
      ExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      DurationSeconds: null,
      ReplyPublicId: null,
      ReopenPublicId: null,
      CreatedAt: '2026-09-12T13:24:00.000Z',
      ...extra,
    }
  }

  it('pelo link, busca os arquivos com o protocolo e o token', async () => {
    dublê.abrir.mockResolvedValue(relato)
    dublê.anexos.mockResolvedValue([
      {
        PublicId: 'a-1',
        Kind: 'Image',
        DisplaySize: 'Full',
        ContentType: 'image/png',
        SizeBytes: 120 * 1024,
        Url: 'http://armazenamento/a-1',
        ThumbnailUrl: 'http://armazenamento/a-1-thumb',
        ExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        DurationSeconds: null,
        ReplyPublicId: null,
        ReopenPublicId: null,
        CreatedAt: '2026-09-12T13:24:00.000Z',
      },
    ])
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    await screen.findByRole('list', { name: 'O que você anexou' })
    expect(dublê.anexos).toHaveBeenCalledWith('7K2M-9QXP-4TRV', 'tok-secreto')
  })

  it('sem arquivo, nao aparece secao nenhuma', async () => {
    dublê.abrir.mockResolvedValue(relato)
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    await screen.findByText(/O botão de finalizar compra/)
    await waitFor(() => expect(dublê.anexos).toHaveBeenCalled())
    expect(screen.queryByRole('list', { name: 'O que você anexou' })).toBeNull()
  })

  it('pelo código pessoal, busca os arquivos pela chave, pelo código e pelo protocolo', async () => {
    dublê.abrirPorCodigo.mockResolvedValue(relato)
    dublê.anexosPorCodigo.mockResolvedValue([anexo()])
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV&k=pk_DEMO#p=H7QK-3M2X-P9WD')

    render(<TrackingPage />)

    const doRelato = await screen.findByRole('list', { name: 'O que você anexou' })
    expect(doRelato.querySelector('img')?.getAttribute('src')).toBe('http://armazenamento/a-1')
    expect(dublê.anexosPorCodigo).toHaveBeenCalledWith({
      Key: 'pk_DEMO',
      Code: 'H7QK-3M2X-P9WD',
      TrackingCode: '7K2M-9QXP-4TRV',
    })
    expect(dublê.anexos).not.toHaveBeenCalled()
  })

  // Os prints da resposta e da reabertura ficam no lugar deles, como pelo link. E a
  // pagina so le: nao pergunta o que da para anexar, nem mostra onde.
  it('pelo código pessoal, cada print fica no seu lugar, e não há onde anexar', async () => {
    dublê.abrirPorCodigo.mockResolvedValue({
      ...relato,
      Conversation: [
        {
          PublicId: 'f-1',
          FromReporter: false,
          Body: 'Manda a tela?',
          CreatedAt: '2026-09-18T12:00:00.000Z',
        },
        {
          PublicId: 'f-2',
          FromReporter: true,
          Body: 'Segue a tela.',
          CreatedAt: '2026-09-18T13:00:00.000Z',
        },
      ],
      Reopenings: [
        { PublicId: 'r-1', ReopenedAt: '2026-09-21T09:00:00.000Z', Comment: 'Voltou a travar.' },
      ],
    })
    dublê.anexosPorCodigo.mockResolvedValue([
      anexo({ PublicId: 'a-criacao', Url: 'http://armazenamento/criacao' }),
      anexo({
        PublicId: 'a-resposta',
        Url: 'http://armazenamento/resposta',
        ReplyPublicId: 'f-2',
      }),
      anexo({
        PublicId: 'a-reabertura',
        Url: 'http://armazenamento/reabertura',
        ReopenPublicId: 'r-1',
      }),
    ])
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV&k=pk_DEMO#p=H7QK-3M2X-P9WD')

    render(<TrackingPage />)

    await screen.findByRole('list', { name: 'O que você anexou ao reabrir' })
    const imagens = (onde: Element | null) =>
      Array.from(onde?.querySelectorAll('img') ?? []).map((img) => img.getAttribute('src'))

    expect(imagens(screen.getByRole('list', { name: 'O que você anexou' }))).toEqual([
      'http://armazenamento/criacao',
    ])
    expect(imagens(screen.getByText('Segue a tela.').closest('li'))).toEqual([
      'http://armazenamento/resposta',
    ])
    expect(imagens(screen.getByText('Voltou a travar.').closest('li'))).toEqual([
      'http://armazenamento/reabertura',
    ])

    // A busca do que da para anexar sairia num efeito: a ausencia so prova algo
    // depois que os efeitos rodaram.
    await act(async () => {})
    expect(dublê.midia).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Anexar arquivo' })).toBeNull()
  })
})

describe('anexar na resposta', () => {
  /**
   * **Sem video.** O video saiu do produto, e a resposta nao o oferece nem quando a
   * configuracao ainda o lista — o que acontece na janela da troca, com a API
   * ainda antiga. Oferecer seria deixar escolher um arquivo que o envio recusa.
   */
  const perguntaAberta: PublicReportViewModel = {
    ...relato,
    Conversation: [
      {
        PublicId: 'm-1',
        FromReporter: false,
        Body: 'Manda a tela do erro?',
        CreatedAt: '2026-09-18T12:00:00.000Z',
      },
    ],
    InfoRequest: {
      AskedAt: '2026-09-18T12:00:00.000Z',
      CloseAt: '2026-10-02T12:00:00.000Z',
      IsWarning: false,
    },
    CanReply: true,
  }

  const imagem = {
    Kind: 'Image' as const,
    MaxCount: 3,
    MaxBytes: 5 * 1024 * 1024,
    ContentTypes: ['image/png', 'image/jpeg', 'image/webp'],
  }
  const video = {
    Kind: 'Video' as const,
    MaxCount: 1,
    MaxBytes: 20 * 1024 * 1024,
    ContentTypes: ['video/webm'],
  }

  function midiaCom(kinds: (typeof imagem | typeof video)[]) {
    dublê.midia.mockResolvedValue({
      IsEnabled: true,
      AllowsScreenCapture: true,
      AllowsOnInfoRequest: true,
      AllowsOnReopen: true,
      Kinds: kinds,
    })
  }

  it('o seletor so aceita imagem, mesmo com a configuracao ainda listando video', async () => {
    dublê.abrir.mockResolvedValue(perguntaAberta)
    midiaCom([imagem, video])
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    const seletor = await screen.findByLabelText('Escolher arquivo para anexar')
    expect(seletor.getAttribute('accept')).toBe('image/png,image/jpeg,image/webp')
  })

  it('projeto que so aceitava video: a resposta fica so com texto', async () => {
    dublê.abrir.mockResolvedValue(perguntaAberta)
    midiaCom([video])
    abrirEm('/tracking.html?c=7K2M-9QXP-4TRV#t=tok-secreto')

    render(<TrackingPage />)

    await screen.findByRole('textbox', { name: 'A sua resposta' })
    await waitFor(() => expect(dublê.midia).toHaveBeenCalled())
    // Deixa a leitura da configuracao terminar: sem isto, a ausencia do botao
    // passaria so porque a resposta ainda nao tinha chegado.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    // Sem depender do rotulo: o seletor de antes se chamava "Anexar arquivo", e
    // procurar so pelo de agora deixaria a volta dele passar.
    expect(screen.queryByRole('button', { name: /^Anexar/ })).toBeNull()
    expect(screen.queryByLabelText(/para anexar/)).toBeNull()
  })
})
