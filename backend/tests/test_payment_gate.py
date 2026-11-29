from app.config import Settings
from app.services.payment_access import payments_gate_active


def test_gate_inactive_without_env():
    settings = Settings(
        robokassa_merchant_login="",
        robokassa_password1="",
        robokassa_password2="",
    )
    assert payments_gate_active(settings) is False


def test_gate_active_when_configured():
    settings = Settings(
        robokassa_merchant_login="demo",
        robokassa_password1="a",
        robokassa_password2="b",
    )
    assert payments_gate_active(settings) is True