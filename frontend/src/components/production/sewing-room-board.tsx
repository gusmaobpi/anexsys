"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/providers/session-provider";
import { describeWorkspaceError, readWorkspaceFlash } from "@/components/ui/workspace-flash";

const POLL_MS = 20000;
const LINE_ALERT_RATIO = 0.2;

type LinePhase = "waiting" | "running" | "done";
type Tone = "neutral" | "clear" | "soon" | "late";

type BoardLine = {
  id: string;
  itemNo: number;
  title: string;
  detail: string;
  grade: number | null;
  estimatedMinutes: number | null;
  phase: LinePhase;
  startedAt: string | null;
  elapsedMinutes: number | null;
  remainingMinutes: number | null;
  tone: Tone;
  blink: boolean;
};

type BoardBag = {
  orderNo: string;
  tone: "clear" | "soon" | "late";
  promisedAt: string;
  lines: BoardLine[];
};

type BoardPerson = {
  userId: string;
  displayName: string;
  initials: string;
  hasPortrait: boolean;
  active: boolean;
  pieces: number;
  points: number;
  pace: number;
  rank: number;
  bag: BoardBag | null;
};

type RankedPerson = {
  userId: string;
  displayName: string;
  initials: string;
  hasPortrait: boolean;
  active: boolean;
  pieces: number;
  points: number;
  pace: number;
  rank: number;
};

export type FloorBoard = {
  branchName: string;
  generatedAt: string;
  displayCode: string;
  leadHours: number;
  people: BoardPerson[];
  ranking: RankedPerson[];
};

function presentLine(estimatedMinutes: number | null, elapsedMinutes: number | null, phase: LinePhase) {
  if (phase === "waiting" || estimatedMinutes == null || estimatedMinutes <= 0 || elapsedMinutes == null) {
    return { tone: "neutral" as const, blink: false, remainingMinutes: null as number | null };
  }
  const remaining = estimatedMinutes - elapsedMinutes;
  if (elapsedMinutes >= estimatedMinutes) return { tone: "late" as const, blink: true, remainingMinutes: 0 };
  if (remaining <= estimatedMinutes * LINE_ALERT_RATIO) return { tone: "soon" as const, blink: false, remainingMinutes: remaining };
  return { tone: "clear" as const, blink: false, remainingMinutes: remaining };
}

function liveLine(line: BoardLine, now: Date): BoardLine {
  if (line.phase !== "running" || !line.startedAt) return line;
  const elapsed = Math.max(0, (now.getTime() - new Date(line.startedAt).getTime()) / 60000);
  return { ...line, elapsedMinutes: elapsed, ...presentLine(line.estimatedMinutes, elapsed, "running") };
}

function formatMinutes(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "";
  const rounded = Math.max(0, Math.round(value));
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  return minutes ? `${hours}h ${minutes}min` : `${hours}h`;
}

function formatPace(pace: number) {
  if (!Number.isFinite(pace) || pace <= 0) return "0 min/h";
  const rounded = pace >= 10 ? Math.round(pace) : Math.round(pace * 10) / 10;
  return `${rounded.toLocaleString("pt-BR")} min/h`;
}

function formatClock(now: Date) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(now);
}

