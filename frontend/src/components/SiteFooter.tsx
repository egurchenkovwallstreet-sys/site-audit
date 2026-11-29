import Link from "next/link";
import {
  OPERATOR_INN,
  OPERATOR_OGRNIP,
  OPERATOR_SHORT_NAME,
  SUPPORT_EMAIL,
} from "@/lib/operatorLegal";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <p className={styles.requisites}>
        {OPERATOR_SHORT_NAME}
        <br />
        ИНН {OPERATOR_INN}
        <br />
        ОГРНИП {OPERATOR_OGRNIP}
      </p>
      <p className={styles.contact}>
        Контакты:{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`} className={styles.link}>
          {SUPPORT_EMAIL}
        </a>
      </p>
      <nav className={styles.nav} aria-label="Разделы сайта">
        <Link href="/proverka-152fz" className={styles.link}>
          152‑ФЗ
        </Link>
        <span className={styles.sep} aria-hidden>
          ·
        </span>
        <Link href="/audit-sajta-onlajn" className={styles.link}>
          Аудит онлайн
        </Link>
        <span className={styles.sep} aria-hidden>
          ·
        </span>
        <Link href="/besplatnyj-audit-sajta" className={styles.link}>
          Бесплатный аудит
        </Link>
        <span className={styles.sep} aria-hidden>
          ·
        </span>
        <Link href="/offer" className={styles.link}>
          Оферта
        </Link>
        <span className={styles.sep} aria-hidden>
          ·
        </span>
        <Link href="/privacy" className={styles.link}>
          Политика обработки персональных данных
        </Link>
      </nav>
    </footer>
  );
}