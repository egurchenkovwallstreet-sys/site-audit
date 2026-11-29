# Прогресс разработки

Обновляется только после реализации и проверки каждого пункта.

## Продукт — фаза A завершена (2026-11-28)

Скан, UI, мобильная вёрстка, HTML-отчёты (490/990 ₽), регрессия по cron, **боевой домен** `https://audit152fz.online` — **готово для пользователей** (без оплаты отчётов).  
Дальше: **фаза B** — rate limit, SSRF, ЮKassa, приёмка → **`docs/launch-phase-b-tz.md`**.  
**Отложено (дополнение):** платный «глубокий скан» до 120 мин — `docs/mass-scale-tz.md` §13.

- [x] **Критерий готовности MVP:** end-to-end проверка сайта + честный отчёт на экране и в HTML (фаза A: скачивание отчёта без гейта — до включения ЮKassa).
- [x] **Домен и HTTPS:** `audit152fz.online` (см. B1 ниже).
- [ ] **Публичный коммерческий запуск:** rate limit + SSRF + оплата отчётов + приёмка B4.

## Итерация 2 — домен, self-hardening, UX (2026-11-27 … 2026-11-28)

- [x] **Надёжность скана:** фазы **10+10 мин**, частичный результат, автоповтор при сбое «наш», инциденты в `/admin/dashboard` (`032c3cc`).

- [x] **IDOR:** результаты только по `public_token`, UI `/check/{token}`, API `/api/scans/t/{token}/…` (`97dac2a`).
- [x] **Self-scan #310:** `/privacy`, футер, заголовки (Next + FastAPI + nginx), `server_tokens`, скрипт `scripts/apply-nginx-security.sh` (`e812336`).
- [x] **Юрблок Robokassa:** реквизиты ИП Русакова в футере, `/offer`, контакт `Audit152fz.online@yandex.ru` (без телефона в UI).
- [x] **Hotfix API 500:** middleware security headers — `del` вместо `headers.pop` (`3829335`).
- [x] **Политика ПДн:** анализ текста с приоритетом страницы `/privacy`, не JS главной (`015498f`).
- [x] **Nuclei:** таймаут **не** показываем на экране и **не** создаём finding; в API/отчёте тип `coverage` скрыт; дефолт лимита Nuclei **180 с** (`a2b8933`).
- [x] **UX «чистый скан»:** второй зелёный баннер по техрискам + фраза про 15% надёжных сайтов (`56bf484`).
- [x] **Деплой:** только `scripts/remote-redeploy.sh` (overlay `deploy/docker-compose.witty.yml` — порты **3001/8001**); не запускать голый `docker compose up` на VPS.

## Снимок продакшена (2026-11-28)

Подробности без секретов: **`docs/prod-snapshot.md`** (обновлять при смене инфры/лимитов).

- [x] **Прод (основной):** **https://audit152fz.online** — ориентир commit **`56bf484`**, деплой `scripts/remote-redeploy.sh`.
- [x] **Прод (отладка):** http://194.87.220.206:8080 — legacy nginx :8080.
- [x] **Прокси:** nginx **:8080** (UI+API) и **:8081** (Mailpit); backend `127.0.0.1:8001`, frontend `127.0.0.1:3001`; **Caddy из compose не запущен**; **:80** — другой проект (ai-aggregator).
- [x] **Контейнеры:** `postgres:16-alpine`, backend (Playwright+Nuclei), `site-audit-frontend`, `mailpit:v1.21`.
- [x] **Скан (факт в backend):** **30** стр., бюджет **600 с**, Playwright **14** URL, Nuclei **до 180 с** (внутри остатка бюджета), passive probes **12** — в серверном `.env` этих ключей нет, действуют дефолты `config.py`.
- [x] **`.env` на VPS:** URL/CORS/Mailpit/Postgres/SMTP→mailpit (тест); **GigaChat и ЮKassa не настроены**.
- [x] **UX на проде:** таймер **10:00**; при раннем `completed` — ускорение циферблата **+20%/с**, моргание **контура** (не цифр); stale/restart; все findings; HTML-отчёты без оплаты; **Итого** — compliance / security как в UI.
- [x] **Мобильная вёрстка:** `viewport`, меньший базовый шрифт ≤640px, форма/панель/таймер/кнопки на всю ширину, перенос заголовков, без горизонтального скролла.
- [x] **HTML-отчёты:** цветные блоки по критериям (compliance/security/access/SEO), карточки пунктов, акцент по уровню риска (`html_render.py`).
- [x] **Cron (MSK):** вс **01:30** strict regression, **1-е 01:15** panel 50.
- [ ] После каждого содержательного деплоя — сверить commit и при необходимости обновить дату в этом блоке и `docs/prod-snapshot.md`.

