from __future__ import annotations

import logging
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import PlainTextResponse, RedirectResponse
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db.session import get_db
from app.models.entities import Payment, PaymentStatus, Scan, ScanStatus
from app.services.payment_access import (
    paid_variants_for_scan,
    payments_gate_active,
    report_price_rub,
    report_prices_rub,
    scan_payment_succeeded,
)
from app.services.robokassa import (
    build_payment_redirect_url,
    result_signature,
    signatures_match,
)
from app.services.scan_access import scan_by_public_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/payments", tags=["payments"])


class PaymentCreateBody(BaseModel):
    scan_token: str = Field(min_length=8, max_length=128)
    variant: Literal["short", "extended"]


class PaymentCreateResponse(BaseModel):
    payment_url: str | None = None
    already_paid: bool = False
    inv_id: int | None = None


class PaymentStatusResponse(BaseModel):
    payments_enabled: bool
    prices: dict[str, int]
    paid_variants: list[str]


def _settings() -> Settings:
    return get_settings()


def _result_url(settings: Settings) -> str:
    base = settings.public_site_url.rstrip("/")
    return f"{base}/api/payments/robokassa/result"


def _payment_return_url(settings: Settings, path: str) -> str:
    base = settings.public_site_url.rstrip("/")
    return f"{base}{path}"


def _check_url(settings: Settings, token: str, variant: str, payment_flag: str) -> str:
    base = settings.public_site_url.rstrip("/")
    q = urlencode({"payment": payment_flag, "variant": variant})
    return f"{base}/check/{token}?{q}"


class PaymentInvInfoResponse(BaseModel):
    inv_id: int
    variant: str
    amount: int
    status: str
    scan_token: str
    target_url: str
    scan_completed: bool
    paid: bool


@router.get("/inv/{inv_id}", response_model=PaymentInvInfoResponse)
async def payment_by_inv_id(
    inv_id: int,
    session: AsyncSession = Depends(get_db),
) -> PaymentInvInfoResponse:
    payment = await session.get(Payment, inv_id)
    if payment is None or payment.scan_id is None:
        raise HTTPException(status_code=404, detail="Платёж не найден.")
    scan = await session.get(Scan, payment.scan_id)
    if scan is None:
        raise HTTPException(status_code=404, detail="Проверка не найдена.")
    return PaymentInvInfoResponse(
        inv_id=payment.id,
        variant=payment.tier,
        amount=payment.amount,
        status=payment.status,
        scan_token=scan.public_token,
        target_url=scan.target_url,
        scan_completed=scan.status == ScanStatus.COMPLETED.value,
        paid=payment.status == PaymentStatus.SUCCEEDED.value,
    )


@router.get("/public-config")
async def payments_public_config(
    settings: Settings = Depends(_settings),
) -> dict[str, object]:
    return {
        "payments_enabled": payments_gate_active(settings),
        "prices": report_prices_rub(settings),
    }


@router.get("/scans/t/{token}/status", response_model=PaymentStatusResponse)
async def payment_status_for_scan(
    token: str,
    session: AsyncSession = Depends(get_db),
    settings: Settings = Depends(_settings),
) -> PaymentStatusResponse:
    scan = await scan_by_public_token(session, token)
    paid = await paid_variants_for_scan(session, scan.id)
    return PaymentStatusResponse(
        payments_enabled=payments_gate_active(settings),
        prices=report_prices_rub(settings),
        paid_variants=paid,
    )


