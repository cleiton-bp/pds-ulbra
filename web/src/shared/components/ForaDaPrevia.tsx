import type { ReactNode } from 'react'
import { EyeIcon } from '@/shared/components/EyeIcon'

/**
 * O aviso de que **a parte que se está mudando não aparece na prévia agora**, com o porquê e,
 * quando há, o que ligar para ela aparecer. Fica no alto da prévia, no lugar da frase do que
 * olhar: sem ele, o grupo aberto não contornava nada, e quem configurava não sabia se a prévia
 * tinha falhado ou se a parte nem existia no formulário.
 *
 * O texto é uma frase só, como todo texto de tela. O contorno tracejado é o mesmo do campo que
 * não aparece (o desenho do "Escondido" em Textos e tema), e o aviso entra devagar
 * (`animate-materializa`). `acao`, quando vem, é um botão pequeno à direita, como o "Ver no
 * celular" de O botão.
 */
export function ForaDaPrevia({ children, acao }: { children: ReactNode; acao?: ReactNode }) {
  return (
    <div
      role="status"
      className="mb-3 flex animate-materializa items-start gap-2.5 rounded-lg border border-border border-dashed bg-surface px-3 py-2"
    >
      <EyeIcon off className="mt-1 size-3.5 text-fg-muted" />
      <p className="min-w-0 flex-1 text-detail text-fg leading-relaxed">{children}</p>
      {acao && <div className="flex-none self-center">{acao}</div>}
    </div>
  )
}

/** O que a tela diz quando a parte do grupo aberto não aparece na prévia. */
export interface MotivoForaDaPrevia {
  /** O porquê, e o que ligar para ver, numa frase. */
  texto: ReactNode
  /** Um botão que leva a parte para a prévia, como trocar para o celular. */
  acao?: ReactNode
}
