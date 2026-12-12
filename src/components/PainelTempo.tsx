import { CirclePlay } from "lucide-react";
import { botaoPrimario } from "@/components/marca";
import {
  TOLERANCIA_MIN,
  fmtTime,
  situacaoDe,
  type Acompanhamento,
  type SituacaoTempo,
} from "@/lib/programacao";
import { cn } from "@/lib/utils";

export const CORES_SITUACAO: Record<SituacaoTempo, { painel: string; selo: string }> = {
  no_horario: { painel: "bg-[#e7f6ec] border-[#9fd8b2] text-[#14532d]", selo: "bg-[#e7f6ec] text-[#166534]" },
  adiantado: { painel: "bg-[#e8effb] border-[#a9bfe8] text-[#1e3a8a]", selo: "bg-[#e8effb] text-[#1e40af]" },
  atrasado: { painel: "bg-[#fdf3dc] border-[#ecc97a] text-[#713f12]", selo: "bg-[#fdf3dc] text-[#854d0e]" },
  atrasado_grave: { painel: "bg-[#fde8e8] border-[#f1a9a9] text-[#7f1d1d]", selo: "bg-[#fde8e8] text-[#991b1b]" },
};

function tituloSituacao(atraso: number): string {
  const s = situacaoDe(atraso);
  const n = Math.abs(atraso);
  if (s === "no_horario") return "No horário";
  if (s === "adiantado") return `Adiantado ${n} min`;
  return `Atrasado ${n} min`;
}

interface ItemPainel {
  atividade: string;
  horario_estimado: string | null;
  horario_real: string | null;
}

/**
 * Painel do dia do culto: compara o que está acontecendo com a programação
 * e mostra a previsão de término, para a cerimonialista segurar o tempo.
 */
export function PainelTempo<T extends ItemPainel>({
  tempo,
  onComecou,
}: {
  tempo: Acompanhamento<T>;
  onComecou: (it: T) => void;
}) {
  const { atrasoMin, situacao, emAndamento, proximo, semMarcacao, terminoPrevisto, terminoProgramado } = tempo;
  const cores = situacao ? CORES_SITUACAO[situacao].painel : "bg-card border-border text-foreground";

  return (
    <div className={cn("mb-4 rounded-2xl border px-4 py-3.5", cores)} role="status" aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium opacity-75">Acompanhamento do horário</div>
          <div className="font-display text-2xl leading-tight mt-0.5">
            {atrasoMin === null ? "O culto ainda não começou" : tituloSituacao(atrasoMin)}
          </div>
        </div>
        {terminoProgramado && (
          <div className="text-right shrink-0">
            <div className="text-xs opacity-75">Término previsto</div>
            <div className="font-display text-2xl leading-tight tabular">{terminoPrevisto}</div>
            {terminoPrevisto !== terminoProgramado && (
              <div className="text-xs opacity-75 tabular">programado {terminoProgramado}</div>
            )}
          </div>
        )}
      </div>

      <div className="text-sm mt-2 space-y-1">
        {semMarcacao && (
          <p>
            Já passou da hora de começar e nenhum item foi marcado. Quando o primeiro item começar, toque em
            “Começou agora”.
          </p>
        )}
        {emAndamento?.horario_real && (
          <p>
            Em andamento: <strong className="font-semibold">{emAndamento.atividade}</strong>, desde{" "}
            {fmtTime(emAndamento.horario_real)} (previsto {fmtTime(emAndamento.horario_estimado)}).
          </p>
        )}
        {atrasoMin !== null && atrasoMin > TOLERANCIA_MIN && proximo && (
          <p className="font-medium">Para terminar no horário, tire {atrasoMin} min dos próximos itens.</p>
        )}
        {atrasoMin !== null && atrasoMin < -TOLERANCIA_MIN && <p>Há {Math.abs(atrasoMin)} min de folga.</p>}
        {atrasoMin === null && (
          <p className="text-muted-foreground">
            Quando cada item começar, toque em “Começou agora” (ou inicie o cronômetro dele). Assim o app compara com
            o horário previsto.
          </p>
        )}
      </div>

      {proximo && (
        <button
          onClick={() => onComecou(proximo)}
          className={cn(botaoPrimario, "w-full mt-3 py-3 justify-center text-sm")}
        >
          <CirclePlay className="w-4 h-4 shrink-0" />
          <span className="truncate">Começou agora: {proximo.atividade}</span>
        </button>
      )}
    </div>
  );
}
