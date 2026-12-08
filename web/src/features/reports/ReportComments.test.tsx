// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  InternalCommentViewModel,
  PublicCommentViewModel,
  ReportCommentsViewModel,
} from '@/contracts'
import { PanelError } from '@/data'
import { ReportComments, type ReportConversation } from '@/features/reports/ReportComments'
import { Toaster } from '@/shared/components/Toaster'
import { useToastStore } from '@/shared/components/toastStore'
import { instalarRemendosDoRadix } from '@/test/radixNoJsdom'

/**
 * O QUE ESTES TESTES TRAVAM: a conversa do card aberto — corrigir, apagar e responder.
 *
 * - **O comentario entre o time se corrige e se apaga, so por quem o escreveu.** Corrigir
 *   e no lugar, com as mencoes de volta a "@Nome"; reenviado, o texto leva as marcas de
 *   quem ficou nele. O corrigido diz "(editado)". Apagar pergunta antes.
 * - **A resposta a quem relatou espera 5 s com "Desfazer"** antes de sair: o "Desfazer"
 *   devolve o texto ao campo — sem apagar o que se comecou a escrever enquanto ele
 *   esperava —, e nada sai; fechar o card no meio envia na hora (quem clicou decidiu
 *   enviar). A falha depois da espera devolve o texto, com o motivo.
 * - **Ctrl+Enter (ou ⌘+Enter) envia** nas duas caixas e na correcao, e a dica e lida com
 *   o campo. Na caixa de quem relatou, o atalho passa pela mesma espera.
 * - **Perguntar so existe quando da para perguntar**, e so na conversa com quem relatou.
 *   A pergunta passa pela mesma espera com "Desfazer", pode citar uma mensagem e sai pelo
 *   Perguntar, nunca como comentario comum: so ela abre onde a pessoa responde. Sai como
 *   pergunta mesmo se o botao sumir no meio da espera, ou se o card fechar.
 */
const BRUNO = 'b1000000-0000-4000-8000-000000000002'
const JOAO = 'c1000000-0000-4000-8000-000000000003'

const dublê = vi.hoisted(() => ({
  comentarInterno: vi.fn(),
  comentarPublico: vi.fn(),
  corrigir: vi.fn(),
  apagar: vi.fn(),
  time: vi.fn(),
}))

vi.mock('@/data', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data')>()
  return {
    ...real,
    projectReportService: {
      addInternalComment: dublê.comentarInterno,
      addPublicComment: dublê.comentarPublico,
      editInternalComment: dublê.corrigir,
      deleteInternalComment: dublê.apagar,
    },
    projectTeamService: { listMembers: dublê.time },
  }
})

function interno(extra: Partial<InternalCommentViewModel> = {}): InternalCommentViewModel {
  return {
    PublicId: 'c-1',
    AuthorName: 'Ana Dona',
    Body: 'Acho que e o gateway.',
    CreatedAt: '2026-10-07T12:00:00.000Z',
    EditedAt: null,
    IsYours: true,
    ...extra,
  }
}

function publico(extra: Partial<PublicCommentViewModel> = {}): PublicCommentViewModel {
  return {
    PublicId: 'pc-1',
    FromReporter: false,
    AuthorName: 'Ana Dona',
    Body: 'Ja corrigimos, pode testar?',
    CreatedAt: '2026-10-07T12:00:00.000Z',
    ...extra,
  }
}

/** A conversa como o dialogo a entrega: lida, com o `revalidate` de depois de mudar. */
function conversa(data: ReportCommentsViewModel): ReportConversation {
  return {
    data,
    loading: false,
    failed: false,
    reload: vi.fn(),
    refresh: vi.fn(),
    revalidate: vi.fn(),
    falas: new Set(data.Public.map((fala) => fala.PublicId)),
    temMais: { Internal: false, Public: false },
    carregando: { Internal: false, Public: false },
    carregarAnteriores: vi.fn(),
    procurar: vi.fn().mockResolvedValue(false),
  }
}

function montar(
  data: ReportCommentsViewModel = { Internal: [], Public: [] },
  props: Partial<ComponentProps<typeof ReportComments>> = {},
) {
  const lida = conversa(data)
  const aoComentar = vi.fn()
  const tela = render(
    <MemoryRouter>
      <ReportComments
        projectPublicId="p-1"
        reportPublicId="r-1"
        conversa={lida}
        aoComentar={aoComentar}
        {...props}
      />
      <Toaster />
    </MemoryRouter>,
  )
  return { ...tela, revalidate: lida.revalidate, aoComentar }
}

