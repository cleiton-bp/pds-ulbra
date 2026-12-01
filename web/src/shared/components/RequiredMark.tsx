/**
 * O asterisco vermelho de campo obrigatorio, **o mesmo em todo lugar**: o titulo do
 * formulario quando o projeto o pede, a nota quando o Encerramento a exige, o motivo da
 * reabertura quando ele e pedido. Quem relata ve de relance o que precisa responder antes
 * de enviar, em vez de descobrir pelo botao que nao anda.
 *
 * O asterisco e so para o olho. Para o leitor de tela vai a palavra: o campo com `required`
 * ja e anunciado como obrigatorio, e o que nao tem (a escala de estrelas) leva `texto`.
 */
export function RequiredMark({ texto }: { texto?: string }) {
  return (
    <>
      <span aria-hidden="true" className="ml-0.5 text-error-fg">
        *
      </span>
      {texto && <span className="sr-only"> ({texto})</span>}
    </>
  )
}
