# Robokassa — настройка оплаты отчётов

## Переменные `.env` на VPS (не в git)

```env
ROBOKASSA_MERCHANT_LOGIN=...
ROBOKASSA_PASSWORD1=...
ROBOKASSA_PASSWORD2=...
ROBOKASSA_TEST_MODE=true
PUBLIC_SITE_URL=https://audit152fz.online
```

Пока три поля `ROBOKASSA_*` пустые, **скачивание отчётов без гейта** (режим разработки).  
Когда логин и оба пароля заданы — **скачивание только после `succeeded` в таблице `payments`**.

## URL в личном кабинете Robokassa

| Параметр | Значение |
|----------|----------|
| Result URL | `https://audit152fz.online/api/payments/robokassa/result` |
| Success URL | можно оставить пустым (передаём в счёте) или `https://audit152fz.online/api/payments/robokassa/success` |
| Fail URL | `https://audit152fz.online/api/payments/robokassa/fail` |
| Метод Result URL | **POST** |

Подпись: классический **MD5**, пароль №2 для Result URL.

## API

- `GET /api/payments/public-config` — включена ли оплата и цены.
- `GET /api/payments/scans/t/{token}/status` — какие варианты отчёта оплачены.
- `POST /api/payments/create` — `{ "scan_token", "variant": "short"|"extended" }` → `payment_url`.
- `POST /api/payments/robokassa/result` — callback Robokassa (ответ `OK{InvId}`).

`InvId` = `payments.id` в БД.

## Чеки 54-ФЗ

Включите облачную кассу в настройках магазина Robokassa; наименование услуги — «Отчёт по проверке сайта» (краткий / расширенный).

## Проверка

1. `ROBOKASSA_TEST_MODE=true`, тестовый платёж из страницы `/check/{token}`.
2. После Result URL статус в админке → блок «Оплаты».
3. Скачивание HTML без 402.

*Версия: 2026-11-29.*