import Image from "next/image";
import Link from "next/link";
import styles from "./SiteLogo.module.css";

const LOGO_SRC = "/logo-audit152fz.png";

export function SiteLogo() {
  return (
    <Link href="/" className={styles.link} aria-label="На главную — Аудит 152-ФЗ онлайн">
      <Image
        src={LOGO_SRC}
        alt="Аудит 152-ФЗ онлайн"
        width={56}
        height={56}
        className={styles.img}
        priority
      />
    </Link>
  );
}