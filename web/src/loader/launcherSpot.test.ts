import { describe, expect, it, vi } from 'vitest'
import {
  isHomeSpot,
  readSavedSpot,
  SPOT_STORAGE_PREFIX,
  type SpotStorage,
  saveSpot,
  spotCorner,
  spotFromBox,
} from '@/loader/launcherSpot'

/**
 * O QUE ESTES TESTES TRAVAM: o lugar que quem visita escolheu para o botao.
 *
 * **So e gravado depois de a pessoa arrastar**, e e **conferido a cada visita**: o projeto
 * ainda deixa arrastar, o canto e as distancias do cliente sao os de quando ela arrastou, e o
 * que esta gravado tem a forma certa. O que nao passa e apagado, e o botao volta ao canto do
 * cliente. O lugar e uma lateral e uma altura proporcional, e vira um canto e uma distancia,
 * a mesma linguagem do botao, da tela de "abrindo" e do formulario.
 */

const CHAVE = 'pk_teste'
const ITEM = `${SPOT_STORAGE_PREFIX}${CHAVE}`
const CLIENTE = {
  Position: 'BottomRight',
  OffsetX: 20,
  OffsetY: 20,
  LauncherMovable: true,
} as const
const JANELA = { width: 1000, height: 800 }
const BOTAO = { width: 120, height: 48 }
const MARGENS = { x: 20, y: 20 }

function armazenamento(inicial: Record<string, string> = {}) {
  const dados = new Map(Object.entries(inicial))
  const storage: SpotStorage = {
    getItem: vi.fn((chave: string) => dados.get(chave) ?? null),
    setItem: vi.fn((chave: string, valor: string) => {
      dados.set(chave, valor)
    }),
    removeItem: vi.fn((chave: string) => {
      dados.delete(chave)
    }),
  }
  return { storage, dados }
}

const gravado = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, side: 'left', y: 0.25, base: 'BottomRight|20|20', ...extra })

describe('o lugar guardado no navegador de quem visita', () => {
  it('na primeira visita nao ha lugar, e nada e gravado so por abrir a pagina', () => {
    const { storage } = armazenamento()
    expect(readSavedSpot(storage, CHAVE, CLIENTE)).toBeNull()
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.removeItem).not.toHaveBeenCalled()
  })

  it('volta o lugar da ultima vez quando tudo confere', () => {
    const { storage } = armazenamento({ [ITEM]: gravado() })
    expect(readSavedSpot(storage, CHAVE, CLIENTE)).toEqual({ side: 'left', y: 0.25 })
  })

  it('o cliente trocou o canto ou as distancias: o lugar de antes sai, e vale o canto novo', () => {
    for (const mudou of [
      { ...CLIENTE, Position: 'TopLeft' as const },
      { ...CLIENTE, OffsetX: 40 },
      { ...CLIENTE, OffsetY: 0 },
    ]) {
      const { storage, dados } = armazenamento({ [ITEM]: gravado() })
      expect(readSavedSpot(storage, CHAVE, mudou)).toBeNull()
      expect(dados.has(ITEM)).toBe(false)
    }
  })

  it('o projeto deixou de deixar arrastar: o lugar sai', () => {
    const { storage, dados } = armazenamento({ [ITEM]: gravado() })
    expect(readSavedSpot(storage, CHAVE, { ...CLIENTE, LauncherMovable: false })).toBeNull()
    expect(dados.has(ITEM)).toBe(false)
  })

  it('o que nao tem a forma certa sai: texto quebrado, outra versao, lateral ou altura invalida', () => {
    for (const ruim of [
      '{quebrado',
      'null',
      gravado({ v: 2 }),
      gravado({ side: 'cima' }),
      gravado({ y: 'meio' }),
      gravado({ y: null }),
    ]) {
      const { storage, dados } = armazenamento({ [ITEM]: ruim })
      expect(readSavedSpot(storage, CHAVE, CLIENTE)).toBeNull()
      expect(dados.has(ITEM)).toBe(false)
    }
  })

  it('a altura fora da faixa volta para dentro dela', () => {
    const { storage } = armazenamento({ [ITEM]: gravado({ y: 7 }) })
    expect(readSavedSpot(storage, CHAVE, CLIENTE)).toEqual({ side: 'left', y: 1 })
  })

  it('armazenamento negado (janela privada, cookies bloqueados) so deixa sem lembranca', () => {
    const negado: SpotStorage = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('SecurityError')
      },
      removeItem: () => {
        throw new Error('SecurityError')
      },
    }
    expect(readSavedSpot(negado, CHAVE, CLIENTE)).toBeNull()
    expect(() => saveSpot(negado, CHAVE, CLIENTE, { side: 'left', y: 0.5 })).not.toThrow()
    expect(readSavedSpot(null, CHAVE, CLIENTE)).toBeNull()
  })

  it('gravar guarda a lateral, a altura e o canto do cliente; nulo apaga', () => {
    const { storage, dados } = armazenamento()
    saveSpot(storage, CHAVE, CLIENTE, { side: 'right', y: 0.123456 })
    expect(JSON.parse(dados.get(ITEM) ?? '')).toEqual({
      v: 1,
      side: 'right',
      y: 0.1235,
      base: 'BottomRight|20|20',
    })
    expect(readSavedSpot(storage, CHAVE, CLIENTE)).toEqual({ side: 'right', y: 0.1235 })

    saveSpot(storage, CHAVE, CLIENTE, null)
    expect(dados.has(ITEM)).toBe(false)
  })
})