@router.post("/create", response_model=PaymentCreateResponse)
async def create_payment(
    body: PaymentCreateBody,
    session: AsyncSession = Depends(get_db),
    settings: Settings = Depends(_settings),
) -> PaymentCreateResponse:
    if not settings.robokassa_configured():
        raise HTTPException(
            status_code=503,
            detail="Оплата временно недоступна. Напишите на почту из подвала сайта.",
        )
    scan = await scan_by_public_token(session, body.scan_token)
    if scan.status != ScanStatus.COMPLETED.value:
        raise HTTPException(
            status_code=409,
            detail="Оплата доступна после завершения проверки.",
        )
    variant = body.variant
    if await scan_payment_succeeded(session, scan.id, variant):
        return PaymentCreateResponse(already_paid=True)

    amount = report_price_rub(variant, settings)
    payment = Payment(
        scan_id=scan.id,
        amount=amount,
        tier=variant,
        status=PaymentStatus.PENDING.value,
        external_id=None,
    )
    session.add(payment)
    await session.flush()
    inv_id = payment.id
    payment.external_id = str(inv_id)

    label = "Краткий отчёт" if variant == "short" else "Расширенный отчёт"
    description = (
        f"{label} по проверке сайта {scan.target_url[:120]}"
    )

    url = build_payment_redirect_url(
        merchant_login=settings.robokassa_merchant_login,
        password1=settings.robokassa_password1,
        inv_id=inv_id,
        amount_rub=amount,
        description=description,
        success_url=_payment_return_url(settings, "/payment/complete"),
        fail_url=_payment_return_url(settings, "/payment/fail"),
        result_url=_result_url(settings),
        is_test=settings.robokassa_test_mode,
    )
    await session.commit()
    return PaymentCreateResponse(payment_url=url, inv_id=inv_id)


def _extract_shp_params(form: dict[str, str]) -> dict[str, str]:
    return {
        k: v
        for k, v in form.items()
        if k.startswith("Shp_") and v is not None
    }


async def _mark_payment_succeeded(
    session: AsyncSession,
    inv_id: int,
    out_sum: str,
) -> Payment | None:
    payment = await session.get(Payment, inv_id)
    if payment is None:
        logger.warning("Robokassa result: unknown InvId=%s", inv_id)
        return None
    if payment.status == PaymentStatus.SUCCEEDED.value:
        return payment
    try:
        paid_rub = int(float(out_sum))
    except ValueError:
        paid_rub = payment.amount
    if paid_rub != payment.amount:
        logger.warning(
            "Robokassa result: sum mismatch inv=%s expected=%s got=%s",
            inv_id,
            payment.amount,
            out_sum,
        )
    payment.status = PaymentStatus.SUCCEEDED.value
    await session.commit()
    return payment


@router.post("/robokassa/result")
async def robokassa_result(
    request: Request,
    OutSum: str = Form(),
    InvId: str = Form(),
    SignatureValue: str = Form(),
    session: AsyncSession = Depends(get_db),
    settings: Settings = Depends(_settings),
) -> PlainTextResponse:
    if not settings.robokassa_configured():
        raise HTTPException(status_code=503, detail="not configured")

    form = dict(await request.form())
    shp = _extract_shp_params({k: str(v) for k, v in form.items()})
    expected = result_signature(
        OutSum,
        InvId,
        settings.robokassa_password2,
        extra_params=shp or None,
    )
    if not signatures_match(expected, SignatureValue):
        logger.warning("Robokassa result: bad signature inv=%s", InvId)
        raise HTTPException(status_code=400, detail="bad signature")

    try:
        inv_id = int(InvId)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="invalid InvId") from exc

    payment = await _mark_payment_succeeded(session, inv_id, OutSum)
    if payment is None:
        return PlainTextResponse(f"bad InvId {InvId}", status_code=404)

    return PlainTextResponse(f"OK{InvId}")


@router.get("/robokassa/success")
async def robokassa_success_redirect(
    InvId: str | None = None,
    session: AsyncSession = Depends(get_db),
    settings: Settings = Depends(_settings),
) -> RedirectResponse:
    """Запасной Success URL из ЛК Robokassa (редирект на страницу «скачать отчёт»)."""
    base = settings.public_site_url.rstrip("/")
    if InvId:
        q = urlencode({"InvId": InvId})
        return RedirectResponse(f"{base}/payment/complete?{q}", status_code=302)
    return RedirectResponse(f"{base}/payment/complete", status_code=302)


@router.get("/robokassa/fail")
async def robokassa_fail_redirect(
    InvId: str | None = None,
    session: AsyncSession = Depends(get_db),
    settings: Settings = Depends(_settings),
) -> RedirectResponse:
    base = settings.public_site_url.rstrip("/")
    if InvId:
        q = urlencode({"InvId": InvId})
        return RedirectResponse(f"{base}/payment/fail?{q}", status_code=302)
    return RedirectResponse(f"{base}/payment/fail", status_code=302)