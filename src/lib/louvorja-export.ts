/**
 * Integração com o LouvorJA clássico do PC da projeção.
 *
 * O site não consegue gravar na liturgia do LouvorJA: isso é feito pelo
 * programa "Preparar culto" (tools/preparar-culto), instalado uma vez no PC da
 * projeção. O instalador registra o link `louvorja-culto://`, então o botão do
 * site só precisa abrir esse link com o id da programação. O programa busca a
 * programação publicada, monta a liturgia (hinos, Informativo Mundial, Provai e
 * Vede, Letras Modificadas), mostra o resumo e grava no dia da semana do culto
 * depois da confirmação do técnico.
 */

/** Pacote de instalação do "Preparar culto" (servido de /public). */
export const INSTALADOR_LOUVORJA = "/louvorja/preparar-culto.zip";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Abre o "Preparar culto" do PC com a programação indicada. */
export function enviarParaLouvorJA(programacaoId: string): void {
  if (!UUID.test(programacaoId)) throw new Error("Programação inválida.");
  window.location.href = `louvorja-culto://preparar/${programacaoId}`;
}
