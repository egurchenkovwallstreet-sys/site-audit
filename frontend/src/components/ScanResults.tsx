"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import styles from "./ScanResults.module.css";
import {
  isCriticalSummaryFinding,
  resolveRiskColor,
  severityLabel,
  sortFindings,
  totalPenaltyColor,
  type RiskColor,
} from "@/lib/findingRisk";
import {
  breachSanctionTotals,
  complianceSanctionTotals,
  formatRubMax,
} from "@/lib/penaltySanctions";
import type { PenaltySanctions } from "@/lib/penaltySanctions";
import { PenaltySanctionsTable } from "./PenaltySanctionsTable";
import {
  REPORT_EXTENDED_PRICE_RUB,
  REPORT_SHORT_PRICE_RUB,
} from "@/lib/operatorLegal";

type ScanContext = {
  scope?: string;
  privacy_found?: boolean;
  privacy_source?: string | null;
  consent_found?: boolean;
  consent_source?: string | null;
  requested_url?: string;
  scanned_url?: string;
  used_fallback?: boolean;
  tried_urls?: string[];
  scanned_urls?: string[];
  pages_checked?: number;
  contact_emails?: string[];
};

type Scan = {
  id: number;
  public_token: string;
  target_url: string;
  status: string;
  context?: ScanContext | null;
  stale?: boolean;
  queue_waiting_ahead?: number;
  estimated_wait_sec?: number | null;
};

type Finding = {
  id: number;
  type: string;
  severity: string;
  title: string;
  description: string;
  legal_article: string | null;
  max_penalty: number | null;
  color: string | null;
  remediation?: string | null;
  sanctions?: PenaltySanctions | null;
};

const SEO_PRIORITY_LABEL: Record<string, string> = {
  critical: "Высокий приоритет",
  high: "Высокий приоритет",
  medium: "Средний приоритет",
  low: "Низкий приоритет",
};

const QUEUE_MESSAGE_MIN_WAITING = 5;

function isQueueHeavy(scan: Scan | null): boolean {
  if (!scan || scan.status !== "queued") {
    return false;
  }
  return (scan.queue_waiting_ahead ?? 0) >= QUEUE_MESSAGE_MIN_WAITING;
}

const STATUS_TEXT: Record<string, string> = {
  pending: "Готовим проверку…",
  queued: "Готовим проверку…",
  running: "Выполняем проверку сайта…",
  completed: "Готово",
  failed: "Не удалось завершить проверку",
};

function resolveStatusText(
  scan: Scan | null,
  accelerating: boolean,
  scanInFlight: boolean,
  displayMs: number,
): string {
  if (accelerating && scan?.status === "completed") {
    return "Проверка завершена — собираем отчёт…";
  }
  if (!scan) {
    return "Загрузка…";
  }
  const underTenMin =
    scanInFlight && displayMs > 0 && displayMs < SCAN_COUNTDOWN_MS;
  if (
    underTenMin &&
    (scan.status === "running" ||
      scan.status === "queued" ||
      scan.status === "pending")
  ) {
    return "Выполняем проверку сайта…";
  }
  return STATUS_TEXT[scan.status] ?? scan.status;
}

const STEPS = [
  "Загружаем страницу",
  "Проверяем 152-ФЗ и 168-ФЗ",
  "SEO и технические риски",
] as const;

/** Таймер на экране: 10:00 (бюджет скана на сервере — 600 с). */
const SCAN_COUNTDOWN_MS = 10 * 60 * 1000;
const TICK_MS = 100;
const COUNTDOWN_ZERO_MS = 45;
/** Каждую секунду в режиме ускорения циферблат на 20% быстрее предыдущей скорости. */
const ACCEL_STEP = 1.2;
/** Доп. ожидание, если основной таймер истёк, а API ещё running. */
const EXTEND_WAIT_MS = 5 * 60 * 1000;
const MAX_AUTO_RESTARTS = 2;
const POLL_MS = 3000;
const POLL_MS_EXTEND = 2000;

const REPORT_PRICE_SHORT = REPORT_SHORT_PRICE_RUB;
const REPORT_PRICE_EXTENDED = REPORT_EXTENDED_PRICE_RUB;

function scanCountdownMs(): number {
  return SCAN_COUNTDOWN_MS;
}

function accelDigitSpeed(accelStartedAt: number, now = Date.now()): number {
  const elapsedSec = Math.floor((now - accelStartedAt) / 1000);
  return Math.pow(ACCEL_STEP, elapsedSec + 1);
}

function formatCountdownTenths(remainingMs: number): string {
  const totalSec = Math.max(0, remainingMs) / 1000;
  const minutes = Math.floor(totalSec / 60);
  const seconds = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec * 10) % 10);
  if (minutes > 0) {
    return `${minutes}:${seconds.toString().padStart(2, "0")}.${tenths}`;
  }
  return `${seconds}.${tenths}`;
}