## Фаза B — запуск (домен, безопасность, оплата)

**ТЗ:** `docs/launch-phase-b-tz.md` — порядок B1→B4, чеклисты.

### B1. Домен и HTTPS

- [x] DNS **audit152fz.online** / **www** → `194.87.220.206` (Reg.ru).
- [x] Nginx `server_name` на `:80/:443`, Let's Encrypt (до **2027-02-25**), прод: **https://audit152fz.online**.
- [x] `.env` на VPS: `PUBLIC_SITE_URL`, API/CORS/return → `https://audit152fz.online`, redeploy.
- [ ] Яндекс/Google вебмастер, sitemap — `docs/seo-setup.md`.
- [ ] Закоммитить `deploy/nginx-site-audit-domain.conf` в репо (на сервере конфиг после certbot).

### B2. Безопасность (шаг 11)

- [x] Доступ к результатам только по **секретному токену** в URL (`public_token`, API `/api/scans/t/{token}`); перебор `/check/310` не работает.
- [x] Заголовки HSTS/CSP и др. на домене; `server_tokens off`; скрыт `X-Powered-By` (сайт сервиса).
- [x] Очередь сканов: max **2** параллельно, статус `queued`, ETA при **≥5** ожидающих (`scan_queue`, UI).
- [x] После деплоя: `running` → `queued`, слоты сброс, автозапуск очереди (`scan_recovery.py`).
- [x] Rate limit `POST /api/scans` (burst/час/сутки по IP), SSRF/валидация URL (`url_validation.py`).
- [ ] Ограничить доступ к Mailpit :8081 / Swagger в проде.
- [ ] Firewall, бэкапы Postgres, ротация секретов.

### B3. ЮKassa (шаг 8)

- [x] Robokassa: `POST /api/payments/create`, Result URL, запись в `payments`.
- [x] Гейт `paid-report/download` при заполненных `ROBOKASSA_*`; UI на `/check/{id}`.
- [x] Блок тарифов на главной; `docs/robokassa-setup.md`.
- [ ] Env Robokassa на VPS + тестовый платёж end-to-end.
- [ ] Тестовый платёж; превью vs полный отчёт — `docs/report-policy.md`.

### B4. Финал (шаг 12)

- [ ] Регрессия и приёмка на боевом домене.
- [ ] Снимок прода и дата в этом файле.

## Фаза A — качество проверки и UX (без оплаты и GigaChat) — завершена

### Итерация 1 (2025-11-21)

- [x] SPA: один проход по JS-бандлам (`analyze_spa_bundles`), без двойной загрузки.
- [x] Иностранные SDK: поиск только в `script`/`iframe`, не в CSP meta.
- [x] Политика ПДн: дополнительный разбор `sitemap.xml`.
- [x] Контекст проверки в API (`context`: политика, согласие, источник, scope).
- [x] Миграция `scans.context_json`.
- [x] Скан завершается успешно даже без находок (не падает на «пустом» отчёте).
- [x] UI: шаги прогресса, блок «Что проверили», зелёный баннер при чистом 152-ФЗ.
- [x] Главная: убрана реклама подписки, добавлено пояснение scope.
- [x] `scripts/regression_urls.json` + `scripts/regression_scan.py`.
- [x] Прогон регрессии на VPS после деплоя (Darom + example.com).
- [x] Пользовательская проверка UI — продукт принят к запуску (2026-11-27); фаза B в `docs/launch-phase-b-tz.md`.

