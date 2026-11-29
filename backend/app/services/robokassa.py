from __future__ import annotations

import hashlib
from decimal import Decimal
from urllib.parse import urlencode

ROBOKASSA_PAYMENT_URL = "https://auth.robokassa.ru/Merchant/Index.aspx"


def _md5_hex(value: str) -> str:
    return hashlib.md5(value.encode("utf-8")).hexdigest()


def out_sum_format(amount_rub: int) -> str:
    return f"{Decimal(amount_rub):.2f}"


def payment_signature(
    merchant_login: str,
    out_sum: str,
    inv_id: int,
    password1: str,
    *,
    extra_params: dict[str, str] | None = None,
) -> str:
    """Подпись для редиректа на оплату (Пароль #1)."""
    base = f"{merchant_login}:{out_sum}:{inv_id}:{password1}"
    if extra_params:
        for key in sorted(extra_params.keys()):
            base += f":{key}={extra_params[key]}"
    return _md5_hex(base)


def result_signature(
    out_sum: str,
    inv_id: str,
    password2: str,
    *,
    extra_params: dict[str, str] | None = None,
) -> str:
    """Подпись ResultURL (Пароль #2)."""
    base = f"{out_sum}:{inv_id}:{password2}"
    if extra_params:
        for key in sorted(extra_params.keys()):
            base += f":{key}={extra_params[key]}"
    return _md5_hex(base)


def signatures_match(expected: str, received: str) -> bool:
    return expected.lower() == received.strip().lower()


def build_payment_redirect_url(
    *,
    merchant_login: str,
    password1: str,
    inv_id: int,
    amount_rub: int,
    description: str,
    success_url: str,
    fail_url: str,
    result_url: str,
    is_test: bool,
) -> str:
    out_sum = out_sum_format(amount_rub)
    signature = payment_signature(merchant_login, out_sum, inv_id, password1)
    params = {
        "MerchantLogin": merchant_login,
        "OutSum": out_sum,
        "InvId": str(inv_id),
        "Description": description,
        "SignatureValue": signature,
        "Culture": "ru",
        "Encoding": "utf-8",
        "SuccessURL": success_url,
        "FailURL": fail_url,
        "ResultURL": result_url,
    }
    if is_test:
        params["IsTest"] = "1"
    return f"{ROBOKASSA_PAYMENT_URL}?{urlencode(params)}"