# Развёртывание Moonlander на VPS (Docker + Caddy HTTPS 443)

Инструкция для организатора Предметной недели по запуску **Moonlander** на чистом арендованном VPS с автоматическим HTTPS на стандартном порту `443` (совместимо со школьными сетями и фильтрацией ЕСПД) и сохранением базы данных SQLite (WAL) на постоянном томе.

## Требования к серверу

- **VPS**: 1–2 vCPU, 2–4 ГБ RAM, от 10 ГБ диска (Linux, например Ubuntu 24.04 LTS).
- **ПО**: установленные `docker` и плагин `docker compose` (v2).
- **Сеть и DNS**:
  - Доменное имя с `A`-записью, указывающей на публичный IP сервера.
  - Открытые входящие порты `80/tcp` (для проверки ACME и редиректа на HTTPS) и `443/tcp` (и опционально `443/udp` для HTTP/3).
  - Никакие нестандартные порты наружу не публикуются; вся статика, шрифты и ресурсы **Конструктора автопилота** отдаются с этого же домена без обращений к внешним CDN.

## Быстрый запуск

1. Скопируйте репозиторий на сервер и перейдите в его каталог:

   ```bash
   git clone <URL-репозитория> moonlander
   cd moonlander
   ```

2. Создайте файл `.env` из шаблона и задайте свой домен и надёжный пароль организатора для `/teacher`:

   ```bash
   cp .env.example .env
   nano .env
   ```

   Пример содержимого `.env`:

   ```env
   MOONLANDER_DOMAIN=moonlander.school.ru
   ORGANIZER_PASSWORD=сильный-пароль-учителя
   ```

3. Соберите и запустите контейнеры одной командой:

   ```bash
   docker compose up -d --build
   ```

   При первом старте Caddy автоматически получит TLS-сертификат Let's Encrypt для `MOONLANDER_DOMAIN` и настроит редирект с `http://` на `https://`.

4. Проверьте работу сервиса:

   ```bash
   docker compose ps
   curl -fsS https://moonlander.school.ru/api/health
   ```

   Ожидаемый ответ: `{"status":"ok","service":"moonlander"}`.
   - Главная страница (**Свободный полёт** и вход **Команд**): `https://<домен>/`
   - Панель учителя (создание **Сессий урока**, просмотр ПИН-кодов, выгрузка CSV): `https://<домен>/teacher`
   - Общее табло Предметной недели: `https://<домен>/leaderboard`
   - Экран проектора конкретного урока: `https://<домен>/projector/<КОД>`

## Хранение данных и резервное копирование SQLite (WAL)

База данных SQLite хранится в режиме WAL в постоянном Docker-томе `moonlander_data` по пути `/data/moonlander.db` (рядом могут находиться рабочие файлы `moonlander.db-wal` и `moonlander.db-shm`).

### Горячая резервная копия без остановки урока (рекомендуется)

Используйте встроенный в Node.js модуль `node:sqlite` и команду `VACUUM INTO` — она формирует консистентный снимок базы в один файл вместе со всеми изменениями из журнала WAL, не прерывая работу **Команд**:

```bash
mkdir -p backups
BACKUP_NAME="moonlander-$(date +%Y%m%d-%H%M%S).db"
docker compose exec -T app node -e "
  const { rmSync } = require('node:fs');
  const { DatabaseSync } = require('node:sqlite');
  rmSync('/tmp/backup.db', { force: true });
  const db = new DatabaseSync('/data/moonlander.db');
  db.exec(\"VACUUM INTO '/tmp/backup.db'\");
  db.close();
"
docker compose cp app:/tmp/backup.db "./backups/${BACKUP_NAME}"
docker compose exec -T app rm -f /tmp/backup.db
```

### Восстановление из резервной копии

Остановите контейнер `app`, замените файл базы (удалив старые `-wal`/`-shm` журналы) и запустите сервис снова:

```bash
docker compose stop app
docker compose run --rm -T -v "$(pwd)/backups:/backups:ro" --entrypoint sh app -c \
  'rm -f /data/moonlander.db /data/moonlander.db-wal /data/moonlander.db-shm && cp /backups/<ИМЯ_ФАЙЛА>.db /data/moonlander.db'
docker compose start app
```

## Обновление и обслуживание

- **Просмотр логов**: `docker compose logs -f app caddy`
- **Обновление до новой версии**: `git pull && docker compose up -d --build` (том `moonlander_data` и сертификаты в `caddy_data` сохраняются).
- **Остановка**: `docker compose down` (данные в именованных томах не удаляются).