### Итерация 1.5 — строгая политика ПДн (2025-11-21)

- [x] Убраны ложные срабатывания: «152-ФЗ» в meta, слова «политика ПДн» на лендинге.
- [x] «Найдена» только: текст документа (≥500 зн., юр. формулировки), проверенная страница по ссылке, SPA с маршрутом/текстом политики.
- [x] Тест `backend/tests/test_privacy_detection.py`.
- [x] Self-scan на VPS: политика не «найдена» по маркетингу; штраф «нет политики» на лендинге сервиса.
- [x] okno.ru на VPS (API): политика на `/politika-konfidencialnosti`, факты по формам/SDK.
- [x] Полная регрессия `regression_scan.py` на VPS после всех правок.

### Итерация 1.5.1 — sitemap и крупные сайты (ЦИАН) (2025-11-22)

- [x] Исключены `*.xml.gz` и sitemap из списка «проверенных страниц» (не HTML).
- [x] Сиды обхода: `/legal-documents/`, типовые пути политики до sitemap.
- [x] Политика на антиботе: подтверждение по `back_location` (Servicepipe), без чтения текста.
- [x] Тесты `test_sitemap_scan.py`, дополнение `test_privacy_detection.py`.
- [x] cian.ru на VPS: `privacy_found`, без ложного штрафа за отсутствие политики.

### Итерация 1.4.1 — ложный антибот (2025-11-21)

- [x] Убраны широкие маркеры (антибот в тексте политики); отдельный тип `access`, не «факт 152-ФЗ».
- [x] Пояснение при HTTP 200 + заглушка/пустое тело.
- [x] UI: зелёный «без штрафов» только если `pages_checked > 0`; при антиботе — «не проверяли», не «не обнаружена».
- [x] Контекст при недоступном HTML: `privacy_found` / `consent_found` = `null`.

### Итерация 1.4 — мульти‑страница (2025-11-21)

- [x] Мульти‑страница: вход, ссылки, sitemap (исторически до **15** URL; на проде сейчас **30** — см. «Снимок продакшена»).
- [x] Комплаенс по всем страницам (формы, аналитика, политика).
- [x] UI: счётчик и раскрываемый список проверенных страниц.
- [x] Playwright для сайтов, где все 15 URL — капча (Chromium, бюджет 8 URL; bootstrap по back_location и legal seeds)..

### Итерация 1.3 — обход антибота (2025-11-21)

- [x] Fallback `/contacts/`, `/contact/`, `/kontakty/` при 403/429/странице‑капче.
- [x] В контексте скана: `requested_url`, `scanned_url`, `used_fallback`.
- [x] Прогон etagi.com на VPS (регрессия, без ложного `no_privacy_policy`).

### Итерация 1.2 — привязка к нормам (2025-11-21)

- [x] `docs/compliance-legal-map.md` — матрица «152-ФЗ → что на сайте → КоАП».
- [x] `legal_basis.py` — преамбула в каждом факте (норма + что проверяли).
- [x] Cookie/баннер только при **реальной аналитике**, не «всегда».
- [x] Иностранные SDK только **аналитика/реклама** (не Firebase/CSP/jquery).
- [ ] Юрист: финальная верификация формулировок статей КоАП.

### Итерация 1.1 (2025-11-21)

- [x] Формы: штраф только если есть поля ПДн; исключены поиск, вход, служебные POST.
- [x] Согласие в SPA: не учитываем vendor-скрипты (jQuery и т.п.).
- [x] Чекбоксы `agreed` / consent; дедуп копий форм на странице (okno.ru).
- [x] okno.ru в регрессии на VPS (без ложного «7 форм без согласия»).

### Итерация 2 — Playwright (2025-11-22)

