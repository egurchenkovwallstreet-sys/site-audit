from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime

from email.message import EmailMessage
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.compliance.checker import validate_target_url
from app.data.koap_sanctions import sanctions_for_penalty_code
from app.db.session import async_session_factory, get_db
from app.models.entities import Finding, Scan, ScanStatus
from app.services.outreach_message import (
    compose_outreach_letter,
    outreach_delivery_meta,
)
from app.reports.compose import compose_extended_report, compose_short_report
from app.reports.html_render import render_paid_report_html
from app.services.client_ip import client_ip_from_request
from app.services.payment_access import assert_report_download_allowed
from app.services.scan_access import new_public_token, scan_by_public_token
from app.services.scan_rate_limit import ScanRateLimitExceeded, assert_scan_rate_allowed
from app.services.scan_queue import enqueue_and_try_start, queue_metrics
from app.services.finding_dedupe import dedupe_findings
from app.services.scan_runner import run_compliance_scan
from app.config import get_settings
from app.services.scan_finish import (
    complete_partial_if_possible,
    handle_wall_clock_timeout,
    requeue_auto_retry,
)
from app.services.scan_incidents import (
    classify_exception,
    create_admin_incident,
    exception_detail,
)
from app.services.scan_run_meta import effective_time_budget_sec, read_run_meta, task_timeout_for_scan
from app.services.scan_stale import (
    mark_scan_failed,
    reconcile_stale_scan,
    restart_scan,
)
from app.services.smtp_send import (
    SmtpDeliveryError,
    SmtpNotConfiguredError,
    send_email_message,
    smtp_is_configured,
)

router = APIRouter(prefix="/api/scans", tags=["scans"])

_SEND_PREVIEW_COOLDOWN_SEC = 90.0
_last_preview_send_at: dict[int, float] = {}


class ScanCreateRequest(BaseModel):
    target_url: str = Field(..., min_length=8, max_length=2048)


class ScanContext(BaseModel):
    scope: str | None = None
    privacy_found: bool | None = None
    privacy_source: str | None = None
    consent_found: bool | None = None
    consent_source: str | None = None
    requested_url: str | None = None
    scanned_url: str | None = None
    used_fallback: bool | None = None
    tried_urls: list[str] | None = None
    scanned_urls: list[str] | None = None
    pages_checked: int | None = None
    contact_emails: list[str] | None = None


class ScanResponse(BaseModel):
    id: int
    public_token: str
    target_url: str
    status: str
    context: ScanContext | None = None
    created_at: datetime | None = None
    stale: bool = False
    queue_waiting_ahead: int = 0
    estimated_wait_sec: int | None = None


class SendPreviewEmailRequest(BaseModel):
    to_email: EmailStr


class SendPreviewEmailResponse(BaseModel):
    ok: bool
    to: str
    subject: str
    test_inbox_url: str | None = None


class OutreachEmailPreviewResponse(BaseModel):
    to: str
    subject: str
    body: str
    can_send: bool
    test_inbox_url: str | None = None


class PaidReportResponse(BaseModel):
    variant: str
    markdown: str
    disclaimer: str = (
        "Ориентиры по КоАП, не юридическая консультация. "
        "Полная выдача — после оплаты тарифа (фаза B)."
    )


class PenaltySanctionsResponse(BaseModel):
    koap_part: str
    koap_repeat_part: str | None = None
    ip_max: int
    legal_max: int
    ip_repeat_max: int | None = None
    legal_repeat_max: int | None = None
    ip_note: str | None = None


class FindingResponse(BaseModel):
    id: int
    type: str
    severity: str
    title: str
    description: str
    legal_article: str | None
    max_penalty: int | None
    color: str | None
    min_level: int
    remediation: str | None
    penalty_code: str | None = None
    sanctions: PenaltySanctionsResponse | None = None


def _sanctions_response(penalty_code: str | None) -> PenaltySanctionsResponse | None:
    limits = sanctions_for_penalty_code(penalty_code)
    if limits is None:
        return None
    return PenaltySanctionsResponse(
        koap_part=limits.koap_part,
        koap_repeat_part=limits.koap_repeat_part,
        ip_max=limits.ip_max,
        legal_max=limits.legal_max,
        ip_repeat_max=limits.ip_repeat_max,
        legal_repeat_max=limits.legal_repeat_max,
        ip_note=limits.ip_note,
    )


