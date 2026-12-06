"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/providers/session-provider";
import { describeWorkspaceError, readWorkspaceFlash } from "@/components/ui/workspace-flash";

const POLL_MS = 5000;

type ExpeditionLine = {
  id: string;
  itemNo: number;
  title: string;
  detail: string;
};

type ExpeditionBag = {
  serviceOrderId: string;
  orderNo: string;
  customerName: string;
  promisedAt: string;
  locationLabel: string;
  notice: string | null;
  lines: ExpeditionLine[];
};

type ExpeditionCall = {
  id: string;
  serviceOrderId: string;
  calledAt: string;
  notice: string | null;
  bags: ExpeditionBag[];
};

type ExpeditionBoard = {
  branchName: string;
  generatedAt: string;
  displayCode: string;
  ready: ExpeditionBag[];
  overdue: ExpeditionBag[];
  calls: ExpeditionCall[];
};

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

function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

async function publicBoard(code: string): Promise<ExpeditionBoard> {
  const response = await fetch(`/backend-api/public/expedition-board/${code}`, { cache: "no-store" });
  const payload = (await response.json().catch(() => null)) as { message?: string | string[] } | ExpeditionBoard | null;
  if (!response.ok) {
    const message = payload && "message" in payload ? payload.message : null;
    throw new Error(Array.isArray(message) ? message[0] : message || "A sala não abriu.");
  }
  return payload as ExpeditionBoard;
}

function ring(ctx: AudioContext) {
  const start = ctx.currentTime;
  [784, 988, 1318].forEach((freq, index) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const at = start + index * 0.16;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.18, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.6);
  });
}

