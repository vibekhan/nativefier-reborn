# Nativefier Modernization & Electron Upgrade Implementation Plan

## 1. Objective & Context
- **Repository:** Fork of `nativefier/nativefier` (archived at v52.0.0, originally targeting Electron `25.7.0` and Node `16`/`18`).
- **Goal:** Upgrade the CLI packager (`src/`) and Electron wrapper shell (`app/`) to run cleanly on **Node.js 22+ LTS**, **TypeScript 5.x**, **`@electron/packager`**, and **Electron `45.5.0`** (latest stable), while preserving 100% backward compatibility with all existing Nativefier CLI flags and JSON configurations.
- **Target Primary OS:** Windows (x64/arm64), maintaining cross-platform compatibility for macOS and Linux.

---

## 2. Repository Architecture Overview
Before making edits, inspect the workspace layout:
- `package.json` — Root CLI dependencies, build scripts, ESLint/Jest configs, and `engines` constraints.
- `tsconfig.json` — Root TypeScript configuration for `src/`.
- `src/constants.ts` — Defines `DEFAULT_ELECTRON_VERSION` and `PLACEHOLDER_APP_DIR`.
- `src/build/buildNativefierApp.ts` — Invokes the Electron packager API to assemble the output binary.
- `src/helpers/upgrade/` — Logic for `--upgrade` flag and Electron release checks.
- `app/package.json` — Electron app runtime dependencies (`electron`, `@electron/remote` if present, etc.).
- `app/tsconfig.json` — TypeScript configuration for `app/src/`.
- `app/src/main.ts` — Electron main process lifecycle, `app.whenReady()`, protocol/certificate/session handlers.
- `app/src/preload.ts` — Preload script injected into `BrowserWindow` (Notification overrides, IPC hooks, screen-share source picker).
- `app/src/components/mainWindow.ts` — Creates the primary `BrowserWindow` and configures `webPreferences`.
- `app/src/components/loginWindow.ts` — HTTP Basic Auth prompt window.
- `app/src/helpers/windowEvents.ts` & `windowHelpers.ts` — Navigation, `setWindowOpenHandler`, new-window rules, and user-agent overrides.

---

## 3. Execution Phases

### Phase 1: Dependency & Toolchain Upgrade
1. **Update Root `package.json`:**
   - Replace deprecated `electron-packager` with `@electron/packager` (`^18.3.5` or latest compatible).
   - Replace deprecated `electron-osx-sign` / `electron-notarize` with `@electron/osx-sign` and `@electron/notarize` if referenced in root dependencies.
   - Update `electron` devDependency to `45.5.0`.
   - Update `typescript` (`^5.7.0`), `@types/node` (`^22.10.0`), `jest`, `ts-jest`, and ESLint plugins to versions compatible with TypeScript 5.
   - Update `"engines": { "node": ">= 20.0.0" }`.
2. **Update `app/package.json`:**
   - Update `electron` dependency/devDependency to `45.5.0`.
   - Audit all dependencies in `app/package.json` for native Node modules or deprecated Electron helpers and update them.
3. **Update `tsconfig.json` and `app/tsconfig.json`:**
   - Set `"target": "ES2022"` and `"moduleResolution": "node"` (or `"node16"` where compatible with CommonJS output).
   - Resolve any strict null-check or type-definition mismatches introduced by TypeScript 5 and `@types/node` v22.
4. **Run Installation:**
   - Execute `npm install` at the root and inside `app/` (`cd app && npm install && cd ..`).

---

### Phase 2: CLI & Packager Migration (`src/`)
1. **Update Default Electron Version (`src/constants.ts`):**
   - Change `DEFAULT_ELECTRON_VERSION` from `'25.7.0'` to `'45.5.0'`.
   - Update any version fallback strings in `src/cli.ts` or `src/options/optionsMain.ts`.
2. **Migrate `electron-packager` to `@electron/packager`:**
   - Locate all imports of `electron-packager` (primarily in `src/build/buildNativefierApp.ts` and test mocks).
   - Update import syntax to `import { packager } from '@electron/packager';` (or default/named export matching the installed `@electron/packager` type definitions).
   - Verify all `Options` properties passed to `packager(...)` (`dir`, `name`, `platform`, `arch`, `electronVersion`, `out`, `icon`, `asar`, `overwrite`, `win32metadata`, `appVersion`, `buildVersion`, `appCopyright`, `tmpdir`, `derefSymlinks`, `download`) conform to `@electron/packager` types.
3. **Verify Icon & Asset Helpers (`src/helpers/iconShellHelpers.ts`, `src/build/prepareElectronApp.ts`):**
   - Ensure `png-to-ico` / `icns` generation works cleanly on Node 22+ without deprecated `Buffer()` constructor warnings or broken sharp/jimp peer dependencies.

