import type { Metadata } from "next";
import { LandingScanPage } from "@/components/LandingScanPage";

export const metadata: Metadata = {
  title: "Бесплатный аудит сайта онлайн — проверка на штрафы",
  description:
    "Бесплатный аудит сайта: проверка на 152-ФЗ и риски штрафов КоАП онлайн. Платный HTML-отчёт — по желанию.",
  alternates: { canonical: "/besplatnyj-audit-sajta" },
};

export default function BesplatnyjAuditPage() {
  return (
    <LandingScanPage
      h1="Бесплатный аудит сайта"
      accent="проверка на экране · отчёт HTML — отдельно"
      paragraphs={[
        "Запуск проверки и краткая сводка с ориентирами штрафов — без оплаты.",
        "Полный перечень пунктов с пояснениями и скачивание отчёта — после оплаты 490 или 990 ₽.",
        "Подходит владельцам сайта, интернет-магазинам и лендингам с формами сбора заявок.",
      ]}
    />
  );
}