- [x] Chromium в backend (`mcr.microsoft.com/playwright/python:v1.49.1-jammy`), `playwright_fetch.py`, бюджет 8 URL.
- [x] Fallback при антиботе: bootstrap по `back_location` + legal seeds; повтор для юр. URL без текста политики.
- [x] Контекст: `playwright_urls`; тесты `test_playwright_integration.py`.
- [x] VPS: cian.ru scan **#173** — `privacy_found`, ~31 с (браузерные попытки); текст политики с IP дата-центра по-прежнему не отдаётся — остаётся `back_location`.
- [x] Полная регрессия `regression_scan.py` на VPS (Darom, example, okno, cian, etagi — OK, ~3 мин).

### Итерация 2 (продолжение)

- [x] Playwright для «пустых» SPA-оболочек и жёсткого антибота (полный текст политики, не только `back_location`).
- [x] Cookie / Referrer-Policy / Set-Cookie флаги (Referrer-Policy, HttpOnly, SameSite, Secure).
- [x] Расширение `regression_urls.json`: beautysova, avito, attik, neverssl (HTTP); полный прогон compliance+security.
- [x] `scripts/vps-regression.sh` — регрессия в backend-контейнере на VPS.
- [x] `scripts/regression_urls_panel50.json` — панель из **50** сайтов (smoke + 9 strict), `docs/regression-panel.md`.
- [x] Плановая регрессия: `scheduled-regression.sh` + cron (вс 01:30 strict, 1-е число 01:15 panel, окно 1–3 MSK).
- [x] Содержательная проверка политики (ч.4 ст. 18.1) — `privacy_policy_incomplete` (волна A1).
- [x] VPS 2025-11-22: Darom, okno, attik, cian — OK через `vps-regression.sh` (полный набор — по `deploy-workflow.md`).

---

## Шаг 1. Инициализация проекта

- [x] Создана структура `backend/`, `frontend/`, `scanner/`, `docs/`.
- [x] Создан файл `PROGRESS.md`.
- [x] Создан `README.md` с инструкцией локального запуска.
- [x] Создан `.env.example` с переменными приложения, БД, GigaChat и ЮKassa.
- [x] Backend и frontend запускаются локально, стартовые страницы доступны.

## Шаг 2. База данных и модели

- [x] Спроектирована схема БД (users, scans, findings, payments, subscriptions).
- [x] SQLAlchemy-модели и `access_level` / `min_level`.
- [x] Миграции Alembic (`backend/alembic/versions/20251121_0001_initial_schema.py`).
- [x] Миграция `context_json` для scans (`20251121_0002_scan_context.py`).
- [x] Docker Compose с PostgreSQL на сервере.
- [x] Проверено на VPS: `alembic upgrade` + `/api/health/db`.
- [x] Миграция `findings.penalty_code` + API (стабильная регрессия по кодам).

## Шаг 3. Интеграция сканеров

- [x] Пассивные тех. проверки (HTTPS, заголовки, утечки Server).
- [x] SPA-бандлы Flutter/JS для политики и согласия (`spa_bundle_scan.py`).
- [ ] ZAP/Nuclei на сервере (полный активный скан — позже).

## Шаг 4. Комплаенс-проверки

- [x] `backend/app/compliance/checker.py` — политика, cookie, формы, иностранные SDK.
- [x] **Глубина A1–A3** (`docs/scan-depth-roadmap.md`): политика ч.4, техзаголовки, трекеры; формы/реквизиты; обход контактов и legal-URL; при баннере — раскрытие cookie (`cookie_policy_*`).
- [x] **B0 security**: пассивные пробы типовых утечек (`.git`, `.env`, …) и mixed content на HTTPS-страницах.
- [x] **B1 / бюджет 10 мин**: Nuclei в скане, **30** приор. стр., Playwright 14, CORS/COOP/CORP, UI таймер **10:00** + ускорение циферблата при раннем `completed`.
- [x] **168-ФЗ + SEO**: `fz168_checker.py`, `seo_checker.py`, блок UI «SEO и разметка».
- [x] **SEO лендинга**: metadata/OG/JSON-LD, `app/robots.ts`, `app/sitemap.ts`, `docs/seo-setup.md`, `NEXT_PUBLIC_SITE_URL`.
- [x] Скачивание отчётов HTML: кнопки на `/check/{id}`, API `paid-report/download` (short/extended), печать в PDF в браузере.
- [x] Зависания: лимит `asyncio.wait_for` на скан, stale → failed, `POST /restart`, UI доп. таймер + автоперезапуск.
- [ ] **Оплата и PDF-сервер** (фаза B): ЮKassa, гейт перед скачиванием — **`docs/launch-phase-b-tz.md` § B3**, `docs/report-policy.md`.
- [x] robots.txt + sitemap.xml в поиске политики.
- [x] Привязка штрафов из справочника.
- [x] API: POST `/api/scans`, GET findings, контекст в GET scan.
- [x] Darom (`https://darom-app.online/`) — без ложных политика/cookie (проверено на VPS).
- [x] E-mail из Flutter-бандла (`main.dart.js`), в т.ч. Darom — `email_discover.py` + кэш SPA-скана.
- [x] Таймер **10:00** на экране; при раннем `completed` — ускорение циферблата (+5%/с к скорости), моргание, затем результат.
- [x] Кнопка «Отправить письмо» + API preview outreach (`docs/smtp-setup.md`).
- [x] Базовый прогон `regression_scan.py` на VPS.