export function ExpeditionRoom({ mode, code = "" }: { mode: "embed" | "wall"; code?: string }) {
  const { apiJson, session } = useSession();
  const branchId = session?.activeBranchId ?? "";
  const [board, setBoard] = useState<ExpeditionBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [theater, setTheater] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [soundOn, setSoundOn] = useState(false);
  const seen = useRef(new Set<string>());
  const audio = useRef<AudioContext | null>(null);

  const load = useCallback(async () => {
    if (mode === "wall") {
      if (!code) {
        setError("Este endereço da sala não existe.");
        return;
      }
      setBoard(await publicBoard(code));
      setError(null);
      return;
    }
    if (!branchId) {
      setError("Selecione a filial para ver a sala.");
      return;
    }
    setBoard(await apiJson<ExpeditionBoard>(`/dashboard/expedition-board?branchId=${branchId}`));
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

  useEffect(() => {
    if (!board) return;
    const fresh = board.calls.filter((call) => !seen.current.has(call.id));
    for (const call of board.calls) seen.current.add(call.id);
    if (soundOn && fresh.length && audio.current) ring(audio.current);
  }, [board, soundOn]);

  async function openTheater(node: HTMLElement | null) {
    setTheater(true);
    if (!node) return;
    try {
      await node.requestFullscreen();
    } catch {
      // O palco continua visível mesmo sem a API de tela cheia.
    }
  }

  async function copyLink() {
    if (!board?.displayCode) return;
    await navigator.clipboard.writeText(`${window.location.origin}/expedicao/${board.displayCode}`);
    setNotice("Endereço da TV copiado.");
  }

  async function rotateLink() {
    if (!branchId) return;
    const next = await apiJson<{ displayCode: string }>(`/dashboard/expedition-board/code?branchId=${branchId}`, { method: "POST" });
    setBoard((current) => (current ? { ...current, displayCode: next.displayCode } : current));
    setNotice("Novo endereço gerado. O anterior deixou de abrir.");
  }

  function unlockSound() {
    const ctx = audio.current ?? new AudioContext();
    audio.current = ctx;
    void ctx.resume().then(() => setSoundOn(true));
  }

  const stageClass = mode === "wall" ? "sala sala--wall sala--expedition" : theater ? "sala sala--wall sala--theater sala--expedition" : "sala sala--inset";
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
      onUnlock={unlockSound}
      soundOn={soundOn}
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
        Sala da Expedição
      </button>
      {theater ? (
        <div className={stageClass}>
          {notice ? <p className="sala__notice">{notice}</p> : null}
          {face}
        </div>
      ) : null}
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
  onUnlock,
  soundOn,
  theater,
}: {
  board: ExpeditionBoard | null;
  error: string | null;
  mode: "embed" | "wall";
  now: Date;
  onClose?: () => void;
  onCopy?: () => void;
  onFullscreen: (node: HTMLElement | null) => void;
  onRotate?: () => void;
  onUnlock: () => void;
  soundOn: boolean;
  theater: boolean;
}) {
  const calling = board?.calls.length ?? 0;
  return (
    <>
      <header className="sala__mast">
        <div className="sala__brand">
          <p className="sala__kicker">Sala da expedição</p>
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
          <button className={`sala__ghost${soundOn ? "" : " exp-bell"}`} onClick={onUnlock} type="button">
            {soundOn ? "Sino ligado" : "Ativar o sino"}
          </button>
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
        <div className="exp-stage">
          {board.calls.map((call, index) => (
            <article className={`exp-call${index === 0 ? " exp-call--hero" : ""}`} key={call.id}>
              <p className="sala__kicker">Chamado · {formatWhen(call.calledAt)}</p>
              <div className="exp-call__bags">
                {call.bags.map((bag) => (
                  <div key={bag.serviceOrderId}>
                    <strong>{bag.orderNo}</strong>
                    <span>{bag.customerName}</span>
                    <em>{bag.locationLabel}</em>
                    <BagLines bag={bag} />
                  </div>
                ))}
              </div>
              {call.notice ? <p className="exp-note">{call.notice}</p> : null}
            </article>
          ))}
          <div className="exp-columns">
            <BagColumn empty="Nenhuma sacola aguardando o cliente." kicker="Prontas para entrega" rows={board.ready} tone="ready" />
            <BagColumn empty="Ninguém passou do horário." kicker="Não veio buscar" rows={board.overdue} tone="overdue" />
          </div>
        </div>
      ) : null}
      {board ? (
        <footer className="sala__foot">
          <span>{board.ready.length} {board.ready.length === 1 ? "pronta" : "prontas"}</span>
          <span>{board.overdue.length} {board.overdue.length === 1 ? "não veio buscar" : "não vieram buscar"}</span>
          <span>{calling} {calling === 1 ? "chamado" : "chamados"}</span>
          <span>Um toque libera o sino. Os chamados seguintes tocam sozinhos.</span>
        </footer>
      ) : null}
    </>
  );
}

function BagColumn({
  kicker,
  rows,
  empty,
  tone,
}: {
  kicker: string;
  rows: ExpeditionBag[];
  empty: string;
  tone: "ready" | "overdue";
}) {
  return (
    <section className={`exp-column exp-column--${tone}`}>
      <p className="sala__kicker">
        {kicker}
        <span>{String(rows.length).padStart(2, "0")}</span>
      </p>
      {rows.length === 0 ? <p className="sala__quiet">{empty}</p> : null}
      <div className="exp-list">
        {rows.map((bag) => (
          <article className="exp-row" key={bag.serviceOrderId}>
            <header>
              <strong>{bag.orderNo}</strong>
              <span>{formatWhen(bag.promisedAt)}</span>
            </header>
            <p>{bag.customerName}</p>
            <em>{bag.locationLabel}</em>
            <BagLines bag={bag} />
            {bag.notice ? <small className="exp-note">{bag.notice}</small> : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function BagLines({ bag }: { bag: ExpeditionBag }) {
  if (bag.lines.length === 0) return null;
  return (
    <ul>
      {bag.lines.map((line) => (
        <li key={line.id}>
          <span>{String(line.itemNo).padStart(2, "0")}</span>
          <div>
            <strong>{line.title}</strong>
            {line.detail ? <small>{line.detail}</small> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
