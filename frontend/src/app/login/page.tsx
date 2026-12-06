"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/providers/session-provider";
import { consumeFloorReturn } from "@/components/production/floor-return";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function looksLikeLegacyTenantUuid(value: string) {
  return UUID_PATTERN.test(value.trim());
}

export default function LoginPage() {
  const router = useRouter();
  const { login, status, errorMessage, clearError } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [establishmentName, setEstablishmentName] = useState("");
  const [paying, setPaying] = useState(false);
  const [payMessage, setPayMessage] = useState("");
  const paused = Boolean(errorMessage?.includes("Clique em Pagar"));
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const hasUserEditedEmailRef = useRef(false);

  const clearLegacyTenantEmail = useCallback(() => {
    const injectedValue = emailInputRef.current?.value ?? "";
    if (!hasUserEditedEmailRef.current && looksLikeLegacyTenantUuid(injectedValue)) {
      setEmail("");
      if (emailInputRef.current) {
        emailInputRef.current.value = "";
      }
    }
  }, []);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("estabelecimento");
    if (!code) return;
    void fetch(`/backend-api/public/onboarding/establishment/${encodeURIComponent(code)}`)
      .then((response) => response.json())
      .then((payload: { displayName?: string }) => setEstablishmentName(payload.displayName ?? ""))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(consumeFloorReturn() ?? "/dashboard");
      return;
    }
    if (status === "company-selection" || status === "branch-selection") {
      router.replace("/select-branch");
    }
  }, [router, status]);

  useEffect(() => {
    const animationFrameId = window.requestAnimationFrame(clearLegacyTenantEmail);
    const timerIds = [150, 500].map((delay) => window.setTimeout(clearLegacyTenantEmail, delay));

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      timerIds.forEach((timerId) => window.clearTimeout(timerId));
    };
  }, [clearLegacyTenantEmail]);

  async function pay() {
    setPaying(true);
    setPayMessage("");
    try {
      const response = await fetch("/backend-api/public/onboarding/pay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json().catch(() => null)) as { message?: string; status?: string } | null;
      if (!response.ok) throw new Error(payload?.message || "O pagamento não foi concluído.");
      clearError();
      setPayMessage(payload?.message || (payload?.status === "active"
        ? "Pagamento confirmado. Entre com a mesma senha para continuar na conta."
        : "O pagamento está em análise. A mesma conta volta quando confirmar."));
    } catch (reason) {
      setPayMessage(reason instanceof Error ? reason.message : "O pagamento não foi concluído.");
    } finally {
      setPaying(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    clearError();
    try {
      await login({ email, password });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="screen-shell">
      <section className="auth-card">
        <div className="auth-card__header">
          <div className="eyebrow">ANEXSYS</div>
          <h1 className="title">{establishmentName || "Login"}</h1>
          <p className="subtitle">
            Entre com o e-mail e a senha. A conta e a filial abrem sozinhas quando der.
          </p>
        </div>

        <div className="auth-card__body">
          <form autoComplete="off" className="form-grid" onSubmit={handleSubmit}>
            {errorMessage ? (
              <div className="error-banner">
                <strong>{paused ? "Acesso pausado" : "Não foi possível entrar"}</strong>
                <span>{errorMessage}</span>
                {paused ? (
                  <button className="button" disabled={paying || submitting} onClick={() => void pay()} type="button">
                    {paying ? "Cobrando o cartão…" : "Pagar"}
                  </button>
                ) : null}
                <button className="button-ghost" onClick={clearError} type="button">
                  Fechar
                </button>
              </div>
            ) : null}
            {payMessage ? <div className="os-rule-banner">{payMessage}</div> : null}

            <div className="field">
              <label htmlFor="login-email">E-mail</label>
              <input
                ref={emailInputRef}
                id="login-email"
                name="login-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => {
                  hasUserEditedEmailRef.current = true;
                  setEmail(event.target.value);
                }}
                placeholder="nome@empresa.com.br"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="password">Senha</label>
              <div className="password-field">
                <input
                  id="password"
                  name="password"
                  type={passwordVisible ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Mínimo de 8 caracteres"
                  minLength={8}
                  required
                />
                <button
                  className="button-ghost password-field__toggle"
                  onClick={() => setPasswordVisible((current) => !current)}
                  type="button"
                >
                  {passwordVisible ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </div>

            <div className="button-row" style={{ alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <button className="button" disabled={submitting || paying} type="submit">
                  {submitting ? "Entrando…" : "Entrar"}
                </button>
                {paused ? (
                  <button className="button-secondary" disabled={paying || submitting} onClick={() => void pay()} type="button">
                    {paying ? "Cobrando o cartão…" : "Pagar e continuar"}
                  </button>
                ) : null}
                <Link className="button-secondary" href="/credenciamento">
                  Credenciamento
                </Link>
              </div>
              <Link href="/forgot-password">Esqueci a senha</Link>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
