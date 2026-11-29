"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SitePageHeaderPlaceholder } from "@/components/PaymentReturnLayout";
import styles from "../complete/payment-return.module.css";

export function PaymentFailClient() {
  const searchParams = useSearchParams();
  const invId = searchParams.get("InvId");

  return (
    <div className={styles.page}>
      <SitePageHeaderPlaceholder />
      <main className={styles.main}>
        <div className={styles.card}>
          <h1 className={styles.title}>Оплата не завершена</h1>
          <p className={styles.lead}>
            Платёж отменён или не прошёл. Вы можете вернуться к результату
            проверки и попробовать снова.
          </p>
          {invId ? (
            <p className={styles.meta}>Номер счёта: {invId}</p>
          ) : null}
          <div className={styles.actions}>
            <Link href="/" className={styles.secondaryBtn}>
              На главную
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}