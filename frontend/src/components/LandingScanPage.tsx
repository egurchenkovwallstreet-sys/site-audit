"use client";

import { useRouter } from "next/navigation";
import { ScanForm } from "./ScanForm";
import { SiteFooter } from "./SiteFooter";
import { ThemeToggle } from "./ThemeToggle";
import styles from "../app/home.module.css";

type LandingScanPageProps = {
  h1: string;
  accent: string;
  paragraphs: string[];
};

export function LandingScanPage({ h1, accent, paragraphs }: LandingScanPageProps) {
  const router = useRouter();

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <ThemeToggle />
      </header>
      <main className={styles.main}>
        <header className={styles.hero}>
          <h1 className={styles.title}>
            <span className={styles.titleLine}>{h1}</span>
            <span className={styles.titleLineAccent}>{accent}</span>
          </h1>
        </header>
        <div className={styles.panel}>
          <ScanForm
            onStarted={(token) => router.push(`/check/${token}`)}
          />
        </div>
        {paragraphs.map((p) => (
          <p key={p.slice(0, 48)} className={styles.scopeNote}>
            {p}
          </p>
        ))}
        <p className={styles.disclaimer}>
          Результат — автоматическая оценка, не юридическое заключение. Штрафы
          в отчёте — ориентиры КоАП, не прогноз постановления.
        </p>
        <SiteFooter />
      </main>
    </div>
  );
}