from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.models.entities import Payment, PaymentStatus, Scan

REPORT_PRICES_RUB: dict[str, int] = {
    "short": 490,
    "extended": 990,
}


def payments_gate_active(settings: Settings | None = None) -> bool:
    settings = settings or get_settings()
    return settings.robokassa_configured()


def report_price_rub(variant: str) -> int:
    if variant not in REPORT_PRICES_RUB:
        raise ValueError("unknown variant")
    return REPORT_PRICES_RUB[variant]


async def scan_payment_succeeded(
    session: AsyncSession,
    scan_id: int,
    variant: str,
) -> bool:
    result = await session.execute(
        select(Payment.id).where(
            Payment.scan_id == scan_id,
            Payment.tier == variant,
            Payment.status == PaymentStatus.SUCCEEDED.value,
        )
    )
    return result.scalar_one_or_none() is not None


async def paid_variants_for_scan(
    session: AsyncSession,
    scan_id: int,
) -> list[str]:
    result = await session.execute(
        select(Payment.tier)
        .where(
            Payment.scan_id == scan_id,
            Payment.status == PaymentStatus.SUCCEEDED.value,
        )
        .distinct()
    )
    return [row[0] for row in result.all() if row[0] in REPORT_PRICES_RUB]


async def assert_report_download_allowed(
    session: AsyncSession,
    scan: Scan,
    variant: str,
    settings: Settings | None = None,
) -> None:
    from fastapi import HTTPException

    settings = settings or get_settings()
    if not payments_gate_active(settings):
        return
    if await scan_payment_succeeded(session, scan.id, variant):
        return
    raise HTTPException(
        status_code=402,
        detail="Оплатите отчёт, чтобы скачать файл. Кнопка «Оплатить и скачать» на этой странице.",
    )