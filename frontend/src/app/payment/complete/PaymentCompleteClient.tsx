"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { SitePageHeaderPlaceholder } from "@/components/PaymentReturnLayout";
import styles from "./payment-return.module.css";

type InvInfo = {
  inv_id: number;
  variant: "short" | "extended";
  amount: number;
  status: string;
  scan_token: string;
  target_url: string;
  scan_completed: boolean;
  paid: boolean;
};

export function PaymentCompleteClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const invId = searchParams.get("InvId") ?? searchParams.get("inv_id");
  const [info, setInfo] = useState<InvInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!invId) {
      setLoading(false);
      setMessage(
        "Не указан номер платежа. Откройте ссылку из письма Robokassa или страницу результата проверки.",
      );
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        let attempts = 0;
        while (attempts < 25 && !cancelled) {
          const res = await fetch(`/api/payments/inv/${invId}`);
          if (!res.ok) {
            setMessage("Платёж не найден.");
            break;
          }
          const data: InvInfo = await res.json();
          setInfo(data);
          if (data.paid) {
            setMessage("Оплата подтверждена. Скачайте отчёт в HTML.");
            break;
          }
          attempts += 1;
          await new Promise((r) => setTimeout(r, 2000));
        }
        if (!cancelled && attempts >= 25) {
          setMessage(
            "Оплата ещё обрабатывается. Подождите минуту и обновите страницу.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [invId]);

  async function downloadReport() {
    if (!info?.paid || !info.scan_token) {
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch(
        `/api/scans/t/${info.scan_token}/paid-report/download?variant=${info.variant}`,
      );
      if (res.status === 402) {
        setMessage("Оплата ещё не подтверждена на сервере. Обновите страницу.");
        return;
      }
      if (!res.ok) {
        setMessage("Не удалось скачать отчёт.");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition");
      let filename = `otchet-${info.variant}.html`;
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
      setDownloading(false);
    }
  }

  function openFullResult() {
    if (!info?.scan_token) {
      return;
    }
    const q = new URLSearchParams({
      payment: "success",
      variant: info.variant,
    });
    router.push(`/check/${info.scan_token}?${q.toString()}`);
  }

  const variantLabel =
    info?.variant === "extended" ? "расширенный отчёт" : "краткий отчёт";

  return (
    <div className={styles.page}>
      <SitePageHeaderPlaceholder />
      <main className={styles.main}>
        <div className={styles.card}>
          <h1 className={styles.title}>Оплата прошла</h1>
          {loading ? (
            <p className={styles.lead}>Проверяем статус платежа…</p>
          ) : (
            <>
              {info?.target_url ? (
                <p className={styles.url}>{info.target_url}</p>
              ) : null}
              <p className={styles.lead}>
                {message ??
                  `Готов ${variantLabel} (${info?.amount ?? ""} ₽).`}
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!info?.paid || downloading}
                  onClick={() => void downloadReport()}
                >
                  {downloading ? "Готовим файл…" : "Скачать отчёт"}
                </button>
                <Link href="/" className={styles.secondaryBtn}>
                  На главную
                </Link>
              </div>
              {info?.scan_token ? (
                <button
                  type="button"
                  className={styles.linkBtn}
                  onClick={openFullResult}
                >
                  Открыть полный результат проверки на экране
                </button>
              ) : null}
            </>
          )}
        </div>
      </main>
    </div>
  );
}