function formatDay(now: Date) {
  const label = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(now);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatHour(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(date);
}

function orderLabel(tone: BoardBag["tone"]) {
  if (tone === "late") return "Atrasada";
  if (tone === "soon") return "Para atrasar";
  return "Em dia";
}

function lineCaption(line: BoardLine) {
  if (line.phase === "waiting") return "Na fila";
  if (line.tone === "neutral") return line.phase === "done" ? "Pronta" : "Em execução";
  if (line.tone === "late") return line.phase === "done" ? `Pronta · ${formatMinutes(line.elapsedMinutes)}` : `Estourou · ${formatMinutes(line.elapsedMinutes)}`;
  if (line.phase === "done") return `Pronta · ${formatMinutes(line.elapsedMinutes)}`;
  if (line.remainingMinutes != null) return `Faltam ${formatMinutes(line.remainingMinutes)}`;
  return "Em execução";
}

async function publicBoard(code: string): Promise<FloorBoard> {
  const response = await fetch(`/backend-api/public/floor-board/${code}`, { cache: "no-store" });
  const payload = (await response.json().catch(() => null)) as { message?: string | string[] } | FloorBoard | null;
  if (!response.ok) {
    const message = payload && "message" in payload ? payload.message : null;
    throw new Error(Array.isArray(message) ? message[0] : message || "A sala não abriu.");
  }
  return payload as FloorBoard;
}

export function SewingRoomBoard({ mode, code = "" }: { mode: "embed" | "wall"; code?: string }) {
  const { apiJson, session } = useSession();
  const branchId = session?.activeBranchId ?? "";
  const [board, setBoard] = useState<FloorBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [theater, setTheater] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (mode === "wall") {
      if (!code) {
        setError("Este endereço da sala não existe.");
        return;
      }
      const next = await publicBoard(code);
      setBoard(next);
      setError(null);
      return;
    }
    if (!branchId) {
      setError("Selecione a filial para ver a sala.");
      return;
    }
    const next = await apiJson<FloorBoard>(`/dashboard/floor-board?branchId=${branchId}`);
    setBoard(next);
    setError(null);
  }, [apiJson, branchId, code, mode]);

  const roomOpen = mode === "wall" || theater;

  useEffect(() => {
    if (!roomOpen) return;
    let cancelled = false;
    const run = () => {
      void load().catch((reason) => {
        if (!cancelled) setError(readWorkspaceFlash(describeWorkspaceError(reason, "A sala não abriu.")).text);
      });
    };
    run();
    const poll = window.setInterval(run, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [load, roomOpen]);

  useEffect(() => {
    if (!roomOpen) return;
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(tick);
  }, [roomOpen]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    function onFullscreen() {
      if (!document.fullscreenElement) setTheater(false);
    }
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, []);

  async function openTheater(node: HTMLElement | null) {
    setTheater(true);
    if (!node) return;
    try {
      await node.requestFullscreen();
    } catch {
      // O palco em tela cheia continua visível mesmo sem a API do navegador.
    }
  }

  async function copyLink() {
    if (!board?.displayCode) return;
    await navigator.clipboard.writeText(`${window.location.origin}/sala/${board.displayCode}`);
    setNotice("Endereço da TV copiado.");
  }

  async function rotateLink() {
    if (!branchId) return;
    const next = await apiJson<{ displayCode: string }>(`/dashboard/floor-board/code?branchId=${branchId}`, { method: "POST" });
    setBoard((current) => (current ? { ...current, displayCode: next.displayCode } : current));
    setNotice("Novo endereço gerado. O anterior deixou de abrir.");
  }

  const stageClass = mode === "wall" ? "sala sala--wall" : theater ? "sala sala--wall sala--theater" : "sala sala--inset";
  const face = (
    <BoardFace
      board={board}
      error={error}
      mode={mode}
      now={now}
      onClose={theater ? () => void document.exitFullscreen().catch(() => setTheater(false)) : undefined}
      onCopy={theater ? () => void copyLink() : undefined}
      onFullscreen={(node) => void openTheater(node)}
      onRotate={theater ? () => void rotateLink().catch((reason) => setError(readWorkspaceFlash(describeWorkspaceError(reason, "O endereço não foi trocado.")).text)) : undefined}
      theater={theater}
    />
  );

  if (mode === "wall") {
    return (
      <div className={stageClass}>
        {notice ? <p className="sala__notice">{notice}</p> : null}
        {face}
      </div>
    );
  }

  return (
    <>
      <button className="button-secondary sala-launch" onClick={() => setTheater(true)} type="button">
        Sala das Costureiras
      </button>
      {theater ? <div className={stageClass}>{notice ? <p className="sala__notice">{notice}</p> : null}{face}</div> : null}
    </>
  );
}

function BoardFace({
  board,
  error,
  mode,
  now,
  onClose,
  onCopy,
  onFullscreen,
  onRotate,
  theater,
}: {
  board: FloorBoard | null;
  error: string | null;
  mode: "embed" | "wall";
  now: Date;
  onClose?: () => void;
  onCopy?: () => void;
  onFullscreen: (node: HTMLElement | null) => void;
  onRotate?: () => void;
  theater: boolean;
}) {
  return (
    <>
      <header className="sala__mast">
        <div className="sala__brand">
          <p className="sala__kicker">Sala das costureiras</p>
          <h1>{board?.branchName ?? (error ? "Sala encerrada" : "Ateliê")}</h1>
        </div>
        <p className="sala__live">
          <i />
          Ao vivo
        </p>
        <div className="sala__clock">
          <strong>{formatClock(now)}</strong>
          <span>{formatDay(now)}</span>
        </div>
        <div className="sala__mast-actions">
          {onCopy ? (
            <button className="sala__ghost" disabled={!board} onClick={onCopy} type="button">
              Endereço da TV
            </button>
          ) : null}
          {onRotate ? (
            <button className="sala__ghost" disabled={!board} onClick={onRotate} type="button">
              Gerar outro endereço
            </button>
          ) : null}
          {mode === "wall" || theater ? (
            <button className="sala__ghost" onClick={(event) => onFullscreen(event.currentTarget.closest(".sala"))} type="button">
              Tela cheia
            </button>
          ) : null}
          {onClose ? (
            <button className="sala__ghost" onClick={onClose} type="button">
              Fechar
            </button>
          ) : null}
        </div>
      </header>
      {error && board ? <p className="sala__error">{error}</p> : null}
      {!board && !error ? <p className="sala__waiting">Abrindo a sala…</p> : null}
      {!board && error ? (
        <div className="sala-empty">
          <h2>{error}</h2>
          <p>Peça um endereço novo no painel. O link antigo deixa de abrir quando ele é trocado.</p>
        </div>
      ) : null}
      {board ? (
        <div className="sala__stage">
          <aside className="sala__rank">
            <p className="sala__kicker">Ritmo do dia</p>
            {board.ranking.length === 0 ? <p className="sala__quiet">O ranking começa no primeiro Terminei.</p> : null}
            <ol>
              {board.ranking.map((person) => (
                <li key={person.userId} className={person.rank === 1 ? "is-first" : undefined}>
                  <span>{String(person.rank).padStart(2, "0")}</span>
                  <div>
                    <strong>{person.displayName}</strong>
                    <small>
                      {person.pieces} {person.pieces === 1 ? "peça" : "peças"} · {formatPace(person.pace)}
                      {person.active ? "" : " · saiu"}
                    </small>
                  </div>
                </li>
              ))}
            </ol>
          </aside>
          <div className="sala__floor">
            {board.people.length === 0 ? (
              <div className="sala-empty">
                <p className="sala__kicker">Sala em silêncio</p>
                <h2>Ninguém fez check-in</h2>
                <p>O retrato aparece quando a costureira entra. A ordem entra no cartão quando ela pega a sacola.</p>
              </div>
            ) : (
              board.people.map((person) => <PersonCard code={board.displayCode} key={person.userId} now={now} person={person} />)
            )}
          </div>
        </div>
      ) : null}
      {board ? (
        <footer className="sala__foot">
          <span>{`Prazo amarelo nas últimas ${board.leadHours} h`}</span>
          <span>Peça amarela nos últimos 20% do grau</span>
          <span>Ritmo = minutos de grau ÷ horas desde o check-in</span>
        </footer>
      ) : null}
    </>
  );
}

function PersonCard({ person, code, now }: { person: BoardPerson; code: string; now: Date }) {
  const tone = person.bag?.tone ?? "idle";
  return (
    <article className={`sala-card sala-card--${tone}${person.bag?.tone === "late" ? " sala-card--pulse" : ""}`}>
      <div className="sala-card__index">{String(person.rank).padStart(2, "0")}</div>
      <header className="sala-card__head">
        <span className="sala-portrait">
          <span>{person.initials}</span>
          {person.hasPortrait ? (
            <img
              alt=""
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
              src={`/backend-api/public/floor-board/${code}/portrait/${person.userId}`}
            />
          ) : null}
        </span>
        <div>
          <h2>{person.displayName}</h2>
          <p>
            {person.pieces} {person.pieces === 1 ? "peça pronta" : "peças prontas"}
            <span>{formatPace(person.pace)}</span>
          </p>
        </div>
      </header>
      {person.bag ? (
        <>
          <div className={`sala-plate sala-plate--${person.bag.tone}`}>
            <strong>{person.bag.orderNo}</strong>
            <span>
              {orderLabel(person.bag.tone)} · até {formatHour(person.bag.promisedAt)}
            </span>
          </div>
          <ul className="sala-lines">
            {person.bag.lines.map((line) => {
              const live = liveLine(line, now);
              const progress =
                live.phase === "running" && live.estimatedMinutes && live.elapsedMinutes != null
                  ? Math.min(100, (live.elapsedMinutes / live.estimatedMinutes) * 100)
                  : null;
              return (
                <li key={live.id} className={`sala-line sala-line--${live.tone}${live.blink ? " sala-line--blink" : ""}`}>
                  <span className="sala-line__no">{String(live.itemNo).padStart(2, "0")}</span>
                  <div>
                    <strong>{live.title}</strong>
                    {live.detail ? <small>{live.detail}</small> : null}
                    {progress != null ? (
                      <i className="sala-line__meter">
                        <b style={{ width: `${progress}%` }} />
                      </i>
                    ) : null}
                  </div>
                  <em>
                    {live.grade ? `Grau ${live.grade}` : "Sem grau"}
                    <span>{lineCaption(live)}</span>
                  </em>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="sala-plate sala-plate--idle">
          <strong>Livre</strong>
          <span>Pronta para a próxima sacola</span>
        </div>
      )}
    </article>
  );
}
