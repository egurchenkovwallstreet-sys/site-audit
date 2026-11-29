# Robokassa — боевые платежи (чеклист)

Магазин **Audit152fz.online** — статус «Активен».

**Временные цены для проверки:** краткий **11 ₽**, расширенный **13 ₽** (код + `REPORT_PRICE_*_RUB` в `.env`). Потом вернуть **490 / 990**.

---

## Шаг 1. Технические настройки в ЛК Robokassa

Вкладка **Технические настройки** магазина:

| Поле | Значение | Важно |
|------|----------|--------|
| Идентификатор | `Audit152fz.online` | **точно** как в ЛК (регистр) |
| Алгоритм хеша | **MD5** | как сейчас |
| Result URL | `https://audit152fz.online/api/payments/robokassa/result` | Метод **POST**, не GET |
| Success URL | `https://audit152fz.online/payment/complete` | GET; можно также `.../api/payments/robokassa/success` → редирект на `/payment/complete` |
| Fail URL | `https://audit152fz.online/payment/fail` | GET; можно также `.../api/payments/robokassa/fail` → редирект на `/payment/fail` |

Не ставьте Success/Fail на главную `/` — после оплаты пользователь попадёт на новую проверку вместо скачивания отчёта.

Пароль №1 / №2 — **скопировать** (кнопка «показать»), не светить в чатах.

---

## Шаг 2. `.env` на VPS

Файл: `/root/apps/site-audit/.env` (вручную, не в git).

```env
PUBLIC_SITE_URL=https://audit152fz.online
ROBOKASSA_MERCHANT_LOGIN=Audit152fz.online
ROBOKASSA_PASSWORD1=...
ROBOKASSA_PASSWORD2=...
ROBOKASSA_TEST_MODE=false
REPORT_PRICE_SHORT_RUB=11
REPORT_PRICE_EXTENDED_RUB=13
```

Перезапуск только backend:

```bash
cd /root/apps/site-audit && docker compose -f docker-compose.yml -f deploy/docker-compose.witty.yml up -d backend
```

Проверка (без секретов):

```bash
curl -s https://audit152fz.online/api/payments/public-config
```

Ожидаем: `"payments_enabled": true`, `"prices": {"short": 11, "extended": 13}`.

---

## Шаг 3. 54-ФЗ (чек)

В ЛК Robokassa: подключена **облачная касса**, в чеке позиция вроде «Отчёт по проверке сайта (краткий/расширенный)».

---

## Шаг 4. Боевой тест

1. Завершить скан на https://audit152fz.online  
2. **Оплатить и скачать** — 11 или 13 ₽ (реальная карта)  
3. После оплаты — страница `/payment/complete?InvId=...` → **Скачать отчёт** / **На главную**  
4. Админка → блок **Оплаты** — строка `succeeded`  
5. Повторное скачивание без повторной оплаты  

Если оплата прошла, а скачивание 402:

- ЛК → Result URL = POST на `/api/payments/robokassa/result`  
- Пароль №2 = тот же, что в `.env`  
- Логи: `docker logs site-audit-backend-1 --tail 50`

---

## Шаг 5. После успешного теста

1. В `.env`: `REPORT_PRICE_SHORT_RUB=490`, `REPORT_PRICE_EXTENDED_RUB=990`  
2. Обновить `frontend/src/lib/operatorLegal.ts` и оферту  
3. Пересобрать frontend + backend на VPS  

---

*Версия: 2026-11-29.*