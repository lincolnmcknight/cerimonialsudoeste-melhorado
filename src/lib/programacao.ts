import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";

export const TIPOS_CULTO = [
  { value: "sabado_manha", label: "Sábado de manhã", inicio: "09:00", titulo: "Culto de Sábado" },
  { value: "culto_ja", label: "Culto JA", inicio: "17:00", titulo: "Culto JA" },
  { value: "domingo", label: "Domingo", inicio: "19:00", titulo: "Culto de Domingo" },
  { value: "quarta_feira", label: "Quarta-feira", inicio: "19:30", titulo: "Culto de Quarta-feira" },
  { value: "semana_oracao", label: "Semana de oração", inicio: "19:30", titulo: "Semana de Oração" },
  { value: "evento_especial", label: "Evento especial", inicio: "19:00", titulo: "" },
] as const;

export type TipoCulto = (typeof TIPOS_CULTO)[number]["value"];

export function tipoLabel(value: string): string {
  return TIPOS_CULTO.find((t) => t.value === value)?.label ?? value;
}

export function tipoInfo(value: string) {
  return TIPOS_CULTO.find((t) => t.value === value);
}

/** Itens que se repetem em quase todo culto — atalhos no editor. */
export const ITENS_COMUNS: { atividade: string; duracao: number }[] = [
  { atividade: "Prelúdio", duracao: 5 },
  { atividade: "Boas-vindas", duracao: 3 },
  { atividade: "Hino de abertura", duracao: 5 },
  { atividade: "Oração", duracao: 3 },
  { atividade: "Leitura bíblica", duracao: 3 },
  { atividade: "Louvor congregacional", duracao: 15 },
  { atividade: "Momento infantil", duracao: 10 },
  { atividade: "Ofertório", duracao: 5 },
  { atividade: "Louvor especial", duracao: 5 },
  { atividade: "Sermão", duracao: 40 },
  { atividade: "Hino final", duracao: 5 },
  { atividade: "Oração final", duracao: 3 },
  { atividade: "Avisos", duracao: 5 },
];

/** Data local (não UTC) no formato AAAA-MM-DD. */
export function todayISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Soma dias a uma data AAAA-MM-DD sem passar por UTC. */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return todayISO(new Date(y, m - 1, d + days));
}