async def _run_scan_task(scan_id: int) -> None:
    requeued = False
    async with async_session_factory() as session:
        scan = await session.get(Scan, scan_id)
        if scan is None:
            return
        timeout = task_timeout_for_scan(scan)
        budget = effective_time_budget_sec(scan)
        try:
            await asyncio.wait_for(
                run_compliance_scan(session, scan, time_budget_sec=budget),
                timeout=timeout,
            )
        except asyncio.TimeoutError:
            await session.refresh(scan)
            outcome = await handle_wall_clock_timeout(session, scan)
            requeued = outcome in ("requeue_phase2", "requeue")
        except Exception as exc:
            await session.rollback()
            scan = await session.get(Scan, scan_id)
            if scan is None or scan.status == ScanStatus.COMPLETED.value:
                return
            settings = get_settings()
            meta = read_run_meta(scan)
            side = classify_exception(exc)
            detail = exception_detail(exc)
            detail["classified_as"] = side
            if side == "our" and meta["auto_retries"] < settings.scan_auto_retry_max:
                await create_admin_incident(
                    session,
                    scan=scan,
                    kind="our_error_auto_retry",
                    severity="warn",
                    title="Сбой на нашей стороне — автоперезапуск проверки",
                    detail=detail,
                )
                await requeue_auto_retry(session, scan, reason=type(exc).__name__)
                requeued = True
            elif await complete_partial_if_possible(
                session,
                scan,
                note="Частичный результат после сбоя; данные могут быть неполными.",
            ):
                await create_admin_incident(
                    session,
                    scan=scan,
                    kind="error_partial_ok",
                    severity="info",
                    title="После ошибки выдан частичный результат",
                    detail=detail,
                )
            else:
                await create_admin_incident(
                    session,
                    scan=scan,
                    kind="scan_failed",
                    severity="critical",
                    title="Проверка не завершилась — нужен разбор",
                    detail=detail,
                )
                await mark_scan_failed(
                    session,
                    scan,
                    reason="Внутренняя ошибка при проверке. Мы уже уведомлены.",
                )
    if requeued:
        await enqueue_and_try_start(_run_scan_task)


