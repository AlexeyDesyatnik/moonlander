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

Остановите контейнер `app`, скопируйте резервную копию во временный файл на том же томе `/data`, проверьте её целостность через `PRAGMA integrity_check` и только после успешной проверки замените рабочую базу (удалив старые `-wal`/`-shm` журналы). При опечатке в имени файла, нехватке места или повреждённой копии исходная база остаётся нетронутой:

```bash
BACKUP_FILE="<ИМЯ_ФАЙЛА>.db"
docker compose stop app
docker compose run --rm -T \
  -e BACKUP_FILE="${BACKUP_FILE}" \
  -v "$(pwd)/backups:/backups:ro" \
  --entrypoint sh app -c '
    set -eu
    SRC="/backups/${BACKUP_FILE}"
    TMP="/data/moonlander.db.restore"
    cleanup() { rm -f "$TMP"; }
    trap cleanup EXIT

    test -s "$SRC"
    cp "$SRC" "$TMP"
    node -e "
      const { DatabaseSync } = require(\"node:sqlite\");
      const db = new DatabaseSync(process.argv[1], { readOnly: true });
      const rows = db.prepare(\"PRAGMA integrity_check\").all();
      db.close();
      if (rows.length !== 1 || rows[0].integrity_check !== \"ok\") {
        console.error(\"integrity_check failed:\", rows);
        process.exit(1);
      }
    " "$TMP"

    mv -f "$TMP" /data/moonlander.db
    rm -f /data/moonlander.db-wal /data/moonlander.db-shm
  ' && docker compose start app
```

## Автоматический деплой через GitHub Actions (GHCR + SSH)

Чтобы не собирать Docker-образ вручную на VPS при каждом обновлении, в репозитории настроен workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml). Он запускается вручную кнопкой в GitHub и делает следующее:

1. Прогоняет `npm run typecheck` и `npm test` на раннере GitHub.
2. Собирает Docker-образ и публикует его в GitHub Container Registry (`ghcr.io/alexeydesyatnik/moonlander`) с тегами `sha-<коммит>` и `latest`.
3. Подключается по SSH к VPS, синхронизирует `docker-compose.yml`, `Caddyfile` и `scripts/deploy-remote.sh` (файл `.env` на сервере не трогает).
4. Скачивает новый образ, делает горячий бэкап SQLite в `./backups/pre-deploy-*.db` (хранит последние 10), перезапускает контейнеры без сборки, перезагружает Caddy и проверяет `/api/health`.

### Одноразовая настройка

1. **Создайте отдельный SSH-ключ для деплоя** (на VPS или локально, без passphrase):

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/moonlander_deploy -N "" -C "github-actions-moonlander"
   ```

   Добавьте публичный ключ (`~/.ssh/moonlander_deploy.pub`) в `~/.ssh/authorized_keys` того пользователя на VPS, у которого есть права запускать `docker compose` (он должен состоять в группе `docker` или быть `root`).

2. **Добавьте секреты в GitHub** (`Settings` → `Secrets and variables` → `Actions` → `New repository secret`):

   | Секрет | Обязателен | Пример / описание |
   | --- | --- | --- |
   | `VPS_HOST` | Да | IP-адрес или домен VPS (`203.0.113.10`) |
   | `VPS_USER` | Да | SSH-пользователь (`root` или `deploy`) |
   | `VPS_SSH_KEY` | Да | Полное содержимое приватного ключа (`~/.ssh/moonlander_deploy`) |
   | `VPS_APP_DIR` | Да | Путь к каталогу с `.env` на VPS (например `/root/moonlander` или `/opt/moonlander`) |
   | `VPS_PORT` | Нет | SSH-порт, если отличается от `22` |
   | `VPS_SSH_KNOWN_HOSTS` | Да | Заранее проверенная строка из `ssh-keyscan -H <VPS_HOST>` (или с `-p <VPS_PORT>`) для строгой проверки подлинности хоста |

   > Для приватных репозиториев отдельный токен для GHCR не требуется: workflow передаёт временный `GITHUB_TOKEN` по stdin и сразу выполняет `docker logout ghcr.io` после скачивания образа.

### Как задеплоить новую версию

1. Запушьте изменения в нужную ветку (обычно `main`).
2. Откройте в GitHub вкладку **Actions** → **Deploy to VPS** → **Run workflow**.
3. Оставьте поле `image_tag` пустым и нажмите **Run workflow**.

### Как откатиться на предыдущую версию

1. Откройте **Actions** → **Deploy to VPS** → **Run workflow**.
2. В поле `image_tag` укажите тег нужной прошлой сборки (например `sha-a1b2c3d` — его можно посмотреть в сводке прошлого запуска или в разделе **Packages** репозитория).
3. Workflow пропустит сборку, сразу скачает указанный образ на VPS, сделает бэкап текущей БД и перезапустит сервис.

## Обновление и обслуживание

- **Просмотр логов**: `docker compose logs -f app caddy`
- **Ручное обновление без GitHub Actions**: `git pull && docker compose up -d --build` (том `moonlander_data` и сертификаты в `caddy_data` сохраняются).
- **Остановка**: `docker compose down` (данные в именованных томах не удаляются).
