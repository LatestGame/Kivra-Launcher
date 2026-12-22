<div align="center">

<img src="build/icon.png" width="96" alt="Kivra Launcher">

# Kivra Launcher

**Лаунчер Minecraft без рекламы: моды, сборки, друзья со звонками и показом экрана.**
Java Edition на Windows, macOS и Linux · Bedrock Edition на Windows

[![Последняя версия](https://img.shields.io/github/v/release/LatestGame/Kivra-Launcher?label=%D0%B2%D0%B5%D1%80%D1%81%D0%B8%D1%8F&color=2ecc8b)](https://github.com/LatestGame/Kivra-Launcher/releases/latest)

**[Скачать](https://github.com/LatestGame/Kivra-Launcher/releases/latest)** · [Сайт](https://latestgame.github.io/Kivra-Launcher/) · [История версий](CHANGELOG.md) · [English](#english)

<img src="docs/screens/library.jpg" alt="Главная: последняя сборка, время за неделю и библиотека">

</div>

## Скачать

Все файлы — на [странице последнего релиза](https://github.com/LatestGame/Kivra-Launcher/releases/latest) (в таблице `X.Y.Z` — номер версии).

| Система | Файл |
|---|---|
| Windows | `KivraLauncher-Setup-X.Y.Z.exe` — с установкой, `KivraLauncher-Portable-X.Y.Z.exe` — без установки |
| macOS, чип Apple | `KivraLauncher-macOS-X.Y.Z-arm64.dmg` |
| macOS, Intel | `KivraLauncher-macOS-X.Y.Z-x64.dmg` |
| Linux | `KivraLauncher-Linux-X.Y.Z-x86_64.AppImage` или `KivraLauncher-Linux-X.Y.Z-x64.zip` |

Сборки не подписаны платными сертификатами, поэтому система может предупредить при первом запуске:

- **Windows:** «Подробнее» → «Выполнить в любом случае».
- **macOS:** правый щелчок по приложению → «Открыть»; если не помогло — «Системные настройки» → «Конфиденциальность и безопасность» → «Всё равно открыть».
- **Linux:** для AppImage сначала `chmod +x KivraLauncher-Linux-*.AppImage`.

## Что умеет

### Сборки и моды

- Моды, модпаки, ресурспаки и шейдеры из **Modrinth** и **CurseForge**, установка в один клик вместе с зависимостями; можно отметить несколько сразу.
- Vanilla, Fabric, Quilt, Forge, NeoForge. Импорт и экспорт `.mrpack` / `.zip`, перенос сборок из других лаунчеров.
- Обновление модов и откат на прежнюю версию, удаление дубликатов, оптимизация FPS одной кнопкой.
- Список серверов и дополнения для Bedrock (CurseForge, MCPEDL).

<img src="docs/screens/discover.jpg" alt="Каталог модов">

### Друзья, чат и звонки

- Добавление по нику, без кодов. Общий чат и личные переписки, файлы и картинки, отметки о доставке.
- Голосовые и видеозвонки, показ экрана или окна до 60 кадров в секунду, проверка микрофона.
- Отправка сборки другу и игра в одиночном мире друга без проброса портов.

<img src="docs/screens/friends.jpg" alt="Друзья: звонок и чат">

Звонки идут напрямую между компьютерами. Если сеть одного из собеседников такое не пропускает, поможет другой Wi‑Fi, раздача с телефона или общая сеть Radmin VPN. У обоих должна стоять версия 1.6 или новее.

### Всё остальное

- **Если игра вылетела** — причина простыми словами и кнопка, которая её исправляет.
- **Копии миров** перед запуском и вручную, возврат одним нажатием.
- **Статистика:** время по дням и сборкам. Её можно скрыть в настройках.
- **ИИ-помощник** (со своим ключом Gemini, OpenAI, Claude, DeepSeek, Groq, OpenRouter, Mistral, через Ollama или свой сервер): разбирает журналы, ставит модпаки, меняет настройки. Сообщения, звонки и удаление сборки — только после вашего подтверждения.
- **Аккаунты** Microsoft, Ely.by и офлайн; 3D-просмотр и библиотека скинов.
- **22 языка**, тёмные и светлая темы, свои цвета, фон из фото или видео, галерея скриншотов.

<img src="docs/screens/stats.jpg" alt="Статистика">

## Разработка

```bash
npm install
npm start            # запуск из исходников
npm test             # тесты
npm run dist:win     # сборка для Windows
npm run dist:linux   # для Linux
npm run dist:mac     # для macOS (на Mac)
```

Релиз на все три системы собирает GitHub Actions при отправке тега `vX.Y`.

## English

**Kivra Launcher** is an ad-free Minecraft launcher: Java Edition on Windows, macOS and Linux, Bedrock Edition on Windows.

- Mods, modpacks, resource packs and shaders from **Modrinth** and **CurseForge** (**MCPEDL** for Bedrock); Vanilla, Fabric, Quilt, Forge, NeoForge; `.mrpack` / `.zip` import and export.
- Friends by nickname, chat with delivery marks, voice and video calls, screen sharing up to 60 FPS, modpack sharing and playing in a friend's world. Calls are peer-to-peer and both sides need 1.6 or newer.
- Crash explanations with one-click fixes, world backups, play-time statistics, an optional AI assistant with your own API key.
- Microsoft, Ely.by and offline accounts, 3D skin viewer, 22 interface languages, themes.

Download from the [latest release](https://github.com/LatestGame/Kivra-Launcher/releases/latest). Builds are not code-signed, so Windows and macOS may warn on first start.

---

Не является официальным продуктом Minecraft и не связан с Mojang Studios или Microsoft. Not an official Minecraft product; not affiliated with Mojang Studios or Microsoft.