function useScanCountdown(
  scanToken: string,
  active: boolean,
  accelerating: boolean,
  initialMs?: number,
) {
  const deadlineRef = useRef<number | null>(null);
  const remainingRef = useRef(scanCountdownMs());
  const accelStartedAtRef = useRef<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(scanCountdownMs);
  const [finishing, setFinishing] = useState(false);
  const [zero, setZero] = useState(false);

  useEffect(() => {
    const est = initialMs ?? scanCountdownMs();
    deadlineRef.current = Date.now() + est;
    remainingRef.current = est;
    accelStartedAtRef.current = null;
    setRemainingMs(est);
    setFinishing(false);
    setZero(false);
  }, [scanToken, initialMs]);

  useEffect(() => {
    if (accelerating) {
      if (accelStartedAtRef.current === null) {
        accelStartedAtRef.current = Date.now();
      }
      const end = deadlineRef.current;
      if (end) {
        const left = Math.max(0, end - Date.now());
        if (left > remainingRef.current + 20) {
          remainingRef.current = left;
          setRemainingMs(left);
          setZero(false);
          setFinishing(false);
        }
      }
    } else {
      accelStartedAtRef.current = null;
    }
  }, [accelerating]);

  useEffect(() => {
    if (!active) {
      return;
    }

    const tick = () => {
      let left: number;
      if (accelerating && accelStartedAtRef.current !== null) {
        const speed = accelDigitSpeed(accelStartedAtRef.current);
        left = remainingRef.current - TICK_MS * speed;
        if (left <= COUNTDOWN_ZERO_MS) {
          left = 0;
          setZero(true);
        }
      } else {
        const end = deadlineRef.current ?? Date.now();
        left = Math.max(0, end - Date.now());
        if (left <= 0) {
          setZero(true);
        }
      }
      remainingRef.current = left;
      setRemainingMs(left);
      setFinishing(left <= 0 && !accelerating);
    };

    tick();
    const id = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(id);
  }, [active, accelerating]);

  return { remainingMs, finishing, zero };
}

const RISK_ITEM_CLASS: Record<RiskColor, string> = {
  red: styles.itemRed,
  yellow: styles.itemYellow,
  green: styles.itemGreen,
};

const RISK_PILL_CLASS: Record<RiskColor, string> = {
  red: styles.riskPillRed,
  yellow: styles.riskPillYellow,
  green: styles.riskPillGreen,
};

function fmtTotal(n: number): string {
  return n > 0 ? formatRubMax(n) : "—";
}

