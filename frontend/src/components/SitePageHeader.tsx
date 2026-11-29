import { SiteLogo } from "./SiteLogo";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./SitePageHeader.module.css";

export function SitePageHeader() {
  return (
    <header className={styles.header}>
      <SiteLogo />
      <ThemeToggle />
    </header>
  );
}