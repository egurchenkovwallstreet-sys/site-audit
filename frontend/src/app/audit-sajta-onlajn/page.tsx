import type { Metadata } from "next";
import { LandingScanPage } from "@/components/LandingScanPage";

export const metadata: Metadata = {
  title: "Аудит сайта онлайн — 152-ФЗ, безопасность, SEO",
  description:
    "Аудит сайта онлайн за 10 минут: 152-ФЗ, 168-ФЗ, технические риски утечки, базовый SEO. Бесплатная проверка на экране.",
  alternates: { canonical: "/audit-sajta-onlajn" },
};

export default function AuditSajtaOnlajnPage() {
  return (
    <LandingScanPage
      h1="Аудит сайта онлайн"
      accent="152‑ФЗ · уязвимости · SEO · до 10 минут"
      paragraphs={[
        "Не SEO-студия и не бухгалтерский аудит — автоматическая проверка сайта на типовые нарушения и техриски.",
        "Смотрим заголовки безопасности, открытые каталоги, cookie и аналитику, разметку title/description.",
        "Итог: две сводки — штрафы по 152/168-ФЗ и риск утечки при взломе.",
      ]}
    />
  );
}