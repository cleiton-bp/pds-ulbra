import { type ReactNode, useEffect, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { semMovimento } from '@/shared/lib/rolagemSuave'

/** Quanto dura abrir ou fechar a vaga (`duration-200`). */
const DURACAO_MS = 200

/**
 * Se a animacao acabar sem avisar (aba em segundo plano, `transitionend` que nao vem), o
 * bloco assenta assim mesmo, um pouco depois do tempo dela.
 */
const FOLGA_MS = 120

/**
 * - `fora`: nao existe na pagina;
 * - `fechado`: na pagina, sem altura (entrando, antes do primeiro quadro, ou saindo);
 * - `abrindo`: crescendo ate a altura dele;
 * - `aberto`: assentado, sem corte.
 */
type Fase = 'fora' | 'fechado' | 'abrindo' | 'aberto'

/**
 * O bloco que so existe com outra opcao ligada, como o grupo da Caixa em Textos e tema: **entra
 * e sai abrindo e fechando a propria vaga**, e o que vem embaixo desce e sobe junto, sem pulo.
 * Fechado, ele sai da pagina no fim da animacao: escondido, nao existe, nem para a busca nem
 * para o leitor de tela.
 *
 * - **O que ja aparece ao abrir a tela aparece pronto**: so a troca anima.
 * - **A vaga fechada nao ocupa nada**: a margem negativa desconta o vao da coluna dos grupos
 *   (`gap-3` do `EditorWithPreview`).
 * - **O corte (`overflow-hidden`) so vale enquanto anima**: aberto, o anel de foco do grupo
 *   passa da borda dele, e cortado ficava pela metade.
 * - **Com "reduzir movimento", entra e sai na hora.**
 */
export function Desdobra({ aberto, children }: { aberto: boolean; children: ReactNode }) {
  const [fase, setFase] = useState<Fase>(aberto ? 'aberto' : 'fora')

  useEffect(() => {
    if (semMovimento()) {
      setFase(aberto ? 'aberto' : 'fora')
      return
    }

    if (aberto) {
      let interno = 0
      let assentar = 0
      setFase((atual) => (atual === 'aberto' ? atual : 'fechado'))
      // Desenha fechado antes de abrir: sem um quadro no meio, nao ha de onde animar.
      const externo = requestAnimationFrame(() => {
        interno = requestAnimationFrame(() => {
          setFase((atual) => (atual === 'aberto' ? atual : 'abrindo'))
          assentar = window.setTimeout(
            () => setFase((atual) => (atual === 'abrindo' ? 'aberto' : atual)),
            DURACAO_MS + FOLGA_MS,
          )
        })
      })
      return () => {
        cancelAnimationFrame(externo)
        cancelAnimationFrame(interno)
        window.clearTimeout(assentar)
      }
    }

    setFase((atual) => (atual === 'fora' ? atual : 'fechado'))
    const sair = window.setTimeout(
      () => setFase((atual) => (atual === 'fechado' ? 'fora' : atual)),
      DURACAO_MS + FOLGA_MS,
    )
    return () => window.clearTimeout(sair)
  }, [aberto])

  if (fase === 'fora') return null

  const visivel = fase === 'abrindo' || fase === 'aberto'
  return (
    <div
      data-desdobra={fase}
      inert={!visivel}
      onTransitionEnd={(evento) => {
        // So a vaga deste bloco: as transicoes de dentro (o grupo abrindo) sobem ate aqui.
        if (evento.target !== evento.currentTarget) return
        if (evento.propertyName !== 'grid-template-rows') return
        setFase((atual) =>
          atual === 'abrindo' ? 'aberto' : atual === 'fechado' && !aberto ? 'fora' : atual,
        )
      }}
      className={cn(
        'grid transition-[grid-template-rows,opacity,margin-top] duration-200 ease-out motion-reduce:transition-none',
        visivel ? 'grid-rows-[1fr] opacity-100' : '-mt-3 grid-rows-[0fr] opacity-0',
      )}
    >
      <div className={cn('min-h-0', fase !== 'aberto' && 'overflow-hidden')}>{children}</div>
    </div>
  )
}
