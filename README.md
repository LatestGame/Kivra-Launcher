<div align="center">

<img src="build/icon.png" width="96" alt="Kivra Launcher">

# Kivra Launcher

**An ad-free Minecraft launcher: mods, modpacks, friends with calls and screen sharing.**
Java Edition on Windows, macOS and Linux · Bedrock Edition on Windows

[![Latest version](https://img.shields.io/github/v/release/LatestGame/Kivra-Launcher?label=version&color=2ecc8b)](https://github.com/LatestGame/Kivra-Launcher/releases/latest)

**[Download](https://github.com/LatestGame/Kivra-Launcher/releases/latest)** · [Website](https://latestgame.github.io/Kivra-Launcher/) · [Changelog](CHANGELOG.md)

<img src="docs/screens/library.jpg" alt="Home: last instance, this week's play time and the library">

</div>

## Download

All files are on the [latest release page](https://github.com/LatestGame/Kivra-Launcher/releases/latest) (`X.Y.Z` is the version number).

| System | File |
|---|---|
| Windows | `KivraLauncher-Setup-X.Y.Z.exe` (installer) or `KivraLauncher-Portable-X.Y.Z.exe` (no installation) |
| macOS, Apple silicon | `KivraLauncher-macOS-X.Y.Z-arm64.dmg` |
| macOS, Intel | `KivraLauncher-macOS-X.Y.Z-x64.dmg` |
| Linux | `KivraLauncher-Linux-X.Y.Z-x86_64.AppImage` or `KivraLauncher-Linux-X.Y.Z-x64.zip` |

The builds are not code-signed, so your system may warn you on first start:

- **Windows:** "More info" → "Run anyway".
- **macOS:** right-click the app → "Open"; if that does not help, "System Settings" → "Privacy & Security" → "Open Anyway".
- **Linux:** for the AppImage, run `chmod +x KivraLauncher-Linux-*.AppImage` first.

## Features

### Instances and mods

- Mods, modpacks, resource packs and shaders from **Modrinth** and **CurseForge**, one-click install with dependencies; select several at once.
- Vanilla, Fabric, Quilt, Forge, NeoForge. `.mrpack` / `.zip` import and export, instance import from other launchers.
- Mod updates and rollback, duplicate removal, one-click FPS optimization.
- Server list and Bedrock add-ons (CurseForge, MCPEDL).

<img src="docs/screens/discover.jpg" alt="Mod catalog">

### Friends, chat and calls

- Add friends by nickname, no codes. General and private chats, files and pictures, delivery marks.
- Voice and video calls, screen or window sharing up to 60 FPS, microphone test.
- Send your modpack to a friend and play in their single-player world without port forwarding.

<img src="docs/screens/friends.jpg" alt="Friends: call and chat">

Calls go directly between computers. If one side's network blocks that, try another Wi-Fi, a phone hotspot or a shared Radmin VPN network. Both sides need version 1.6 or newer.

### And more

- **Crash help:** the reason in plain words and a button that fixes it.
- **World backups** before launch and on demand, restore in one click.
- **Statistics:** play time by day and instance. Can be hidden in settings.
- **AI assistant** (with your own Gemini, OpenAI, Claude, DeepSeek, Groq, OpenRouter or Mistral key, Ollama or your own server): reads logs, installs modpacks, changes settings. Messages, calls and instance deletion only after you confirm.
- **Accounts:** Microsoft, Ely.by and offline; 3D skin viewer and skin library.
- **22 languages**, dark and light themes, custom colors, photo or video background, screenshot gallery.

<img src="docs/screens/stats.jpg" alt="Statistics">

## Development

```bash
npm install
npm start            # run from source
npm test             # tests
npm run dist:win     # Windows build
npm run dist:linux   # Linux build
npm run dist:mac     # macOS build (on a Mac)
```

GitHub Actions builds releases for all three systems when a `vX.Y` tag is pushed.

---

Not an official Minecraft product; not affiliated with Mojang Studios or Microsoft.
