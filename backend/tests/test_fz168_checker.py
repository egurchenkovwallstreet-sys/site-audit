from app.compliance.fz168_checker import check_fz168_pages


def test_fz168_detects_button_latin() -> None:
    html = (
        "<html><body><nav><button>Sign in</button></nav>"
        + "<p>" + ("контент " * 20) + "</p></body></html>"
    )
    rows = check_fz168_pages([("https://shop.ru/", html)])
    assert len(rows) == 1
    assert rows[0]["penalty_code"] == "fz168_latin_marketing"


def test_fz168_skips_privacy() -> None:
    html = "<html><body><h1>Privacy Policy</h1></body></html>"
    rows = check_fz168_pages([("https://shop.ru/privacy", html)])
    assert rows == []


def test_fz168_ignores_email_and_own_site_url() -> None:
    html = (
        "<html><body><footer>"
        '<a href="mailto:hello@shop.online">hello@shop.online</a>'
        '<a href="https://shop.online/">https://shop.online/</a>'
        "</footer>"
        + "<p>" + ("текст " * 20) + "</p></body></html>"
    )
    rows = check_fz168_pages([("https://shop.ru/", html)])
    assert rows == []


def test_fz168_still_flags_marketing_ui_after_strip() -> None:
    html = (
        "<html><body><header>"
        '<a href="https://shop.ru/">https://shop.ru/</a>'
        "<button>Free delivery</button>"
        "</header>"
        + "<p>" + ("текст " * 20) + "</p></body></html>"
    )
    rows = check_fz168_pages([("https://shop.ru/offer", html)])
    assert len(rows) == 1