export function dataLonga(iso: string): string {
  const s = format(parseISO(iso), "EEEE, d 'de' MMMM", { locale: ptBR });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function dataCurta(iso: string): string {
  return format(parseISO(iso), "d MMM", { locale: ptBR });
}

/** Add minutes to a HH:MM(:SS) time string, returning HH:MM */
export function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const nh = Math.floor(total / 60) % 24;
  const nm = ((total % 60) + 60) % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

export function fmtTime(time?: string | null): string {
  if (!time) return "";
  const [h, m] = time.split(":");
  return `${h}:${m}`;
}

/** "HH:MM" → minutos desde a meia-noite */
export function toMinutes(time?: string | null): number {
  if (!time) return 0;
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function duracaoTexto(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

export interface ProgItemLike {
  duracao_minutos: number;
  ordem: number;
}

/** Recompute estimated start time for each item based on order + duration */
export function recalcularHorarios<T extends ProgItemLike>(
  itens: T[],
  inicio: string,
): (T & { horario_estimado: string })[] {
  const sorted = [...itens].sort((a, b) => a.ordem - b.ordem);
  let cursor = inicio;
  return sorted.map((it) => {
    const horario = cursor;
    cursor = addMinutes(cursor, it.duracao_minutos);
    return { ...it, horario_estimado: horario };
  });
}

/**
 * Data (AAAA-MM-DD), minutos do dia (inteiro), minutos exatos (com segundos) e hora "HH:MM:SS"
 * no fuso de Brasília, seja qual for o fuso do aparelho.
 */
export function relogioBrasilia(d = new Date()): { data: string; minutos: number; minutosExatos: number; hora: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const minutos = Number(p.hour) * 60 + Number(p.minute);
  return {
    data: `${p.year}-${p.month}-${p.day}`,
    minutos,
    minutosExatos: minutos + Number(p.second) / 60,
    hora: `${p.hour}:${p.minute}:${p.second}`,
  };
}

/** Depois de quanto tempo do término a programação some da tela inicial. */
export const SOME_DA_INICIAL_MIN = 60;

/** "HH:MM" ou "HH:MM:SS" em minutos do dia (com fração dos segundos). */
const emMinutos = (t: string) => {
  const [h, m, s = 0] = t.split(":").map(Number);
  return h * 60 + m + s / 60;
};

/**
 * Término da programação em minutos do dia (pode passar de 1440 se virar a meia-noite):
 * fim do último item; o horário real marcado vale mais que o estimado.
 * null quando não há itens com horário.
 */
export function terminoEmMinutos(
  itens: { ordem: number; horario_estimado: string | null; horario_real?: string | null; duracao_minutos: number }[],
): number | null {
  const ultimo = [...itens].sort((a, b) => a.ordem - b.ordem).at(-1);
  const inicio = ultimo?.horario_real ?? ultimo?.horario_estimado;
  if (!ultimo || !inicio) return null;
  return emMinutos(inicio) + ultimo.duracao_minutos;
}

/** A programação de hoje já passou de 1 h depois do término (fuso de Brasília)? */
export function saiuDaInicial(
  itens: Parameters<typeof terminoEmMinutos>[0],
  agora = new Date(),
): boolean {
  const fim = terminoEmMinutos(itens);
  if (fim === null) return false;
  return relogioBrasilia(agora).minutos >= fim + SOME_DA_INICIAL_MIN;
}

/**
 * O item que a cerimonialista marcou como começado ("Começou agora") e que ainda está em andamento,
 * para mostrar ao público. Só no dia da programação (fuso de Brasília). É o último item, pela ordem,
 * com horário real; vale só pela duração do item, contada do momento em que foi marcado (se ela
 * esquecer de marcar o próximo, o destaque some sozinho). null se nada foi marcado ou se já acabou.
 */
export function itemAcontecendo<
  T extends { ordem: number; horario_real?: string | null; duracao_minutos: number },
>(itens: T[], dataISO: string, agora = new Date()): T | null {
  const relogio = relogioBrasilia(agora);
  if (dataISO !== relogio.data) return null;
  const ordenados = [...itens].sort((a, b) => a.ordem - b.ordem);
  let idx = -1;
  ordenados.forEach((it, i) => {
    if (it.horario_real) idx = i;
  });
  if (idx < 0) return null;
  const atual = ordenados[idx];
  const inicio = emMinutos(atual.horario_real!);
  const ate = inicio + atual.duracao_minutos;
  return relogio.minutosExatos >= inicio && relogio.minutosExatos < ate ? atual : null;
}

/** Hora atual "HH:MM:SS" no fuso de Brasília (para marcar o início real de um item). */
export function horaAgora(d = new Date()): string {
  return relogioBrasilia(d).hora;
}

/** Até quantos minutos de diferença o culto ainda está "no horário". */
export const TOLERANCIA_MIN = 2;
/** A partir de quantos minutos de atraso o alerta fica vermelho. */
export const ATRASO_GRAVE_MIN = 5;
/** Quanto tempo depois do fim esperado o painel de horário ainda aparece. */
const MARGEM_FIM_MIN = 30;

export type SituacaoTempo = "no_horario" | "adiantado" | "atrasado" | "atrasado_grave";

export function situacaoDe(diffMin: number): SituacaoTempo {
  if (diffMin < -TOLERANCIA_MIN) return "adiantado";
  if (diffMin <= TOLERANCIA_MIN) return "no_horario";
  return diffMin <= ATRASO_GRAVE_MIN ? "atrasado" : "atrasado_grave";
}

/** "+4 min", "−2 min", "0 min" */
export function diffTexto(diffMin: number): string {
  if (diffMin > 0) return `+${diffMin} min`;
  if (diffMin < 0) return `−${Math.abs(diffMin)} min`;
  return "0 min";
}

interface ItemTempo {
  id: string;
  ordem: number;
  duracao_minutos: number;
  horario_estimado: string | null;
  horario_real: string | null;
}

export interface Acompanhamento<T> {
  /** Item em que o culto deveria estar agora, pelo relógio e pela programação. */
  previstoAgoraId: string | null;
  /** Último item marcado como iniciado (onde o culto realmente está). */
  emAndamento: T | null;
  /** Próximo item a ser marcado como iniciado. */
  proximo: T | null;
  /** Atraso projetado, em minutos (negativo = adiantado). null antes do culto começar. */
  atrasoMin: number | null;
  situacao: SituacaoTempo | null;
  /** Já passou da hora de início, mas nenhum item foi marcado. */
  semMarcacao: boolean;
  /** O culto já terminou: o painel não precisa mais aparecer. */
  encerrado: boolean;
  terminoProgramado: string | null;
  terminoPrevisto: string | null;
  /** Diferença entre o início real e o estimado de cada item já marcado. */
  diffPorItem: Record<string, number>;
}

/**
 * Compara a programação com o que de fato aconteceu (horario_real de cada
 * item) para dizer se o culto está no horário, adiantado ou atrasado.
 *
 * O atraso projetado considera o item em andamento: se ele começou 3 min
 * depois do previsto, o próximo começa 3 min atrasado; se ele está passando
 * da sua duração, cada minuto a mais soma ao atraso.
 */
export function acompanharTempo<T extends ItemTempo>(itens: T[], agora: Date): Acompanhamento<T> {
  const lista = [...itens].sort((a, b) => a.ordem - b.ordem);
  const min = agora.getHours() * 60 + agora.getMinutes();

  const previsto = lista.find((i) => {
    const ini = toMinutes(i.horario_estimado);
    return min >= ini && min < ini + i.duracao_minutos;
  });

  const diffPorItem: Record<string, number> = {};
  lista.forEach((i) => {
    if (i.horario_real && i.horario_estimado) {
      diffPorItem[i.id] = toMinutes(i.horario_real) - toMinutes(i.horario_estimado);
    }
  });

  let idxAtual = -1;
  lista.forEach((i, idx) => {
    if (i.horario_real) idxAtual = idx;
  });
  const emAndamento = idxAtual >= 0 ? lista[idxAtual] : null;
  const proximo = lista[idxAtual + 1] ?? null;

  const ultimo = lista[lista.length - 1];
  const fimProgramadoMin = ultimo?.horario_estimado ? toMinutes(ultimo.horario_estimado) + ultimo.duracao_minutos : null;
  const terminoProgramado = ultimo?.horario_estimado ? addMinutes(ultimo.horario_estimado, ultimo.duracao_minutos) : null;

  let atrasoMin: number | null = null;
  let semMarcacao = false;
  let encerrado = false;
  if (emAndamento?.horario_real && emAndamento.horario_estimado) {
    const ini = toMinutes(emAndamento.horario_real);
    const fimEstimado = toMinutes(emAndamento.horario_estimado) + emAndamento.duracao_minutos;
    const fimReal = Math.max(ini + emAndamento.duracao_minutos, min);
    atrasoMin = fimReal - fimEstimado;
    // Terminou: passou meia hora do fim esperado, contando o atraso com que o
    // último item marcado começou (sem somar o tempo que o relógio correu depois).
    const atrasoInicio = ini - toMinutes(emAndamento.horario_estimado);
    encerrado = fimProgramadoMin !== null && min > fimProgramadoMin + Math.max(atrasoInicio, 0) + MARGEM_FIM_MIN;
  } else if (lista[0]?.horario_estimado && min >= toMinutes(lista[0].horario_estimado)) {
    if (fimProgramadoMin !== null && min >= fimProgramadoMin) {
      // Ninguém marcou nada e já passou do horário de terminar: o culto acabou.
      encerrado = true;
    } else {
      // O culto já deveria ter começado e ninguém marcou o início.
      semMarcacao = true;
      atrasoMin = min - toMinutes(lista[0].horario_estimado);
    }
  }

  return {
    previstoAgoraId: previsto?.id ?? null,
    emAndamento,
    proximo,
    atrasoMin,
    situacao: atrasoMin === null ? null : situacaoDe(atrasoMin),
    semMarcacao,
    encerrado,
    terminoProgramado,
    terminoPrevisto:
      atrasoMin !== null && fimProgramadoMin !== null && terminoProgramado
        ? addMinutes(terminoProgramado, atrasoMin)
        : terminoProgramado,
    diffPorItem,
  };
}

export type EstadoItem = "passado" | "agora" | "futuro";

/**
 * Para a programação de hoje, diz em que ponto do culto estamos,
 * com base no horário estimado e na duração de cada item.
 */
export function estadoDosItens<T extends { id: string; horario_estimado: string | null; duracao_minutos: number }>(
  itens: T[],
  dataISO: string,
  agora: Date,
): Record<string, EstadoItem> {
  const out: Record<string, EstadoItem> = {};
  const hoje = todayISO(agora);
  if (dataISO !== hoje) {
    const futuro = dataISO > hoje;
    itens.forEach((i) => (out[i.id] = futuro ? "futuro" : "passado"));
    return out;
  }
  const min = agora.getHours() * 60 + agora.getMinutes();
  itens.forEach((i) => {
    const ini = toMinutes(i.horario_estimado);
    const fim = ini + i.duracao_minutos;
    out[i.id] = min >= fim ? "passado" : min >= ini ? "agora" : "futuro";
  });
  return out;
}
