import { Suspense } from "react";
import { PaymentFailClient } from "./PaymentFailClient";

export const metadata = {
  title: "Оплата не завершена",
  robots: { index: false, follow: false },
};

export default function PaymentFailPage() {
  return (
    <Suspense fallback={null}>
      <PaymentFailClient />
    </Suspense>
  );
}