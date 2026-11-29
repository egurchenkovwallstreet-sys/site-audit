import Link from "next/link";
import {
  REPORT_EXTENDED_PRICE_RUB,
  REPORT_SHORT_PRICE_RUB,
  SUPPORT_EMAIL,
} from "@/lib/operatorLegal";
import styles from "./HomeReportPricing.module.css";

export function HomeReportPricing() {
  return (
    <section className={styles.wrap} aria-labelledby="pricing-heading">
      <h2 id="pricing-heading" className={styles.title}>
        Платные отчёты
      </h2>
      <p className={styles.lead}>
        Проверка на экране — бесплатно. HTML-отчёт для разработчика или
        юриста — после оплаты, сразу скачивается.
      </p>
      <ul className={styles.tariffs}>
        <li className={styles.card}>
          <span className={styles.price}>{REPORT_SHORT_PRICE_RUB} ₽</span>
          <span className={styles.name}>Краткий отчёт</span>
          <span className={styles.desc}>
            Сводка КоАП, разделы по 152/168‑ФЗ, рискам и SEO — без блока
            «что сделать».
          </span>
        </li>
        <li className={styles.card}>
          <span className={styles.price}>{REPORT_EXTENDED_PRICE_RUB} ₽</span>
          <span className={styles.name}>Расширенный отчёт</span>
          <span className={styles.desc}>
            Всё из краткого + резюме и пошаговые рекомендации.
          </span>
        </li>
      </ul>
      <p className={styles.note}>
        Оплата через Robokassa. Условия —{" "}
        <Link href="/offer">публичная оферта</Link>. Вопросы:{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>
    </section>
  );
}