describe('as contas do lugar', () => {
  it('na metade de cima vira um canto de cima; na de baixo, um de baixo, com a distancia ate ele', () => {
    // A faixa livre: 800 - 48 - 2 x 20 = 712. No alto (0), encosta na folga de cima.
    expect(spotCorner({ side: 'left', y: 0 }, BOTAO, JANELA, MARGENS)).toEqual({
      position: 'TopLeft',
      offsetX: 20,
      offsetY: 20,
    })
    // A um quarto: 20 + 178 = 198 do alto, ainda na metade de cima.
    expect(spotCorner({ side: 'right', y: 0.25 }, BOTAO, JANELA, MARGENS)).toEqual({
      position: 'TopRight',
      offsetX: 20,
      offsetY: 198,
    })
    // No pe (1), encosta na folga de baixo: o lugar de fabrica do botao.
    expect(spotCorner({ side: 'right', y: 1 }, BOTAO, JANELA, MARGENS)).toEqual({
      position: 'BottomRight',
      offsetX: 20,
      offsetY: 20,
    })
  })

  it('a altura e proporcional: a janela menor mantem o botao na mesma parte da faixa', () => {
    const grande = spotCorner({ side: 'left', y: 1 }, BOTAO, JANELA, MARGENS)
    const pequena = spotCorner({ side: 'left', y: 1 }, BOTAO, { width: 400, height: 500 }, MARGENS)
    expect(grande).toMatchObject({ position: 'BottomLeft', offsetY: 20 })
    expect(pequena).toMatchObject({ position: 'BottomLeft', offsetY: 20 })
  })

  it('soltar encosta na lateral mais perto do centro do botao, na altura em que ficou', () => {
    expect(spotFromBox({ left: 300, top: 376, ...BOTAO }, JANELA, MARGENS)).toEqual({
      side: 'left',
      y: 0.5,
    })
    expect(spotFromBox({ left: 600, top: 20, ...BOTAO }, JANELA, MARGENS)).toEqual({
      side: 'right',
      y: 0,
    })
    // Solto na folga do pe (ou alem), fica na ponta da faixa.
    expect(spotFromBox({ left: 900, top: 790, ...BOTAO }, JANELA, MARGENS)).toEqual({
      side: 'right',
      y: 1,
    })
  })

  it('soltar perto do lugar do cliente conta como voltar para ele', () => {
    // O cliente: embaixo a direita, a 20 do pe. O pe da faixa e exatamente esse lugar.
    expect(isHomeSpot({ side: 'right', y: 1 }, BOTAO, JANELA, CLIENTE)).toBe(true)
    // Do outro lado, ou longe na altura, nao.
    expect(isHomeSpot({ side: 'left', y: 1 }, BOTAO, JANELA, CLIENTE)).toBe(false)
    expect(isHomeSpot({ side: 'right', y: 0.5 }, BOTAO, JANELA, CLIENTE)).toBe(false)
  })
})
