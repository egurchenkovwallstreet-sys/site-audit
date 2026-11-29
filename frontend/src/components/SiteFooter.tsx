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
      <nav className={styles.nav} aria-label="Юридические документы">
        <Link href="/offer" className={styles.link}>
          Публичная оферта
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