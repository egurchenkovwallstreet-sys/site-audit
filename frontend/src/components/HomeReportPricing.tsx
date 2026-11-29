import Link from "next/link";
import {
  REPORT_EXTENDED_PRICE_RUB,
  REPORT_SHORT_PRICE_RUB,
} from "@/lib/operatorLegal";
import styles from "./HomeReportPricing.module.css";

export function HomeReportPricing() {
  return (
    <section className={styles.wrap} aria-labelledby="pricing-heading">
      <h2 id="pricing-heading" className={styles.title}>
        HTML-отчёты после оплаты · проверка на экране бесплатно
      </h2>
      <ul className={styles.tariffs}>
        <li className={styles.card}>
          <span className={styles.price}>{REPORT_SHORT_PRICE_RUB} ₽</span>
          <span className={styles.name}>краткий</span>
          <span className={styles.desc}>сводка КоАП и разделы без рекомендаций</span>
        </li>
        <li className={styles.card}>
          <span className={styles.price}>{REPORT_EXTENDED_PRICE_RUB} ₽</span>
          <span className={styles.name}>расширенный</span>
          <span className={styles.desc}>+ резюме и что исправить</span>
        </li>
      </ul>
      <p className={styles.note}>
        Robokassa · <Link href="/offer">оферта</Link>
      </p>
    </section>
  );
}