@router.post("", response_model=ScanResponse)
async def create_scan(
    body: ScanCreateRequest,
    request: Request,
    session: AsyncSession = Depends(get_db),
) -> ScanResponse:
    try:
        target = validate_target_url(body.target_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    client_ip = client_ip_from_request(request)
    try:
        await assert_scan_rate_allowed(session, client_ip)
    except ScanRateLimitExceeded as exc:
        raise HTTPException(status_code=429, detail=exc.detail) from exc

    scan = Scan(
        target_url=target,
        status=ScanStatus.QUEUED.value,
        public_token=new_public_token(),
        client_ip=client_ip,
    )
    session.add(scan)
    await session.commit()
    await session.refresh(scan)

    await enqueue_and_try_start(_run_scan_task)

    return await build_scan_response(session, scan)


async def build_scan_response(session: AsyncSession, scan: Scan) -> ScanResponse:
    ctx: ScanContext | None = None
    if scan.context_json:
        try:
            raw = json.loads(scan.context_json)
            ctx = ScanContext(**raw)
        except (json.JSONDecodeError, TypeError, ValueError):
            ctx = None
    stale = False
    if scan.context_json:
        try:
            raw_ctx = json.loads(scan.context_json)
            stale = bool(raw_ctx.get("scan_failed_reason"))
        except (json.JSONDecodeError, TypeError, ValueError):
            stale = False

    ahead, eta = await queue_metrics(session, scan)

    return ScanResponse(
        id=scan.id,
        public_token=scan.public_token,
        target_url=scan.target_url,
        status=scan.status,
        context=ctx,
        created_at=scan.created_at,
        stale=stale,
        queue_waiting_ahead=ahead,
        estimated_wait_sec=eta,
    )


@router.get("/t/{token}", response_model=ScanResponse)
async def get_scan_by_token(
    token: str, session: AsyncSession = Depends(get_db)
) -> ScanResponse:
    scan = await scan_by_public_token(session, token)
    if await reconcile_stale_scan(session, scan):
        await enqueue_and_try_start(_run_scan_task)
    await session.refresh(scan)
    return await build_scan_response(session, scan)


@router.post("/t/{token}/restart", response_model=ScanResponse)
async def restart_stale_scan(
    token: str,
    session: AsyncSession = Depends(get_db),
) -> ScanResponse:
    scan = await scan_by_public_token(session, token)
    if scan.status == ScanStatus.COMPLETED.value:
        raise HTTPException(
            status_code=409,
            detail="Проверка уже завершена — перезапуск не нужен.",
        )
    try:
        scan = await restart_scan(session, scan)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    await enqueue_and_try_start(_run_scan_task)
    return await build_scan_response(session, scan)


@router.get("/t/{token}/findings", response_model=list[FindingResponse])
async def get_scan_findings(
    token: str, session: AsyncSession = Depends(get_db)
) -> list[FindingResponse]:
    scan = await scan_by_public_token(session, token)

    result = await session.execute(
        select(Finding).where(Finding.scan_id == scan.id).order_by(Finding.id)
    )
    raw = [f for f in result.scalars().all() if f.type != "coverage"]
    findings = dedupe_findings(raw)
    return [
        FindingResponse(
            id=f.id,
            type=f.type,
            severity=f.severity,
            title=f.title,
            description=f.description,
            legal_article=f.legal_article,
            max_penalty=f.max_penalty,
            color=f.color,
            min_level=f.min_level,
            remediation=f.remediation,
            penalty_code=f.penalty_code,
            sanctions=_sanctions_response(f.penalty_code),
        )
        for f in findings
    ]


async def _scan_findings(session: AsyncSession, scan_id: int) -> list[Finding]:
    result = await session.execute(
        select(Finding).where(Finding.scan_id == scan_id).order_by(Finding.id)
    )
    raw = [f for f in result.scalars().all() if f.type != "coverage"]
    return dedupe_findings(raw)


def _validate_outreach_recipient(scan: Scan, to_email: str) -> str:
    if scan.status != ScanStatus.COMPLETED.value:
        raise HTTPException(
            status_code=409,
            detail="Доступно только после завершения проверки.",
        )
    allowed = _contact_emails_from_scan(scan)
    to_norm = to_email.strip().lower()
    if to_norm not in allowed:
        raise HTTPException(
            status_code=400,
            detail="Можно только на адрес из списка найденных на сайте.",
        )
    return to_norm


def _contact_emails_from_scan(scan: Scan) -> list[str]:
    if not scan.context_json:
        return []
    try:
        raw = json.loads(scan.context_json)
        emails = raw.get("contact_emails") or []
        return [str(e).strip().lower() for e in emails if e]
    except (json.JSONDecodeError, TypeError, ValueError):
        return []


@router.get("/t/{token}/paid-report", response_model=PaidReportResponse)
async def paid_report_preview(
    token: str,
    variant: str = "short",
    session: AsyncSession = Depends(get_db),
) -> PaidReportResponse:
    scan = await scan_by_public_token(session, token)
    if scan.status != ScanStatus.COMPLETED.value:
        raise HTTPException(
            status_code=409,
            detail="Отчёт доступен после завершения проверки.",
        )
    if variant not in ("short", "extended"):
        raise HTTPException(
            status_code=400,
            detail="variant должен быть short или extended",
        )
    findings = await _scan_findings(session, scan.id)
    markdown = (
        compose_extended_report(scan, findings)
        if variant == "extended"
        else compose_short_report(scan, findings)
    )
    return PaidReportResponse(variant=variant, markdown=markdown)


@router.get("/t/{token}/paid-report/download")
async def paid_report_download(
    token: str,
    variant: str = "short",
    session: AsyncSession = Depends(get_db),
) -> HTMLResponse:
    scan = await scan_by_public_token(session, token)
    if scan.status != ScanStatus.COMPLETED.value:
        raise HTTPException(
            status_code=409,
            detail="Отчёт доступен после завершения проверки.",
        )
    if variant not in ("short", "extended"):
        raise HTTPException(
            status_code=400,
            detail="variant должен быть short или extended",
        )
    await assert_report_download_allowed(session, scan, variant)
    findings = await _scan_findings(session, scan.id)
    content, filename = render_paid_report_html(scan, findings, variant)
    return HTMLResponse(
        content=content,
        media_type="text/html; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.get("/t/{token}/outreach-email-preview", response_model=OutreachEmailPreviewResponse)
async def outreach_email_preview(
    token: str,
    to_email: EmailStr,
    session: AsyncSession = Depends(get_db),
) -> OutreachEmailPreviewResponse:
    scan = await scan_by_public_token(session, token)
    to_norm = _validate_outreach_recipient(scan, str(to_email))
    findings = await _scan_findings(session, scan.id)
    subject, body = compose_outreach_letter(scan, findings)
    meta = outreach_delivery_meta()
    return OutreachEmailPreviewResponse(
        to=to_norm,
        subject=subject,
        body=body,
        can_send=bool(meta["can_send"]),
        test_inbox_url=meta.get("test_inbox_url"),  # type: ignore[arg-type]
    )


@router.post("/t/{token}/send-preview-email", response_model=SendPreviewEmailResponse)
async def send_preview_email(
    token: str,
    body: SendPreviewEmailRequest,
    session: AsyncSession = Depends(get_db),
) -> SendPreviewEmailResponse:
    if not smtp_is_configured():
        raise HTTPException(
            status_code=503,
            detail="Отправка не настроена: включите Mailpit или SMTP (см. docs/smtp-setup.md).",
        )

    scan = await scan_by_public_token(session, token)
    to_norm = _validate_outreach_recipient(scan, str(body.to_email))

    now = time.monotonic()
    last = _last_preview_send_at.get(scan.id, 0.0)
    if now - last < _SEND_PREVIEW_COOLDOWN_SEC:
        raise HTTPException(
            status_code=429,
            detail="Подождите минуту перед повторной отправкой с этого скана.",
        )

    findings = await _scan_findings(session, scan.id)
    subject, text_body = compose_outreach_letter(scan, findings)

    message = EmailMessage()
    message["Subject"] = subject
    message["To"] = to_norm
    message.set_content(text_body, charset="utf-8")

    try:
        await send_email_message(message)
    except SmtpNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SmtpDeliveryError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"SMTP не принял письмо: {exc}",
        ) from exc

    _last_preview_send_at[scan.id] = now
    meta = outreach_delivery_meta()
    inbox = meta.get("test_inbox_url")
    return SendPreviewEmailResponse(
        ok=True,
        to=to_norm,
        subject=subject,
        test_inbox_url=inbox if isinstance(inbox, str) else None,
    )