/** O comentario na tela, pelo texto dele. */
function comentario(texto: string | RegExp): HTMLElement {
  return screen.getByText(texto).closest('li') as HTMLElement
}

/** Abre o menu da mensagem (os tres pontos) e escolhe a acao. */
async function escolher(texto: string | RegExp, acao: string) {
  const mensagem = comentario(texto)
  fireEvent.keyDown(within(mensagem).getByRole('button', { name: 'Ações da mensagem' }), {
    key: 'Enter',
  })
  fireEvent.click(await screen.findByRole('menuitem', { name: acao }))
}

// O menu da mensagem e Radix, que mede e posiciona o que o jsdom nao tem.
beforeAll(() => instalarRemendosDoRadix())

/** As conversas ficam em abas: escolhe a aba, quando ela existe e nao esta escolhida. */
function escolherAba(nome: RegExp) {
  const aba = screen.queryByRole('tab', { name: nome })
  if (aba && aba.getAttribute('aria-selected') !== 'true') fireEvent.click(aba)
}
const caixaDeFora = () => {
  escolherAba(/Para quem relatou/)
  return screen.getByRole('textbox', { name: 'Para quem relatou' }) as HTMLTextAreaElement
}
const caixaDeDentro = () => {
  escolherAba(/Entre o time/)
  return screen.getByRole('textbox', { name: 'Entre o time' }) as HTMLTextAreaElement
}

/** O relogio anda, e as promessas que ele soltou terminam. */
async function passar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  for (const mock of Object.values(dublê)) mock.mockReset()
  dublê.time.mockResolvedValue([])
  dublê.comentarPublico.mockImplementation(
    async (_p: string, _r: string, corpo: { Body: string }) =>
      publico({ PublicId: 'pc-novo', Body: corpo.Body }),
  )
  dublê.comentarInterno.mockImplementation(
    async (_p: string, _r: string, corpo: { Body: string }) =>
      interno({ PublicId: 'c-novo', Body: corpo.Body }),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useToastStore.setState({ toasts: [] })
})

