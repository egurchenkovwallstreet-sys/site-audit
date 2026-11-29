import { Suspense } from "react";
import { PaymentCompleteClient } from "./PaymentCompleteClient";

export const metadata = {
  title: "Оплата прошла",
  robots: { index: false, follow: false },
};

export default function PaymentCompletePage() {
  return (
    <Suspense fallback={null}>
      <PaymentCompleteClient />
    </Suspense>
  );
}