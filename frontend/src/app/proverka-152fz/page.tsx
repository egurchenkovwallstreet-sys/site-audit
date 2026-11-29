import type { Metadata } from "next";
import { LandingScanPage } from "@/components/LandingScanPage";

export const metadata: Metadata = {
  title: "Проверка сайта на 152-ФЗ онлайн — политика ПДн и штрафы",
  description:
    "Бесплатная онлайн-проверка сайта на 152-ФЗ: политика персональных данных, cookie, формы, согласие. Ориентиры штрафов КоАП за 10 минут.",
  alternates: { canonical: "/proverka-152fz" },
  openGraph: {
    title: "Проверка сайта на 152-ФЗ",
    description:
      "Онлайн-аудит сайта на соответствие 152-ФЗ: ПДн, cookie, реквизиты оператора.",
  },
};

export default function Proverka152FzPage() {
  return (
    <LandingScanPage
      h1="Проверка сайта на 152‑ФЗ"
      accent="политика ПДн, cookie, формы · онлайн"
      paragraphs={[
        "Сервис просматривает до 30 страниц: главная, ссылки, sitemap и типовые адреса политики конфиденциальности.",
        "Показываем, чего не хватает для 152-ФЗ и какие статьи КоАП могут применяться при проверке РКН — без регистрации.",
        "Подробный список замечаний и HTML-отчёт — после оплаты; краткая сводка по штрафам — сразу после проверки.",
      ]}
    />
  );
}