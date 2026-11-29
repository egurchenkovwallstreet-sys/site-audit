from app.services.robokassa import (
    build_payment_redirect_url,
    payment_signature,
    result_signature,
    signatures_match,
)


def test_payment_signature_md5():
    sig = payment_signature("demo", "10.00", 42, "pass1")
    assert len(sig) == 32
    assert sig == payment_signature("demo", "10.00", 42, "pass1")


def test_result_signature_md5():
    sig = result_signature("490.00", "7", "pass2")
    assert len(sig) == 32


def test_signatures_match_case_insensitive():
    assert signatures_match("AbCdEf", "abcdef")


def test_build_payment_url_contains_merchant():
    url = build_payment_redirect_url(
        merchant_login="shop",
        password1="p1",
        inv_id=1,
        amount_rub=490,
        description="test",
        success_url="https://example.com/ok",
        fail_url="https://example.com/fail",
        result_url="https://example.com/result",
        is_test=True,
    )
    assert url.startswith("https://auth.robokassa.ru/")
    assert "MerchantLogin=shop" in url
    assert "IsTest=1" in url
    assert "OutSum=490.00" in url