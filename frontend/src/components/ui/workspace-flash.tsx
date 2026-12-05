"use client";

import { useEffect, useState } from "react";

export type FlashTone = "error" | "ok" | "warning";
export type VisualFlashTone = "error" | "ok" | "warning";

const CRITICAL_MARK = "\u2060";

export function criticalNotice(message: string): string {
  return message.startsWith(CRITICAL_MARK) ? message : `${CRITICAL_MARK}${message}`;
}

export function readWorkspaceFlash(message: string): { text: string; blocking: boolean } {
  if (message.startsWith(CRITICAL_MARK)) {
    return { text: message.slice(CRITICAL_MARK.length), blocking: true };
  }
  return { text: message, blocking: false };
}

const ERROR_HINTS = [
  "não pôde",
  "não puderam",
  "não foi",
  "não foram",
  "grande demais",
  "não é possível",
  "não foi possível",
  "já existe",
  "already exists",
  "could not",
  "cannot read",
  "undefined",
  "typeerror",
  "internal server",
  "failed",
  "informe ",
  "revise ",
  "obrigatór",
  "inválid",
  "não encontrado",
  "erro",
  "incompleto",
  "não existe",
];

const WARNING_HINTS = [
  "aguardando maquininha",
  "consulta a maquininha",
  "tempo de espera acabou",
  "atenção",
  "parcial",
  "estorno",
  "permanece parcial",
];

const SUCCESS_HINTS = [
  "com sucesso",
  "criada.",
  "criado.",
  "atualizada.",
  "atualizado.",
  "atualizados.",
  "gravada",
  "gravado",
  "gravados",
  "cadastrada",
  "cadastrado",
  "quitada",
  "liquidado",
  "nasceu junto",
  "foi inativad",
  "foi excluíd",
  "foram excluíd",
  "vinculad",
  "reativada",
  "ativada.",
  "desativada.",
  "selecionada automaticamente",
  "já está no contexto",
  "salva como",
  "enviada para impressão",
  "successfully",
  "saved.",
  "were persisted",
  "recorded successfully",
];

const DEV_RESTART_HINT =
  /cannot read properties of undefined|getAllAndOverride|assertAllowed|internal server error/i;
const MISSING_SCHEMA_HINT = /coluna .+ não existe|column .+ does not exist/i;

export function inferFlashTone(message: string): FlashTone {
  const normalized = readWorkspaceFlash(message).text.toLowerCase();
  if (ERROR_HINTS.some((hint) => normalized.includes(hint))) {
    return "error";
  }
  if (WARNING_HINTS.some((hint) => normalized.includes(hint))) {
    return "warning";
  }
  if (SUCCESS_HINTS.some((hint) => normalized.includes(hint))) {
    return "ok";
  }
  return "warning";
}

export function resolveVisualFlashTone(message: string, explicitTone?: FlashTone): VisualFlashTone {
  if (explicitTone) {
    return explicitTone;
  }
  return inferFlashTone(message);
}

export function describeWorkspaceError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : "";
  if (/entity too large|PayloadTooLarge/i.test(raw)) {
    return criticalNotice(
      "A foto ficou grande demais para enviar. O sistema já reduz a imagem; tire outra um pouco mais de perto.",
    );
  }
  if (MISSING_SCHEMA_HINT.test(raw)) {
    return criticalNotice(
      "O banco local está incompleto. No VS Code, no terminal do start:dev, aperte Ctrl+C e rode npm run start:dev de novo.",
    );
  }
  if (DEV_RESTART_HINT.test(raw)) {
    return criticalNotice(
      `${fallback.replace(/\.$/, "")}. Pare o processo da porta 3000, rode npm run start:dev outra vez e tente de novo.`,
    );
  }
  return criticalNotice(raw || fallback);
}

export function WorkspaceFlash({
  message,
  tone,
  blocking,
}: Readonly<{ message: string; tone?: FlashTone; blocking?: boolean }>) {
  const parsed = readWorkspaceFlash(message);
  const text = parsed.text;
  const mustStop = blocking ?? parsed.blocking;
  const visualTone = mustStop ? "error" : resolveVisualFlashTone(text, tone);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const [modalDismissedFor, setModalDismissedFor] = useState<string | null>(null);

  useEffect(() => {
    setHiddenFor(null);
    setModalDismissedFor(null);
    if (visualTone !== "ok" || mustStop) {
      return;
    }
    const timer = window.setTimeout(() => {
      setHiddenFor(text);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [mustStop, text, visualTone]);

  if (hiddenFor === text) {
    return null;
  }

  const modalOpen = mustStop && modalDismissedFor !== text;

  return (
    <>
      <section
        className={`mini-card workspace-flash workspace-flash--${visualTone}`}
        role={visualTone === "error" ? "alert" : "status"}
      >
        <p>{text}</p>
      </section>

      {modalOpen ? (
        <div className="feedback-modal-overlay" role="presentation">
          <div
            aria-live="assertive"
            className="feedback-modal-card feedback-modal-card--error"
            role="alertdialog"
          >
            <div className="feedback-modal-card__head">
              <span className="feedback-modal-card__badge">✕ Não foi possível continuar</span>
            </div>

            <div className="feedback-modal-card__body">
              <p>{text}</p>
            </div>

            <div className="feedback-modal-card__foot">
              <span>Corrija o que falta e tente de novo. O motivo continua visível no formulário.</span>
              <button className="button" onClick={() => setModalDismissedFor(text)} type="button">
                Corrigir
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