## Шаг 5. Справочник штрафов

- [x] `backend/app/data/penalties.py` + цвета и remediation.
- [x] Штрафы в UI: ИП / юрлицо / повторное по ст. 13.11 (`koap_sanctions.py`, таблица в отчёте).
- [x] Блок **«Итого»:** compliance — все пункты в формулировке как критические; security — всего / критические (деплой `f704f15`).
- [ ] Проверено на сервере набором эталонных URL.

## Политика отчётов (согласовано)

- [x] `docs/report-policy.md`, `.cursor/rules/report-antibot-policy.mdc` — антибот, честный scope, отчёты 990/1990 только после оплаты.
- [x] Фаза A: на экране проверки все findings (подпись на форме).
- [ ] Paywall превью vs полный отчёт (фаза B, ЮKassa) — после B3.

## Шаг 6. Интеграция GigaChat

- [ ] Отложено (после фазы A).

## Шаг 7. Отчёты и уровни доступа

- [ ] Отложено (после фазы A).

## Шаг 8. Платежи

- [ ] **В плане (фаза B):** ЮKassa, гейт отчётов — чеклист `docs/launch-phase-b-tz.md` § B3.
- [x] Схема БД `payments` / подписки; `.env.example`; цены в UI 490/990

## Шаг 8.5. Подписка

- [ ] Отложено.

## Шаг 9. Главная страница

- [x] Главная с полем URL и кнопкой «Проверить» (Apple-стиль, тёмная тема).
- [x] Блок срочности на главной: риски КоАП, РКН, оффер и дисклеймер (`HomePitch`).
- [x] Страница результата `/check/[id]` (шаринг, noindex, опрос API).
- [x] Цветовая шкала штрафов и рисков в списке находок (green / yellow / red).
- [x] Факты / прогноз, масштаб UI +20%, scope на главной.
- [x] Проверено пользователем — переход к фазе B (домен/безопасность/оплата).

## Шаг 10. Страница отчёта

- [ ] Отложено (расширенный отчёт — после GigaChat).

## Шаг 11. Безопасность и ограничения

- [ ] Rate limit и валидация URL на API (см. `docs/launch-phase-b-tz.md` § B2).
- [ ] TLS, заголовки, firewall, бэкапы БД, закрытие служебных портов в проде.

## Шаг 12. Финальная проверка

- [ ] Приёмка на **боевом домене** + регрессия; оплата E2E (см. `docs/launch-phase-b-tz.md` § B4).

## Масштабирование (реклама, ≥20 параллельных сканов)

- [ ] ТЗ согласовано: `docs/mass-scale-tz.md` (очередь, воркеры, M1–M4).
- [ ] Не начата реализация.

## Фаза C — «Машина уведомлений» (Outreach)

**Старт только после полноценного запуска основного сервиса** (стабильный прод, приёмка фазы A; желательно готова монетизация из фазы B).

- [ ] ТЗ согласовано: `docs/outreach-machine-tz.md`
- [ ] Не начата реализация