function pluralRu(
  n: number,
  one: string,
  few: string,
  many: string,
): string {
  const nAbs = Math.abs(n);
  const mod10 = nAbs % 10;
  const mod100 = nAbs % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function violationCountPhrase(total: number, critical: number): string {
  const word = pluralRu(total, "нарушение", "нарушения", "нарушений");
  const critWord = pluralRu(
    critical,
    "критическое",
    "критических",
    "критических",
  );
  return `На вашем сайте найдено ${total} ${word}, из них ${critical} ${critWord}, которые влекут к штрафам на сумму до:`;
}

function vulnerabilityCountPhrase(total: number, critical: number): string {
  const word = pluralRu(total, "уязвимость", "уязвимости", "уязвимостей");
  const critLabel = pluralRu(
    critical,
    "критическая",
    "критические",
    "критических",
  );
  return `На вашем сайте найдено ${total} ${word}, из них ${critical} ${critLabel}, которые ведут к риску утечки данных и штрафам на сумму до:`;
}

function TotalsColumns({ ip, legal }: { ip: number; legal: number }) {
  return (
    <div className={styles.totalFigures} role="group" aria-label="Ориентиры штрафов">
      <div className={styles.totalFigure}>
        <span className={styles.totalFigureLabel}>ИП</span>
        <span className={styles.totalFigureValue}>{fmtTotal(ip)}</span>
      </div>
      <div className={styles.totalFigureDivider} aria-hidden />
      <div className={styles.totalFigure}>
        <span className={styles.totalFigureLabel}>Юрлицо</span>
        <span className={styles.totalFigureValue}>{fmtTotal(legal)}</span>
      </div>
    </div>
  );
}

function GrandTotalBlock({
  compliance,
  breach,
  complianceFindings,
  breachFindings,
}: {
  compliance: ReturnType<typeof complianceSanctionTotals>;
  breach: ReturnType<typeof breachSanctionTotals>;
  complianceFindings: Finding[];
  breachFindings: Finding[];
}) {
  const complianceCount = complianceFindings.length;
  const complianceCritical =
    complianceFindings.filter(isCriticalSummaryFinding).length;
  const breachCount = breachFindings.length;
  const breachCritical = breachFindings.filter(isCriticalSummaryFinding).length;
  const complianceEmpty = complianceCount === 0;
  const complianceColor = totalPenaltyColor(
    Math.max(compliance.ip, compliance.legal),
  );
  const breachColor =
    breachCount === 0 && breach.ip === 0 && breach.legal === 0
      ? "green"
      : totalPenaltyColor(Math.max(breach.ip, breach.legal));

  return (
  <div className={styles.grandTotal}>
    <div
      className={`${styles.totalSection} ${styles[`totalSection_${complianceColor}`]}`}
    >
      {complianceEmpty ? (
        <p className={styles.totalSectionText}>
          На данный момент на сайте не выявлено нарушений в ходе проверки по
          статьям 152 и 168.
        </p>
      ) : (
        <>
          <p className={styles.totalSectionLeadUrgent}>
            {violationCountPhrase(complianceCount, complianceCritical)}
          </p>
          <TotalsColumns ip={compliance.ip} legal={compliance.legal} />
        </>
      )}
    </div>
    <div
      className={`${styles.totalSection} ${styles[`totalSection_${breachColor}`]}`}
    >
      {breachCount === 0 ? (
        <p className={styles.totalSectionText}>
          Технических уязвимостей со штрафным риском не найдено.
        </p>
      ) : (
        <>
          <p className={styles.totalSectionText}>
            {vulnerabilityCountPhrase(breachCount, breachCritical)}
          </p>
          <TotalsColumns ip={breach.ip} legal={breach.legal} />
        </>
      )}
    </div>
  </div>
  );
}

function SeoRecommendationItems({ items }: { items: Finding[] }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <ul className={styles.list}>
      {items.map((f) => (
        <li key={f.id} className={`${styles.item} ${styles.itemSeo}`}>
          <div className={styles.itemHead}>
            <p className={styles.badge}>Рекомендация · SEO</p>
            <span className={styles.seoPill}>
              {SEO_PRIORITY_LABEL[f.severity] ?? "Рекомендация"}
            </span>
          </div>
          <p className={styles.itemTitle}>{f.title}</p>
          <p className={styles.itemMeta}>{f.description}</p>
          {f.remediation ? (
            <p className={styles.itemRemediation}>
              <span className={styles.itemRemediationLead}>Что сделать: </span>
              {f.remediation}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function FindingItems({ items }: { items: Finding[] }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <ul className={styles.list}>
      {items.map((f) => {
        const risk = resolveRiskColor(f);
        const isForecast = f.type === "security";
        return (
          <li
            key={f.id}
            className={`${styles.item} ${RISK_ITEM_CLASS[risk]}`}
          >
            <div className={styles.itemHead}>
              <p className={styles.badge}>
                {isForecast ? "Прогноз · безопасность" : "Факт · 152-ФЗ"}
              </p>
              <span
                className={`${styles.riskPill} ${RISK_PILL_CLASS[risk]}`}
              >
                {severityLabel(f.severity)}
              </span>
            </div>
            <p className={styles.itemTitle}>{f.title}</p>
            <p className={styles.itemMeta}>{f.description}</p>
            {f.legal_article ? (
              <p className={styles.itemMeta}>{f.legal_article}</p>
            ) : null}
            {f.sanctions ? (
              <PenaltySanctionsTable sanctions={f.sanctions} compact />
            ) : f.max_penalty != null ? (
              <p
                className={`${styles.penalty} ${styles[`penalty_${risk}`]}`}
              >
                {isForecast
                  ? "Возможный штраф при утечке или взломе через эту уязвимость: "
                  : "Ориентир штрафа: "}
                {formatRubMax(f.max_penalty)}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function EmailSendRow({
  scanToken,
  email,
}: {
  scanToken: string;
  email: string;
}) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [inboxUrl, setInboxUrl] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    subject: string;
    body: string;
    testInboxUrl: string | null;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  async function showPreview() {
    setPreviewLoading(true);
    setErrorText(null);
    try {
      const q = encodeURIComponent(email);
      const res = await fetch(
        `/api/scans/t/${scanToken}/outreach-email-preview?to_email=${q}`,
      );
      const data = (await res.json().catch(() => ({}))) as {
        detail?: string;
        subject?: string;
        body?: string;
        test_inbox_url?: string | null;
      };
      if (!res.ok || !data.subject || !data.body) {
        setErrorText(
          typeof data.detail === "string"
            ? data.detail
            : "Не удалось загрузить текст письма",
        );
        return;
      }
      setPreview({
        subject: data.subject,
        body: data.body,
        testInboxUrl: data.test_inbox_url ?? null,
      });
    } catch {
      setErrorText("Сеть недоступна");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function sendLetter() {
    if (state === "sending") return;
    setState("sending");
    setErrorText(null);
    try {
      const res = await fetch(`/api/scans/t/${scanToken}/send-preview-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_email: email }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        detail?: string;
        test_inbox_url?: string | null;
      };
      if (!res.ok) {
        setState("error");
        setErrorText(
          typeof data.detail === "string"
            ? data.detail
            : "Не удалось отправить письмо",
        );
        return;
      }
      setInboxUrl(data.test_inbox_url ?? null);
      setState("sent");
    } catch {
      setState("error");
      setErrorText("Сеть недоступна");
    }
  }

  return (
    <li className={styles.emailRow}>
      <a className={styles.emailLink} href={`mailto:${email}`}>
        {email}
      </a>
      <div className={styles.emailActions}>
        <button
          type="button"
          className={styles.emailPreviewBtn}
          disabled={previewLoading}
          onClick={showPreview}
        >
          {previewLoading ? "Загрузка…" : "Текст письма"}
        </button>
        <button
          type="button"
          className={styles.emailSendBtn}
          disabled={state === "sending" || state === "sent"}
          onClick={sendLetter}
        >
          {state === "sending"
            ? "Отправляем…"
            : state === "sent"
              ? "Отправлено"
              : "Отправить письмо"}
        </button>
      </div>
      {preview ? (
        <div className={styles.emailPreviewBox}>
          <p className={styles.emailPreviewSubject}>
            <strong>Тема:</strong> {preview.subject}
          </p>
          <pre className={styles.emailPreviewBody}>{preview.body}</pre>
          {preview.testInboxUrl ? (
            <p className={styles.emailSendOk}>
              Тест без ящика: после «Отправить» смотрите письмо в{" "}
              <a
                href={preview.testInboxUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                тестовом почтовом ящике
              </a>
              .
            </p>
          ) : null}
        </div>
      ) : null}
      {state === "error" && errorText ? (
        <p className={styles.emailSendError} role="alert">
          {errorText}
        </p>
      ) : null}
      {state === "sent" ? (
        <p className={styles.emailSendOk}>
          {inboxUrl ? (
            <>
              Письмо в тестовом ящике (на {email} в интернет не ушло) —{" "}
              <a href={inboxUrl} target="_blank" rel="noopener noreferrer">
                открыть Mailpit
              </a>
            </>
          ) : (
            <>Письмо отправлено на {email}</>
          )}
        </p>
      ) : null}
    </li>
  );
}

export function ScanResults({
  scanToken,
  targetUrl,
  onReset,
}: {
  scanToken: string;
  targetUrl?: string;
  onReset: () => void;
}) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [shareFeedback, setShareFeedback] = useState<"idle" | "copied">("idle");
  const [reportDownload, setReportDownload] = useState<
    "idle" | "short" | "extended"
  >("idle");
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [paidVariants, setPaidVariants] = useState<Set<"short" | "extended">>(
    () => new Set(),
  );
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const paymentReturnFlag = searchParams.get("payment");
  const paymentReturnVariant = searchParams.get("variant");
  const paymentSuccessReturn =
    paymentReturnFlag === "success" &&
    (paymentReturnVariant === "short" || paymentReturnVariant === "extended");
  const fullResultsView = searchParams.get("view") === "full";
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [extendedWait, setExtendedWait] = useState(false);
  const [extraMs, setExtraMs] = useState(EXTEND_WAIT_MS);
  const [restartCount, setRestartCount] = useState(0);
  const [pollToken, setPollToken] = useState(0);
  const [restarting, setRestarting] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [accelerating, setAccelerating] = useState(false);
  const [countdownSettled, setCountdownSettled] = useState(false);
  const [timerEpoch, setTimerEpoch] = useState(0);
  const prevStatusRef = useRef<string | null>(null);
  /** Зафиксированный ориентир ожидания в очереди (не уменьшаем при poll). */
  const [lockedQueueWaitMs, setLockedQueueWaitMs] = useState<number | null>(
    null,
  );
  const [queueLoadMessage, setQueueLoadMessage] = useState(false);

  const refreshPaymentStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/payments/scans/t/${scanToken}/status`);
      if (!res.ok) return;
      const data: {
        payments_enabled: boolean;
        paid_variants: string[];
      } = await res.json();
      setPaymentsEnabled(Boolean(data.payments_enabled));
      const paid = new Set<"short" | "extended">();
      for (const v of data.paid_variants ?? []) {
        if (v === "short" || v === "extended") {
          paid.add(v);
        }
      }
      setPaidVariants(paid);
    } catch {
      /* ignore */
    }
  }, [scanToken]);

  useEffect(() => {
    if (
      paymentSuccessReturn ||
      paymentReturnFlag === "fail" ||
      fullResultsView
    ) {
      setCountdownSettled(true);
      setAccelerating(false);
      setExtendedWait(false);
    }
  }, [paymentSuccessReturn, paymentReturnFlag, fullResultsView]);

  useEffect(() => {
    if (fullResultsView) {
      setDetailsOpen(true);
    }
  }, [fullResultsView]);

  useEffect(() => {
    void fetch("/api/payments/public-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { payments_enabled?: boolean } | null) => {
        if (data && typeof data.payments_enabled === "boolean") {
          setPaymentsEnabled(data.payments_enabled);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (scan?.status !== "completed") {
      return;
    }
    void refreshPaymentStatus();
  }, [scan?.status, refreshPaymentStatus]);

  useEffect(() => {
    const flag = searchParams.get("payment");
    const variant = searchParams.get("variant");
    if (flag === "fail") {
      setPaymentNotice(
        "Оплата не завершена. Попробуйте снова или напишите в поддержку.",
      );
      return undefined;
    }
    if (flag !== "success" || (variant !== "short" && variant !== "extended")) {
      return undefined;
    }
    setPaymentNotice("Проверяем оплату…");
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      void (async () => {
        try {
          const res = await fetch(`/api/payments/scans/t/${scanToken}/status`);
          if (!res.ok) return;
          const data: { paid_variants?: string[] } = await res.json();
          if (data.paid_variants?.includes(variant)) {
            window.clearInterval(timer);
            setPaidVariants((prev) => new Set(prev).add(variant));
            setPaymentNotice("Оплата подтверждена — можно скачать отчёт.");
          } else if (attempts >= 20) {
            window.clearInterval(timer);
            setPaymentNotice(
              "Оплата ещё не подтвердилась. Подождите минуту и обновите страницу.",
            );
          }
        } catch {
          /* ignore */
        }
      })();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [searchParams, scanToken]);

  useEffect(() => {
    let active = true;
    let tick = 0;

    async function poll() {
      const res = await fetch(`/api/scans/t/${scanToken}`);
      if (!res.ok) return;
      const data: Scan = await res.json();
      if (!active) return;
      setScan(data);
      tick += 1;
      if (data.status === "pending" || data.status === "queued") {
        setProgressStep(0);
      } else if (data.status === "running") {
        setProgressStep(Math.min(2, 1 + Math.floor(tick / 2)));
      }

      if (data.status === "completed") {
        const fr = await fetch(`/api/scans/t/${scanToken}/findings`);
        if (fr.ok) {
          const raw: Finding[] = await fr.json();
          setFindings(sortFindings(raw));
        }
        return;
      }
      if (data.status === "failed" && !data.stale) return;
      const delay = extendedWait ? POLL_MS_EXTEND : POLL_MS;
      setTimeout(poll, delay);
    }

    poll();
    return () => {
      active = false;
    };
  }, [scanToken, pollToken, extendedWait]);

  useEffect(() => {
    setAccelerating(false);
    setCountdownSettled(false);
    setExtendedWait(false);
    setExtraMs(EXTEND_WAIT_MS);
    setRestartCount(0);
    setRestarting(false);
    setLockedQueueWaitMs(null);
    setQueueLoadMessage(false);
  }, [scanToken]);

  useEffect(() => {
    if (scan?.status !== "queued") {
      return;
    }
    if (!isQueueHeavy(scan) || !scan.estimated_wait_sec) {
      return;
    }
    const ms = scan.estimated_wait_sec * 1000;
    setLockedQueueWaitMs((prev) => prev ?? ms);
    setQueueLoadMessage(true);
  }, [
    scan?.status,
    scan?.queue_waiting_ahead,
    scan?.estimated_wait_sec,
  ]);

  useEffect(() => {
    const status = scan?.status ?? null;
    if (prevStatusRef.current === "queued" && status === "running") {
      setExtendedWait(false);
      setExtraMs(EXTEND_WAIT_MS);
      setLockedQueueWaitMs(null);
      setQueueLoadMessage(false);
      setTimerEpoch((e) => e + 1);
    }
    prevStatusRef.current = status;
  }, [scan?.status]);

  const queueHeavy =
    scan?.status === "queued" && queueLoadMessage && lockedQueueWaitMs !== null;
  const queueCountdownMs =
    scan?.status === "queued" ? lockedQueueWaitMs ?? undefined : undefined;
  const countdownKey = `${scanToken}:${timerEpoch}`;

  async function restartScanOnServer() {
    if (restarting) return;
    setRestarting(true);
    try {
      const res = await fetch(`/api/scans/t/${scanToken}/restart`, {
        method: "POST",
      });
      if (!res.ok) return;
      const data: Scan = await res.json();
      setScan(data);
      setFindings([]);
      setExtendedWait(false);
      setExtraMs(EXTEND_WAIT_MS);
      setCountdownSettled(false);
      setAccelerating(false);
      setRestartCount((c) => c + 1);
      setPollToken((t) => t + 1);
    } finally {
      setRestarting(false);
    }
  }

  const scanInFlight =
    !scan ||
    scan.status === "pending" ||
    scan.status === "queued" ||
    scan.status === "running";
  const scanTerminal =
    scan?.status === "completed" || scan?.status === "failed";

  /** Пока completed, но результат ещё скрыт — таймер не гасим до accelerating. */
  const countdownActive =
    !countdownSettled &&
    !extendedWait &&
    (scanInFlight ||
      accelerating ||
      scan?.status === "completed");

  const { remainingMs, finishing, zero } = useScanCountdown(
    countdownKey,
    countdownActive,
    accelerating,
    queueCountdownMs,
  );

  /** Ранняя готовность API — сразу включаем ускорение циферблата (до paint). */
  useLayoutEffect(() => {
    if (scan?.status !== "completed" || countdownSettled) {
      return;
    }
    if (remainingMs > COUNTDOWN_ZERO_MS) {
      setAccelerating(true);
    } else if (!accelerating) {
      setCountdownSettled(true);
    }
  }, [scan?.status, countdownSettled, accelerating, remainingMs]);

  useEffect(() => {
    if (zero && accelerating) {
      setAccelerating(false);
      setCountdownSettled(true);
    }
  }, [zero, accelerating]);

  useEffect(() => {
    if (scan?.status === "failed" && scan.stale && !restarting) {
      setCountdownSettled(false);
      setExtendedWait(true);
      setExtraMs(EXTEND_WAIT_MS);
      setAccelerating(false);
      void restartScanOnServer();
      return;
    }
    if (scan?.status === "failed" && !scan.stale && !countdownSettled) {
      setCountdownSettled(true);
      setExtendedWait(false);
    }
  }, [scan?.status, scan?.stale, countdownSettled, restarting]);

  useEffect(() => {
    if (zero && scanInFlight && !scanTerminal) {
      setExtendedWait(true);
      if (scan?.status === "queued" && lockedQueueWaitMs) {
        setExtraMs(Math.max(EXTEND_WAIT_MS, lockedQueueWaitMs));
      } else {
        setExtraMs(EXTEND_WAIT_MS);
      }
    }
  }, [zero, scanInFlight, scanTerminal, scan?.status, lockedQueueWaitMs]);

  const queueEtaMinutes =
    queueHeavy && lockedQueueWaitMs
      ? Math.max(1, Math.ceil(lockedQueueWaitMs / 60_000))
      : null;

  useEffect(() => {
    if (!extendedWait || scanTerminal) return;
    const id = window.setInterval(() => {
      setExtraMs((m) => Math.max(0, m - TICK_MS));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [extendedWait, scanTerminal]);

  useEffect(() => {
    if (
      !extendedWait ||
      extraMs > 0 ||
      scanTerminal ||
      restartCount >= MAX_AUTO_RESTARTS ||
      restarting
    ) {
      return;
    }
    void restartScanOnServer();
  }, [
    extendedWait,
    extraMs,
    scanTerminal,
    restartCount,
    restarting,
  ]);

  const revealOutcome =
    (scanTerminal && countdownSettled && !accelerating) ||
    (paymentSuccessReturn && scan?.status === "completed") ||
    (fullResultsView && scan?.status === "completed");
  const loaderVisible =
    !revealOutcome &&
    !(
      (paymentSuccessReturn || fullResultsView) &&
      scan?.status === "completed"
    );

  const { complianceFindings, seoFindings, breachFindings, accessFindings } =
    useMemo(() => {
    const accessFindings = findings.filter((f) => f.type === "access");
    const complianceFindings = sortFindings(
      findings.filter((f) => f.type === "compliance"),
    );
    const seoFindings = sortFindings(
      findings.filter((f) => f.type === "seo"),
    );
    const breachFindings = sortFindings(
      findings.filter((f) => f.type === "security"),
    );
    return {
      accessFindings,
      complianceFindings,
      seoFindings,
      breachFindings,
    };
  }, [findings]);

  const complianceRan = (scan?.context?.pages_checked ?? 0) > 0;
  const complianceClean =
    revealOutcome &&
    scan?.status === "completed" &&
    complianceRan &&
    complianceFindings.length === 0 &&
    accessFindings.length === 0;
  const breachClean =
    revealOutcome &&
    scan?.status === "completed" &&
    complianceRan &&
    breachFindings.length === 0 &&
    accessFindings.length === 0;
  const fullyCleanScan = complianceClean && breachClean;
  const noFindingsAtAll =
    findings.filter((f) => f.type !== "access").length === 0;

  const complianceSanctions = useMemo(
    () => complianceSanctionTotals(findings),
    [findings],
  );
  const breachSanctions = useMemo(
    () => breachSanctionTotals(findings),
    [findings],
  );

  const displayUrl = targetUrl || scan?.target_url || "…";

  async function shareResult() {
    const url = window.location.href;
    const title = "Результат проверки сайта";
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareFeedback("copied");
      window.setTimeout(() => setShareFeedback("idle"), 2500);
    } catch {
      /* clipboard denied */
    }
  }

  async function startPayment(variant: "short" | "extended") {
    setReportDownload(variant);
    setPaymentNotice(null);
    let redirecting = false;
    try {
      const res = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scan_token: scanToken, variant }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail =
          typeof data.detail === "string"
            ? data.detail
            : Array.isArray(data.detail) && data.detail[0]?.msg
              ? String(data.detail[0].msg)
              : "Не удалось создать платёж.";
        setPaymentNotice(detail);
        return;
      }
      if (data.already_paid) {
        setPaidVariants((prev) => new Set(prev).add(variant));
        await downloadPaidReport(variant);
        return;
      }
      const payUrl =
        typeof data.payment_url === "string" ? data.payment_url.trim() : "";
      if (payUrl) {
        redirecting = true;
        setPaymentNotice("Переход на страницу оплаты Robokassa…");
        window.location.href = payUrl;
        return;
      }
      setPaymentNotice("Платёжная ссылка не получена. Проверьте настройки Robokassa.");
    } catch {
      setPaymentNotice("Ошибка сети при создании платежа. Обновите страницу и попробуйте снова.");
    } finally {
      if (!redirecting) {
        setReportDownload("idle");
      }
    }
  }

  async function downloadPaidReport(variant: "short" | "extended") {
    setReportDownload(variant);
    try {
      const res = await fetch(
        `/api/scans/t/${scanToken}/paid-report/download?variant=${variant}`,
      );
      if (res.status === 402) {
        setPaymentsEnabled(true);
        await startPayment(variant);
        return;
      }
      if (!res.ok) {
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition");
      let filename = `otchet-${variant}.html`;
      if (disposition) {
        const m = /filename="([^"]+)"/.exec(disposition);
        if (m?.[1]) {
          filename = m[1];
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setReportDownload("idle");
    }
  }

  function onReportAction(variant: "short" | "extended") {
    if (!paidVariants.has(variant) && paymentsEnabled) {
      void startPayment(variant);
      return;
    }
  if (!paidVariants.has(variant)) {
      void (async () => {
        try {
          const cfgRes = await fetch("/api/payments/public-config");
          if (cfgRes.ok) {
            const cfg: { payments_enabled?: boolean } = await cfgRes.json();
            if (cfg.payments_enabled) {
              setPaymentsEnabled(true);
              await startPayment(variant);
              return;
            }
          }
        } catch {
          /* ignore */
        }
        await downloadPaidReport(variant);
      })();
      return;
    }
    void downloadPaidReport(variant);
  }

  function reportButtonLabel(variant: "short" | "extended", price: number) {
    if (reportDownload === variant) {
      return paymentsEnabled && !paidVariants.has(variant)
        ? "Переход к оплате…"
        : "Готовим файл…";
    }
    if (paymentsEnabled && !paidVariants.has(variant)) {
      return variant === "extended"
        ? `Оплатить и скачать расширенный · ${price} ₽`
        : `Оплатить и скачать · ${price} ₽`;
    }
    return variant === "extended"
      ? `Скачать расширенный отчёт · ${price} ₽`
      : `Скачать отчёт · ${price} ₽`;
  }

  const compactPaymentView =
    paymentSuccessReturn &&
    scan?.status === "completed" &&
    !fullResultsView;

  return (
    <section className={styles.wrap}>
      {compactPaymentView ? (
        <div className={styles.paymentReturnPanel} role="status">
          <h2 className={styles.paymentReturnTitle}>Оплата прошла</h2>
          <p className={styles.itemMeta}>
            Скачайте HTML-отчёт или вернитесь на главную. Полный список
            замечаний — по ссылке ниже.
          </p>
          <div className={styles.paymentReturnActions}>
            <button
              type="button"
              className={styles.reportBtnShort}
              disabled={reportDownload !== "idle"}
              onClick={() =>
                void downloadPaidReport(
                  paymentReturnVariant as "short" | "extended",
                )
              }
            >
              {reportDownload === paymentReturnVariant
                ? "Готовим файл…"
                : "Скачать отчёт"}
            </button>
            <button
              type="button"
              className={styles.headBtnHome}
              onClick={onReset}
            >
              На главную
            </button>
          </div>
        </div>
      ) : null}
      <div className={styles.head}>
        <h2 className={styles.title}>Результат</h2>
        <div className={styles.headActions}>
          <button
            type="button"
            className={styles.headBtnShare}
            onClick={shareResult}
          >
            {shareFeedback === "copied"
              ? "Ссылка скопирована"
              : "Поделиться результатом"}
          </button>
          <button
            type="button"
            className={styles.headBtnHome}
            onClick={onReset}
          >
            На главную
          </button>
        </div>
      </div>
      <p className={styles.url}>{displayUrl}</p>
      <p className={styles.status}>
        {resolveStatusText(
          scan,
          accelerating,
          scanInFlight,
          extendedWait ? extraMs : remainingMs,
        )}
      </p>
      {loaderVisible ? (
        <>
          <div
            className={
              extendedWait
                ? `${styles.countdownBlock} ${styles.countdownBlockExtend}`
                : accelerating && scan?.status === "completed"
                  ? `${styles.countdownBlock} ${styles.countdownBlockAccel}`
                  : styles.countdownBlock
            }
            aria-live="polite"
          >
            <p className={styles.countdownLabel}>
              {extendedWait
                ? "Нам требуется немного больше времени — проверка ещё идёт"
                : queueHeavy && queueEtaMinutes && !accelerating
                  ? `Сейчас высокая загрузка сервиса. Ориентировочное время до готовности результата — около ${queueEtaMinutes} мин.`
                  : accelerating
                    ? "Отчёт почти готов!"
                    : finishing
                      ? "Проверка может занять до 10 минут — ждём сервер…"
                      : "Ориентир по времени — 10 минут"}
            </p>
            <p className={styles.countdownValue}>
              <span className={styles.countdownNumber}>
                {formatCountdownTenths(
                  extendedWait ? extraMs : remainingMs,
                )}
              </span>
              <span className={styles.countdownUnit}>
                {(extendedWait ? extraMs : remainingMs) >= 60_000
                  ? " мин"
                  : " сек"}
              </span>
            </p>
            {extendedWait && restartCount >= MAX_AUTO_RESTARTS ? (
              <p className={styles.countdownHint}>
                Если отчёт не появился —{" "}
                <button
                  type="button"
                  className={styles.inlineRestartBtn}
                  disabled={restarting}
                  onClick={() => void restartScanOnServer()}
                >
                  {restarting ? "Перезапуск…" : "перезапустить проверку"}
                </button>
              </p>
            ) : null}
          </div>
          <ol className={styles.steps}>
            {STEPS.map((label, index) => (
              <li
                key={label}
                className={
                  index <= progressStep
                    ? styles.stepActive
                    : styles.stepPending
                }
              >
                {label}
              </li>
            ))}
          </ol>
          <div className={styles.loader}>
            <div className={styles.loaderBar} />
          </div>
        </>
      ) : null}
      {revealOutcome && scan?.status === "failed" && !scan.stale ? (
        <div className={styles.failedBanner} role="alert">
          <p className={styles.failedTitle}>Не удалось завершить проверку</p>
          <p className={styles.itemMeta}>
            Сервер не успел обработать сайт или задача была прервана. Попробуйте
            ещё раз — тяжёлые сайты могут занимать больше 10 минут.
          </p>
          <button
            type="button"
            className={styles.failedRestartBtn}
            disabled={restarting}
            onClick={() => void restartScanOnServer()}
          >
            {restarting ? "Запускаем…" : "Повторить проверку"}
          </button>
        </div>
      ) : null}
      {revealOutcome && accessFindings.length > 0 ? (
        <div className={styles.accessBanner} role="status">
          <p className={styles.accessTitle}>{accessFindings[0].title}</p>
          <p className={styles.itemMeta}>{accessFindings[0].description}</p>
        </div>
      ) : null}
      {complianceClean && revealOutcome && detailsOpen ? (
        <div className={styles.successBanner}>
          По 152-ФЗ на проверенной странице нарушений со штрафом не найдено.
        </div>
      ) : null}
      {breachClean && revealOutcome && detailsOpen ? (
        <div className={styles.successBanner}>
          <p className={styles.successBannerLead}>
            По технической проверке уязвимостей и прогнозу утечки замечаний не
            найдено.
          </p>
          {fullyCleanScan ? (
            <p className={styles.successBannerAccent}>
              Поздравляем, ваш сайт входит в 15% надёжных и защищенных сайтов!
            </p>
          ) : null}
        </div>
      ) : null}
      {revealOutcome && scan?.status === "completed" ? (
        noFindingsAtAll ? null : (
          <>
            {!compactPaymentView ? (
            <>
            <div className={styles.totalsBlock} role="status">
              <GrandTotalBlock
                compliance={complianceSanctions}
                breach={breachSanctions}
                complianceFindings={complianceFindings}
                breachFindings={breachFindings}
              />
            </div>

            <div
              className={styles.reportDownloadRow}
              role="group"
              aria-label="Отчёты"
            >
              <button
                type="button"
                className={styles.reportBtnShort}
                disabled={reportDownload !== "idle"}
                onClick={() => onReportAction("short")}
              >
                {reportButtonLabel("short", REPORT_PRICE_SHORT)}
              </button>
              <button
                type="button"
                className={styles.reportBtnExt}
                disabled={reportDownload !== "idle"}
                onClick={() => onReportAction("extended")}
              >
                {reportButtonLabel("extended", REPORT_PRICE_EXTENDED)}
              </button>
            </div>
            {paymentsEnabled ? (
              <p className={styles.itemMeta}>
                Оплата через Robokassa. Условия —{" "}
                <Link href="/offer">оферта</Link>.
                {paidVariants.has("short") || paidVariants.has("extended")
                  ? " Оплаченные отчёты можно скачивать повторно."
                  : null}
              </p>
            ) : null}
            {paymentNotice ? (
              <p className={styles.itemMeta} role="status">
                {paymentNotice}
              </p>
            ) : null}
            {!compactPaymentView && !noFindingsAtAll ? (
              <button
                type="button"
                className={styles.detailsToggle}
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((v) => !v)}
              >
                {detailsOpen
                  ? "Свернуть подробные пояснения"
                  : "Показать подробные пояснения и список пунктов"}
              </button>
            ) : null}
            </>
            ) : (
              <p className={styles.itemMeta}>
                <Link href={`/check/${scanToken}?view=full`}>
                  Показать полный список замечаний на экране
                </Link>
              </p>
            )}

            {!compactPaymentView && detailsOpen ? (
            <>
            <section className={styles.sectionBlock} aria-labelledby="facts-heading">
              <h3 id="facts-heading" className={styles.sectionTitle}>
                Выявленные нарушения (факты)
              </h3>
              <p className={styles.sectionHint}>
                Каждый пункт привязан к норме 152-ФЗ и возможной статье КоАП;
                в описании указано, что именно искали на странице.
              </p>
              {complianceFindings.length > 0 ? (
                <FindingItems items={complianceFindings} />
              ) : (
                <p className={styles.sectionEmpty}>
                  {complianceRan
                    ? "По комплаенсу замечаний со штрафом не найдено."
                    : "Проверка 152-ФЗ по содержимому страниц не выполнялась (см. блок доступа выше). Штраф за отсутствие политики без анализа HTML не выставляется."}
                </p>
              )}
            </section>

            <section
              className={styles.sectionBlock}
              aria-labelledby="seo-heading"
            >
              <h3 id="seo-heading" className={styles.sectionTitle}>
                SEO и разметка
              </h3>
              <p className={styles.sectionHint}>
                Рекомендации по title, description, H1, robots/sitemap,
                canonical — по открытому HTML. Без штрафов и юридических
                рисков, не гарантирует позиции в поиске.
              </p>
              {seoFindings.length > 0 ? (
                <SeoRecommendationItems items={seoFindings} />
              ) : (
                <p className={styles.sectionEmpty}>
                  Рекомендаций по SEO не найдено.
                </p>
              )}
            </section>

            <section
              className={styles.sectionBlock}
              aria-labelledby="forecast-heading"
            >
              <h3 id="forecast-heading" className={styles.sectionTitle}>
                Прогноз при утечке или взломе
              </h3>
              <p className={styles.sectionHint}>
                Технические уязвимости и возможные штрафы, если их используют
                для компрометации или утечки данных.
              </p>
              {breachFindings.length > 0 ? (
                <FindingItems items={breachFindings} />
              ) : (
                <p className={styles.sectionEmpty}>
                  Технических сценариев со штрафом не найдено.
                </p>
              )}
            </section>

            <section
              className={styles.sectionBlock}
              aria-labelledby="email-heading"
            >
              <h3 id="email-heading" className={styles.sectionTitle}>
                E-mail на сайте
              </h3>
              <p className={styles.sectionHint}>
                Смотрим открытые страницы, при возможности — политику ПДн и
                оферту (там часто указана почта оператора). «Текст письма» —
                без отправки. «Отправить» кладёт копию в тестовый ящик Mailpit
                (без своего SMTP); смотрите ссылку после отправки.
              </p>
              {scan.context?.contact_emails &&
              scan.context.contact_emails.length > 0 ? (
                <ul className={styles.emailList}>
                  {scan.context.contact_emails.map((email) => (
                    <EmailSendRow
                      key={email}
                      scanToken={scanToken}
                      email={email}
                    />
                  ))}
                </ul>
              ) : (
                <p className={styles.sectionEmpty}>Почта не найдена.</p>
              )}
            </section>
            </>
            ) : null}
          </>
        )
      ) : null}
    </section>
  );
}