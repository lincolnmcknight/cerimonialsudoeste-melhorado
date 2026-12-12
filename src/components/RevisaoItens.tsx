import type { Dispatch, SetStateAction } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { inputCls } from "@/components/marca";
import { addMinutes, duracaoTexto } from "@/lib/programacao";
import { cn } from "@/lib/utils";

export interface ItemRascunho {
  chave: string;
  atividade: string;
  responsavel: string;
  midia: string;
  duracao_minutos: number;
  /** A IA decidiu a duração (o print não tinha o tempo). */
  estimada: boolean;
}

let seq = 0;
export const novaChave = () => `i${++seq}`;

/** Lista editável dos itens lidos do print, para conferir antes de salvar. */
export function RevisaoItens({
  itens,
  setItens,
  horarioInicio,
}: {
  itens: ItemRascunho[];
  setItens: Dispatch<SetStateAction<ItemRascunho[]>>;
  horarioInicio: string;
}) {
  const totalMin = itens.reduce((s, i) => s + (Number(i.duracao_minutos) || 0), 0);
  const estimadas = itens.filter((i) => i.estimada).length;

  function mudarItem(chave: string, patch: Partial<ItemRascunho>) {
    setItens((l) => l.map((i) => (i.chave === chave ? { ...i, ...patch } : i)));
  }
  function moverItem(idx: number, delta: number) {
    setItens((l) => {
      const alvo = idx + delta;
      if (alvo < 0 || alvo >= l.length) return l;
      const n = [...l];
      [n[idx], n[alvo]] = [n[alvo], n[idx]];
      return n;
    });
  }

  return (
    <section aria-label="Itens lidos do print" className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="font-display text-2xl">Ordem do culto</h2>
        <span className="text-sm text-muted-foreground tabular">
          {itens.length} itens, {duracaoTexto(totalMin)}
          {horarioInicio && totalMin ? `, até ${addMinutes(horarioInicio, totalMin)}` : ""}
        </span>
      </div>
      {estimadas > 0 && (
        <p className="text-sm text-muted-foreground px-1">
          O print não tinha o tempo de {estimadas === 1 ? "1 item" : `${estimadas} itens`}. A IA estimou a duração
          (marcado como <span className="text-[#7a520c] font-medium">estimado</span>).
        </p>
      )}
      <ol className="space-y-2">
        {itens.map((it, idx) => (
          <li key={it.chave} className="bg-card border border-border rounded-xl p-3">
            <div className="flex items-start gap-2">
              <span className="w-6 pt-2.5 text-sm text-muted-foreground tabular text-right shrink-0">{idx + 1}.</span>
              <div className="flex-1 min-w-0 space-y-2">
                <input
                  value={it.atividade}
                  onChange={(e) => mudarItem(it.chave, { atividade: e.target.value })}
                  className={cn(inputCls, "mt-0 font-medium")}
                  placeholder="Atividade"
                  aria-label={`Atividade do item ${idx + 1}`}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={it.responsavel}
                    onChange={(e) => mudarItem(it.chave, { responsavel: e.target.value })}
                    className={cn(inputCls, "mt-0 text-sm")}
                    placeholder="Responsável"
                    aria-label={`Responsável do item ${idx + 1}`}
                  />
                  <input
                    value={it.midia}
                    onChange={(e) => mudarItem(it.chave, { midia: e.target.value })}
                    className={cn(inputCls, "mt-0 text-sm")}
                    placeholder="Mídia"
                    aria-label={`Mídia do item ${idx + 1}`}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={it.duracao_minutos}
                    onChange={(e) => mudarItem(it.chave, { duracao_minutos: Number(e.target.value), estimada: false })}
                    className={cn(inputCls, "mt-0 w-20 text-center tabular text-sm")}
                    aria-label={`Duração em minutos do item ${idx + 1}`}
                  />
                  <span className="text-sm text-muted-foreground">min</span>
                  {it.estimada && (
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full bg-gold/20 text-[#7a520c]"
                      title="O print não tinha o tempo deste item; a IA estimou"
                    >
                      estimado
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-col shrink-0">
                <button
                  type="button"
                  onClick={() => moverItem(idx, -1)}
                  disabled={idx === 0}
                  className="p-2 rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-30"
                  aria-label="Subir item"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => moverItem(idx, 1)}
                  disabled={idx === itens.length - 1}
                  className="p-2 rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-30"
                  aria-label="Descer item"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setItens((l) => l.filter((x) => x.chave !== it.chave))}
                  className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"
                  aria-label="Remover item"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() =>
          setItens((l) => [
            ...l,
            { chave: novaChave(), atividade: "", responsavel: "", midia: "", duracao_minutos: 5, estimada: false },
          ])
        }
        className="w-full py-3 rounded-xl border-2 border-dashed border-border text-muted-foreground hover:border-anil hover:text-anil inline-flex items-center justify-center gap-2 transition"
      >
        <Plus className="w-4 h-4" /> Adicionar item
      </button>
    </section>
  );
}