---

### Phase 3: Electron 26 → 45 Breaking Changes (`app/src/`)
Audit and update `app/src/` to resolve breaking changes introduced between Electron 26 and Electron 45:

1. **Sandbox & Context Isolation Defaults (`app/src/components/mainWindow.ts` & `loginWindow.ts`):**
   - Electron 28+ sets `sandbox: true` by default on `BrowserWindow`. Because `app/src/preload.ts` uses Node/Electron imports (`ipcRenderer`, `fs`/`path` or helper modules), explicitly set `sandbox: false` inside `webPreferences` alongside `contextIsolation: true` (or refactor preload to strictly use `contextBridge` + IPC if full sandboxing is desired).
   - Ensure `nodeIntegration: false` remains enforced for remote web content.
2. **Removed `ipcRenderer.sendTo()` (`app/src/preload.ts` & `app/src/main.ts`):**
   - Electron 28 removed `ipcRenderer.sendTo(webContentsId, ...)`.
   - Search `app/src/` for any `.sendTo(` calls. Replace them by sending via `ipcRenderer.send(...)` to the main process (`ipcMain.on(...)`) and forwarding to the target `BrowserWindow.webContents.send(...)`.
3. **Removed `<webview>` `enableremotemodule` & Legacy Window Open Events:**
   - Remove any references to `enableremotemodule` or `nativeWindowOpen` in `webPreferences` (removed in modern Electron; `window.open` uses `setWindowOpenHandler` exclusively).
   - Verify `webContents.setWindowOpenHandler(({ url, frameName, features }) => ...)` in `app/src/helpers/windowEvents.ts` returns valid `{ action: 'allow' | 'deny', overrideBrowserWindowOptions?: ... }` objects matching Electron 45 typings.
4. **Protocol & Session APIs (`app/src/main.ts`):**
   - Replace any deprecated `protocol.registerStringProtocol`, `protocol.registerFileProtocol`, or `protocol.registerHttpProtocol` calls with `protocol.handle(...)` if used.
   - Verify `session.defaultSession.setPermissionRequestHandler` and `setDisplayMediaRequestHandler` (for screen sharing / Google Meet / Teams in web wrappers) match Electron 45 signatures.
5. **Command-Line Switches & GPU Flags (`app/src/main.ts`):**
   - Verify `--ignore-gpu-blacklist` maps cleanly to `app.commandLine.appendSwitch('ignore-gpu-blocklist')` (Chromium renamed blacklist → blocklist).
   - Ensure `--disable-old-build-warning-yesiknowitisinsecure` and `--widevine` flags continue functioning without errors.

---

### Phase 4: Build, Test & End-to-End Verification
1. **Compile Both Projects:**
   - Run `npm run build` (must compile both `app/` and `src/` with zero TypeScript errors).
   - Run `npm run lint` and fix any formatting or lint rules triggered by updated code.
2. **Run Unit & Integration Tests:**
   - Run `npm test` (update any Jest snapshots or mock signatures that still expect `electron-packager` instead of `@electron/packager` or `25.7.0` instead of `45.5.0`).
3. **Live Windows Build Smoke Test:**
   - Link the CLI locally (`npm link` or `node lib/cli.js`).
   - Run a test build targeting Windows:
     ```bash
     node lib/cli.js --platform windows --arch x64 --name "TestApp" --electron-version 45.5.0 "[https://example.com](https://example.com)" ./dist-test
     ```
   - Launch `./dist-test/TestApp-win32-x64/TestApp.exe` and verify:
     1. The window opens without DevTools console errors or preload crashes.
     2. External links open in the default Windows browser while internal URLs stay inside the app.
     3. Right-click context menu, zoom (`Ctrl++`/`Ctrl+-`), DevTools toggle, and system tray (`--tray`) work properly.
     4. No `25.7.0` artifacts remain in `app/package.json` inside `resources/app/`.

---

## 4. Agent Guardrails & Instructions
- **Preserve CLI Surface:** Do not remove or rename any existing CLI flags in `src/cli.ts`.
- **Clean Git Commits:** Make atomic commits per phase (`chore: update dependencies to Electron 45`, `feat: migrate to @electron/packager`, `fix: update app preload and IPC for Electron 45`).
- **Report Blockers:** If an upstream Nativefier dependency (e.g., `page-icon` or `electron-dl`) has unmaintained sub-dependencies incompatible with Electron 45, replace or vendor the minimal function directly inside `src/` or `app/src/` rather than downgrading Electron.