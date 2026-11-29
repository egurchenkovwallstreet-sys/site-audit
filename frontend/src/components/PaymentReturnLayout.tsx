import { ThemeToggle } from "./ThemeToggle";
import header from "../app/home.module.css";

export function SitePageHeaderPlaceholder() {
  return (
    <header className={header.header}>
      <ThemeToggle />
    </header>
  );
}