describe('corrigir e apagar o comentario entre o time', () => {
  it('so o comentario de quem le tem "Editar" e "Apagar" no menu; o corrigido diz "editado"', async () => {
    montar({
      Internal: [
        interno(),
        interno({
          PublicId: 'c-2',
          AuthorName: 'Bruno Membro',
          Body: 'Do Bruno.',
          EditedAt: '2026-10-07T13:00:00.000Z',
          IsYours: false,
        }),
      ],
      Public: [],
    })

    const meu = comentario('Acho que e o gateway.')
    expect(within(meu).queryByText('editado')).toBeNull()
    fireEvent.keyDown(within(meu).getByRole('button', { name: 'Ações da mensagem' }), {
      key: 'Enter',
    })
    expect(await screen.findByRole('menuitem', { name: 'Editar' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Apagar' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Responder' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    // Do Bruno: responder e copiar, mas corrigir e apagar sao so de quem escreveu.
    const doBruno = comentario('Do Bruno.')
    expect(within(doBruno).getByText('editado')).toBeTruthy()
    fireEvent.keyDown(within(doBruno).getByRole('button', { name: 'Ações da mensagem' }), {
      key: 'Enter',
    })
    expect(await screen.findByRole('menuitem', { name: 'Responder' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Editar' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Apagar' })).toBeNull()
  })

  it('editar traz as mencoes de volta a "@Nome", e salvar manda as marcas de quem ficou', async () => {
    dublê.corrigir.mockImplementation(
      async (_p: string, _r: string, id: string, corpo: { Body: string }) =>
        interno({ PublicId: id, Body: corpo.Body, EditedAt: '2026-10-08T12:00:00.000Z' }),
    )
    const { revalidate } = montar({
      Internal: [interno({ Body: `Olha @[Bruno Membro](${BRUNO}) e @[João Ávila](${JOAO})` })],
      Public: [],
    })

    await escolher(/Olha/, 'Editar')
    const campo = screen.getByRole('textbox', {
      name: 'Corrigir o comentário',
    }) as HTMLTextAreaElement
    expect(campo.value).toBe('Olha @Bruno Membro e @João Ávila')
    // O foco entra no campo, com o cursor no fim.
    expect(document.activeElement).toBe(campo)
    expect(campo.selectionStart).toBe(campo.value.length)

    // O Bruno saiu do texto: so o Joao continua mencionado.
    fireEvent.change(campo, { target: { value: 'Olha @João Ávila, so ele' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() =>
      expect(dublê.corrigir).toHaveBeenCalledWith('p-1', 'r-1', 'c-1', {
        Body: `Olha @[João Ávila](${JOAO}), so ele`,
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Corrigir o comentário' })).toBeNull(),
    )
    const corrigido = comentario('@João Ávila')
    expect(corrigido.textContent).toContain('Olha @João Ávila, so ele')
    expect(within(corrigido).getByText('editado')).toBeTruthy()
    expect(revalidate).toHaveBeenCalled()
  })

  it('"Cancelar" e salvar sem mudanca saem sem gravar; Ctrl+Enter salva a correcao', async () => {
    dublê.corrigir.mockImplementation(
      async (_p: string, _r: string, id: string, corpo: { Body: string }) =>
        interno({ PublicId: id, Body: corpo.Body, EditedAt: '2026-10-08T12:00:00.000Z' }),
    )
    montar({ Internal: [interno()], Public: [] })
    const corrigir = () =>
      screen.getByRole('textbox', { name: 'Corrigir o comentário' }) as HTMLTextAreaElement

    await escolher('Acho que e o gateway.', 'Editar')
    fireEvent.change(corrigir(), { target: { value: 'Outra coisa' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByText('Acho que e o gateway.')).toBeTruthy()

    await escolher('Acho que e o gateway.', 'Editar')
    fireEvent.keyDown(corrigir(), { key: 'Enter', ctrlKey: true })
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Corrigir o comentário' })).toBeNull(),
    )
    expect(dublê.corrigir).not.toHaveBeenCalled()

    await escolher('Acho que e o gateway.', 'Editar')
    fireEvent.change(corrigir(), { target: { value: 'E o gateway mesmo.' } })
    fireEvent.keyDown(corrigir(), { key: 'Enter', ctrlKey: true })
    await waitFor(() =>
      expect(dublê.corrigir).toHaveBeenCalledWith('p-1', 'r-1', 'c-1', {
        Body: 'E o gateway mesmo.',
      }),
    )
    expect(await screen.findByText('E o gateway mesmo.')).toBeTruthy()
  })

  it('a correcao recusada fica no campo, com o motivo', async () => {
    dublê.corrigir.mockRejectedValue(new PanelError('So quem escreveu corrige o comentario.', 403))
    montar({ Internal: [interno()], Public: [] })

    await escolher('Acho que e o gateway.', 'Editar')
    const campo = screen.getByRole('textbox', {
      name: 'Corrigir o comentário',
    }) as HTMLTextAreaElement
    fireEvent.change(campo, { target: { value: 'E o gateway mesmo.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText(/corrige o comentário\./)).toBeTruthy()
    expect(campo.value).toBe('E o gateway mesmo.')
  })

  it('apagar pergunta antes; confirmado, o comentario sai e o aviso diz', async () => {
    dublê.apagar.mockResolvedValue(undefined)
    const { revalidate } = montar({ Internal: [interno()], Public: [] })

    await escolher('Acho que e o gateway.', 'Apagar')
    let pergunta = await screen.findByRole('alertdialog', { name: 'Apagar o comentário?' })
    expect(
      within(pergunta).getByText('Quem foi mencionado nele deixa de ver o aviso no sino.'),
    ).toBeTruthy()
    fireEvent.click(within(pergunta).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(dublê.apagar).not.toHaveBeenCalled()

    await escolher('Acho que e o gateway.', 'Apagar')
    pergunta = await screen.findByRole('alertdialog', { name: 'Apagar o comentário?' })
    fireEvent.click(within(pergunta).getByRole('button', { name: 'Apagar' }))

    await waitFor(() => expect(dublê.apagar).toHaveBeenCalledWith('p-1', 'r-1', 'c-1'))
    await waitFor(() => expect(screen.queryByText('Acho que e o gateway.')).toBeNull())
    expect(await screen.findByText('Comentário apagado.')).toBeTruthy()
    expect(revalidate).toHaveBeenCalled()
  })

  it('apagar que falha deixa o comentario, e o aviso diz o que nao foi feito', async () => {
    dublê.apagar.mockRejectedValue(new PanelError('So quem escreveu apaga o comentario.', 403))
    montar({ Internal: [interno()], Public: [] })

    await escolher('Acho que e o gateway.', 'Apagar')
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Apagar' }),
    )

    expect(
      (await screen.findByRole('alert')).querySelector('[data-aviso-mensagem]')?.textContent,
    ).toMatch(/^Não deu para apagar o comentário\./)
    expect(screen.getByText('Acho que e o gateway.')).toBeTruthy()
  })
})

describe('a resposta a quem relatou espera antes de sair', () => {
  it('espera 5 s com "Desfazer" na tela, e so entao sai', async () => {
    const { aoComentar } = montar()
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: '  Ja corrigimos, pode testar?  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))

    const esperando = screen.getByRole('status')
    expect(esperando.textContent).toContain('Enviando para quem relatou…')
    expect(within(esperando).getByRole('button', { name: 'Desfazer' })).toBeTruthy()
    expect(caixaDeFora().value).toBe('')
    expect(
      (screen.getByRole('button', { name: 'Escrever para quem relatou' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)

    await passar(4999)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
    await passar(1)
    expect(dublê.comentarPublico).toHaveBeenCalledWith('p-1', 'r-1', {
      Body: 'Ja corrigimos, pode testar?',
    })
    expect(dublê.comentarPublico).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Enviando para quem relatou…')).toBeNull()
    expect(screen.getByText('Ja corrigimos, pode testar?')).toBeTruthy()
    expect(aoComentar).toHaveBeenCalled()
  })

  it('"Desfazer" devolve o texto ao campo, e nada sai', async () => {
    montar()
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos, pode testar?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    await passar(3000)
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))

    expect(caixaDeFora().value).toBe('Ja corrigimos, pode testar?')
    expect(screen.queryByText('Enviando para quem relatou…')).toBeNull()
    await passar(10_000)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('o "Desfazer" nao apaga o que se escreveu no campo enquanto esperava', async () => {
    montar()
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    // Esqueceu de pedir o teste: comeca a escrever, e desfaz o envio para juntar.
    fireEvent.change(caixaDeFora(), { target: { value: 'Pode testar?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))

    expect(caixaDeFora().value).toBe('Ja corrigimos.\nPode testar?')
    await passar(10_000)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('fechar o card no meio da espera envia na hora: quem clicou decidiu enviar', () => {
    const { unmount } = montar()
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos, pode testar?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    expect(dublê.comentarPublico).not.toHaveBeenCalled()

    unmount()
    expect(dublê.comentarPublico).toHaveBeenCalledWith('p-1', 'r-1', {
      Body: 'Ja corrigimos, pode testar?',
    })
  })

  it('desfeito, fechar o card nao envia nada', () => {
    const { unmount } = montar()
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos, pode testar?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    unmount()
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('a resposta que falha depois da espera volta ao campo, com o motivo', async () => {
    dublê.comentarPublico.mockRejectedValue(
      new PanelError('Relato arquivado nao recebe resposta.', 409),
    )
    montar()
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos, pode testar?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    await passar(5000)

    expect(dublê.comentarPublico).toHaveBeenCalledTimes(1)
    expect(caixaDeFora().value).toBe('Ja corrigimos, pode testar?')
    expect(screen.getByText(/não recebe resposta\./)).toBeTruthy()
  })

  it('no relato arquivado, a caixa de quem relatou so se le', () => {
    montar({ Internal: [], Public: [publico()] }, { paraQuemRelatou: 'ler' })
    escolherAba(/Para quem relatou/)
    expect(screen.getByText('Ja corrigimos, pode testar?')).toBeTruthy()
    expect(screen.getByText('Para escrever a quem relatou, desarquive o relato')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Para quem relatou' })).toBeNull()
  })
})

describe('perguntar a quem relatou, pela conversa', () => {
  const PERGUNTAR = { name: 'Perguntar a quem relatou' }

  it('o Perguntar so aparece quando da para perguntar, e a frase da conversa diz a diferenca', () => {
    montar()
    escolherAba(/Para quem relatou/)
    expect(screen.queryByRole('button', PERGUNTAR)).toBeNull()
    expect(screen.getByText('Quem relatou lê na página de acompanhamento')).toBeTruthy()
    cleanup()

    montar(undefined, { aoPerguntar: vi.fn() })
    escolherAba(/Para quem relatou/)
    const perguntar = screen.getByRole('button', PERGUNTAR) as HTMLButtonElement
    expect(perguntar.textContent).toBe('Perguntar')
    // Sem texto, nao ha o que perguntar.
    expect(perguntar.disabled).toBe(true)
    fireEvent.change(caixaDeFora(), { target: { value: 'Em qual navegador?' } })
    expect(perguntar.disabled).toBe(false)
    expect(
      screen.getByText('Enviar só avisa quem relatou, e Perguntar abre onde a pessoa responde'),
    ).toBeTruthy()
    cleanup()

    // Arquivado, a conversa so se le: nem com a pergunta liberada aparece o botao.
    montar(undefined, { aoPerguntar: vi.fn(), paraQuemRelatou: 'ler' })
    escolherAba(/Para quem relatou/)
    expect(screen.queryByRole('button', PERGUNTAR)).toBeNull()
    cleanup()

    // Pergunta feita: a conversa diz de quem e a vez.
    montar(undefined, { esperandoResposta: true })
    escolherAba(/Para quem relatou/)
    expect(screen.queryByRole('button', PERGUNTAR)).toBeNull()
    expect(
      screen.getByText('A pergunta está com quem relatou, e a resposta chega aqui'),
    ).toBeTruthy()
  })

  it('a pergunta espera 5 s com "Desfazer", e sai pelo Perguntar, nao como comentario', async () => {
    const aoPerguntar = vi.fn().mockResolvedValue(undefined)
    montar(undefined, { aoPerguntar })
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: '  Em qual navegador?  ' } })
    fireEvent.click(screen.getByRole('button', PERGUNTAR))

    const esperando = screen.getByRole('status')
    expect(esperando.textContent).toContain('Enviando a pergunta para quem relatou…')
    expect(within(esperando).getByRole('button', { name: 'Desfazer' })).toBeTruthy()
    expect(caixaDeFora().value).toBe('')

    await passar(4999)
    expect(aoPerguntar).not.toHaveBeenCalled()
    await passar(1)
    expect(aoPerguntar).toHaveBeenCalledWith('Em qual navegador?', undefined)
    expect(aoPerguntar).toHaveBeenCalledTimes(1)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('"Desfazer" devolve a pergunta ao campo, e nada sai', async () => {
    const aoPerguntar = vi.fn().mockResolvedValue(undefined)
    montar(undefined, { aoPerguntar })
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Em qual navegador?' } })
    fireEvent.click(screen.getByRole('button', PERGUNTAR))
    await passar(3000)
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))

    expect(caixaDeFora().value).toBe('Em qual navegador?')
    await passar(10_000)
    expect(aoPerguntar).not.toHaveBeenCalled()
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('a pergunta pode citar uma mensagem da conversa', async () => {
    const aoPerguntar = vi.fn().mockResolvedValue(undefined)
    montar(
      {
        Internal: [],
        Public: [
          publico({ PublicId: 'pc-1', FromReporter: true, AuthorName: null, Body: 'Nao abre.' }),
        ],
      },
      { aoPerguntar },
    )
    escolherAba(/Para quem relatou/)
    await escolher('Nao abre.', 'Responder')
    expect(screen.getByText(/Respondendo a/).textContent).toBe('Respondendo a quem relatou')

    vi.useFakeTimers()
    fireEvent.change(caixaDeFora(), { target: { value: 'Em qual celular?' } })
    fireEvent.click(screen.getByRole('button', PERGUNTAR))
    await passar(5000)
    expect(aoPerguntar).toHaveBeenCalledWith('Em qual celular?', 'pc-1')
  })

  it('a pergunta recusada volta ao campo, com o motivo', async () => {
    const aoPerguntar = vi
      .fn()
      .mockRejectedValue(new PanelError('Quem relatou nao aceita perguntas.', 409))
    montar(undefined, { aoPerguntar })
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Em qual navegador?' } })
    fireEvent.click(screen.getByRole('button', PERGUNTAR))
    await passar(5000)

    expect(aoPerguntar).toHaveBeenCalledTimes(1)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
    expect(caixaDeFora().value).toBe('Em qual navegador?')
    expect(screen.getByText(/aceita perguntas\./)).toBeTruthy()
  })

  it('o botao que some no meio da espera nao vira comentario: a pergunta sai como pergunta', async () => {
    const aoPerguntar = vi.fn().mockResolvedValue(undefined)
    const lida = conversa({ Internal: [], Public: [] })
    const tela = (extra: Partial<ComponentProps<typeof ReportComments>>) => (
      <MemoryRouter>
        <ReportComments
          projectPublicId="p-1"
          reportPublicId="r-1"
          conversa={lida}
          aoComentar={vi.fn()}
          {...extra}
        />
      </MemoryRouter>
    )
    const { rerender } = render(tela({ aoPerguntar }))
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Em qual navegador?' } })
    fireEvent.click(screen.getByRole('button', PERGUNTAR))
    // Outra pessoa do time perguntou antes: o Perguntar sai da tela durante a espera.
    rerender(tela({ esperandoResposta: true }))
    await passar(5000)

    expect(aoPerguntar).toHaveBeenCalledWith('Em qual navegador?', undefined)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('fechar o card no meio da espera manda a pergunta como pergunta', () => {
    const aoPerguntar = vi.fn().mockResolvedValue(undefined)
    const { unmount } = montar(undefined, { aoPerguntar })
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Em qual navegador?' } })
    fireEvent.click(screen.getByRole('button', PERGUNTAR))
    unmount()

    expect(aoPerguntar).toHaveBeenCalledWith('Em qual navegador?', undefined)
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
  })

  it('com o Perguntar na tela, o Enviar e o Ctrl+Enter continuam so avisando', async () => {
    const aoPerguntar = vi.fn()
    montar(undefined, { aoPerguntar })
    vi.useFakeTimers()

    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos, pode testar?' } })
    fireEvent.keyDown(caixaDeFora(), { key: 'Enter', ctrlKey: true })
    expect(screen.getByText('Enviando para quem relatou…')).toBeTruthy()
    await passar(5000)

    fireEvent.change(caixaDeFora(), { target: { value: 'Pode testar de novo?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Escrever para quem relatou' }))
    await passar(5000)

    expect(dublê.comentarPublico).toHaveBeenCalledTimes(2)
    expect(aoPerguntar).not.toHaveBeenCalled()
  })
})

describe('Ctrl+Enter envia', () => {
  it('entre o time sai na hora; para quem relatou passa pela espera, e a dica e lida com o campo', async () => {
    montar()

    for (const campo of [caixaDeDentro(), caixaDeFora()]) {
      const dica = document.getElementById(campo.getAttribute('aria-describedby') ?? '')
      expect(dica?.textContent).toBe('Ctrl+Enter envia')
    }

    fireEvent.change(caixaDeDentro(), { target: { value: 'Acho que e o gateway.' } })
    fireEvent.keyDown(caixaDeDentro(), { key: 'Enter', ctrlKey: true })
    await waitFor(() =>
      expect(dublê.comentarInterno).toHaveBeenCalledWith('p-1', 'r-1', {
        Body: 'Acho que e o gateway.',
      }),
    )
    await waitFor(() => expect(caixaDeDentro().value).toBe(''))

    vi.useFakeTimers()
    fireEvent.change(caixaDeFora(), { target: { value: 'Ja corrigimos, pode testar?' } })
    // O ⌘ do Mac vale o mesmo.
    fireEvent.keyDown(caixaDeFora(), { key: 'Enter', metaKey: true })
    expect(screen.getByText('Enviando para quem relatou…')).toBeTruthy()
    expect(dublê.comentarPublico).not.toHaveBeenCalled()
    await passar(5000)
    expect(dublê.comentarPublico).toHaveBeenCalledTimes(1)
  })

  it('so o Enter, sem Ctrl, e quebra de linha: nada sai', () => {
    montar()
    fireEvent.change(caixaDeDentro(), { target: { value: 'Primeira linha' } })
    fireEvent.keyDown(caixaDeDentro(), { key: 'Enter' })
    fireEvent.change(caixaDeFora(), { target: { value: 'Primeira linha' } })
    fireEvent.keyDown(caixaDeFora(), { key: 'Enter' })
    expect(dublê.comentarInterno).not.toHaveBeenCalled()
    expect(screen.queryByText('Enviando para quem relatou…')).toBeNull()
  })
})

describe('a conversa como chat', () => {
  it('responder poe a citacao em cima do campo, e ela vai junto no envio', async () => {
    montar({
      Internal: [
        interno({ PublicId: 'c-2', AuthorName: 'Bruno Membro', Body: 'Do Bruno.', IsYours: false }),
      ],
      Public: [],
    })

    await escolher('Do Bruno.', 'Responder')
    expect(screen.getByText('Respondendo a Bruno Membro')).toBeTruthy()

    fireEvent.change(caixaDeDentro(), { target: { value: 'Concordo.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comentar entre o time' }))

    await waitFor(() =>
      expect(dublê.comentarInterno).toHaveBeenCalledWith('p-1', 'r-1', {
        Body: 'Concordo.',
        ReplyToPublicId: 'c-2',
      }),
    )
    await waitFor(() => expect(screen.queryByText('Respondendo a Bruno Membro')).toBeNull())
  })

  it('cancelar a resposta tira a citacao, e o envio sai sem ela', async () => {
    montar({
      Internal: [
        interno({ PublicId: 'c-2', AuthorName: 'Bruno Membro', Body: 'Do Bruno.', IsYours: false }),
      ],
      Public: [],
    })

    await escolher('Do Bruno.', 'Responder')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar a resposta' }))
    expect(screen.queryByText('Respondendo a Bruno Membro')).toBeNull()

    fireEvent.change(caixaDeDentro(), { target: { value: 'Sem citar.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comentar entre o time' }))
    await waitFor(() =>
      expect(dublê.comentarInterno).toHaveBeenCalledWith('p-1', 'r-1', {
        Body: 'Sem citar.',
        ReplyToPublicId: undefined,
      }),
    )
  })

  it('o dia aparece no centro antes da primeira mensagem dele, uma vez por dia', () => {
    montar({
      Internal: [
        interno({
          PublicId: 'c-1',
          Body: 'Primeira do dia 24.',
          CreatedAt: '2026-11-24T12:00:00.000Z',
        }),
        interno({
          PublicId: 'c-2',
          Body: 'Segunda do dia 24.',
          CreatedAt: '2026-11-24T13:00:00.000Z',
        }),
        interno({ PublicId: 'c-3', Body: 'Do dia 25.', CreatedAt: '2026-11-25T12:00:00.000Z' }),
      ],
      Public: [],
    })

    const conversa = screen.getByRole('region', { name: 'Entre o time' })
    const dias = within(conversa)
      .getAllByText(/de novembro|Hoje|Ontem/)
      .filter((elemento) => elemento.tagName === 'SPAN')
    expect(dias).toHaveLength(2)
  })

  it('com mensagens anteriores, o topo oferece carregar e pede o pedaco daquela conversa', () => {
    const lida = {
      ...conversa({ Internal: [interno()], Public: [] }),
      temMais: { Internal: true, Public: false },
    }
    render(
      <MemoryRouter>
        <ReportComments
          projectPublicId="p-1"
          reportPublicId="r-1"
          conversa={lida}
          aoComentar={vi.fn()}
        />
      </MemoryRouter>,
    )

    const entreOTime = screen.getByRole('region', { name: 'Entre o time' })
    fireEvent.click(
      within(entreOTime).getByRole('button', { name: 'Carregar mensagens anteriores' }),
    )
    expect(lida.carregarAnteriores).toHaveBeenCalledWith('Internal')

    // A de quem relatou nao tem mais antigas: diz que comeca ali.
    escolherAba(/Para quem relatou/)
    const comQuemRelatou = screen.getByRole('region', { name: 'Para quem relatou' })
    expect(
      within(comQuemRelatou).queryByRole('button', { name: 'Carregar mensagens anteriores' }),
    ).toBeNull()
  })

  it('expandir leva a conversa para cima do card, e recolher a devolve ao lugar', () => {
    montar({ Internal: [interno({ PublicId: 'c-1', Body: 'Oi.' })], Public: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Expandir a conversa' }))

    const expandida = document.querySelector('[data-chat-expandido]')
    expect(expandida).not.toBeNull()
    expect(within(expandida as HTMLElement).getByText('Oi.')).toBeTruthy()
    expect(
      within(expandida as HTMLElement).getByRole('textbox', { name: 'Entre o time' }),
    ).toBeTruthy()

    // Expandida, as abas vao junto: da para trocar de conversa sem recolher.
    fireEvent.click(screen.getByRole('tab', { name: /Para quem relatou/ }))
    expect(
      within(expandida as HTMLElement).getByRole('textbox', { name: 'Para quem relatou' }),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Recolher a conversa' }))
    expect(document.querySelector('[data-chat-expandido]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Expandir a conversa' })).toBeTruthy()
  })

  it('as conversas ficam em abas: uma de cada vez, e o rascunho fica na de tras', () => {
    montar({
      Internal: [interno({ PublicId: 'c-1', Body: 'Entre nos.' })],
      Public: [publico({ PublicId: 'pc-1', Body: 'Para fora.' })],
    })
    expect(screen.getByRole('region', { name: 'Entre o time' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Para quem relatou' })).toBeNull()

    fireEvent.change(caixaDeDentro(), { target: { value: 'Pela metade' } })
    fireEvent.click(screen.getByRole('tab', { name: /Para quem relatou/ }))
    expect(screen.getByRole('region', { name: 'Para quem relatou' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Entre o time' })).toBeNull()

    // As setas trocam de aba, e o texto da outra continua la.
    fireEvent.keyDown(screen.getByRole('tab', { name: /Para quem relatou/ }), {
      key: 'ArrowLeft',
    })
    expect(screen.getByRole('tab', { name: /Entre o time/ }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(caixaDeDentro().value).toBe('Pela metade')
  })

  it('a resposta de quem relatou sem retorno do time acende a aba, ate ser vista', () => {
    montar({
      Internal: [interno()],
      Public: [
        publico({ PublicId: 'pc-1', CreatedAt: '2026-10-07T12:00:00.000Z' }),
        publico({
          PublicId: 'pc-2',
          FromReporter: true,
          AuthorName: null,
          Body: 'Testei e funcionou.',
          CreatedAt: '2026-10-07T13:00:00.000Z',
        }),
      ],
    })
    expect(screen.getByRole('tab', { name: /Para quem relatou, mensagem nova/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: /Para quem relatou/ }))
    fireEvent.click(screen.getByRole('tab', { name: /Entre o time/ }))
    expect(screen.queryByRole('tab', { name: /mensagem nova/ })).toBeNull()
  })

  it('o card do time nao tem abas: so a conversa do time', () => {
    montar({ Internal: [interno()], Public: [] }, { paraQuemRelatou: 'nenhum' })
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Entre o time' })).toBeTruthy()
  })

  it('o campo diz para quem se escreve, e o enviar diz o atalho', () => {
    montar()
    expect(caixaDeDentro().getAttribute('placeholder')).toBe('Escreva para o time')
    expect(screen.getByText('Só o time lê, e com @ você avisa alguém no sino')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Comentar entre o time' }).getAttribute('title'),
    ).toBe('Comentar entre o time (Ctrl+Enter)')
    expect(caixaDeFora().getAttribute('placeholder')).toBe('Escreva para quem relatou')
  })

  it('a citacao mostra quem escreveu e o que disse; a apagada diz que saiu', () => {
    montar({
      Internal: [
        interno({
          PublicId: 'c-5',
          Body: 'Resposta.',
          ReplyTo: {
            PublicId: 'c-1',
            AuthorName: 'Bruno Membro',
            FromReporter: false,
            Body: 'Original.',
          },
        }),
        interno({
          PublicId: 'c-6',
          Body: 'Outra resposta.',
          ReplyTo: { PublicId: null, AuthorName: null, FromReporter: false, Body: null },
        }),
        interno({
          PublicId: 'c-7',
          Body: 'Respondendo a mim mesmo.',
          ReplyTo: {
            PublicId: 'c-2',
            AuthorName: 'Ana Leitora',
            FromReporter: false,
            Body: 'Minha.',
            IsYours: true,
          },
        }),
      ],
      Public: [],
    })

    expect(screen.getByRole('button', { name: 'Ir para a mensagem de Bruno Membro' })).toBeTruthy()
    expect(screen.getByText('Original.')).toBeTruthy()
    expect(screen.getByText('Esta mensagem foi apagada')).toBeTruthy()
    // A propria mensagem citada diz "Você", como no campo de resposta.
    expect(screen.getByRole('button', { name: 'Ir para a mensagem de Você' })).toBeTruthy()
  })
})
