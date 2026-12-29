# GEMINI.md — ECE LAB Project Memory & Change History

This file records the project architecture, persistence conventions, and history of previous changes for **ECE LAB** so future sessions retain full context.

---

## 1. Project Overview

**ECE LAB** is a local, single-user electronics & embedded systems engineering workspace.

- **Backend:** Python / FastAPI (`backend/app/`) with SQLite persistence (`database/ece_lab.sqlite3`).
- **Frontend:** Vanilla HTML, CSS, and JavaScript (`frontend/`) served directly by FastAPI (no bundler/Node build required), plus locally vendored Three.js (`frontend/vendor/three.module.min.js`) for 3D circuit & PCB views.
- **Run locally (Windows PowerShell):**
  ```powershell
  .\scripts\run-dev.ps1
  ```
- **Run backend tests:**
  ```powershell
  .\.venv\Scripts\python.exe -m unittest discover -s backend\tests -v
  ```
- **Syntax-check frontend JS:**
  ```powershell
  node --check frontend\app.js
  node --check frontend\planner.js
  node --check frontend\chat-parts.js
  ```

---

## 2. Key Files & Responsibilities

| Area | File | Purpose |
| --- | --- | --- |
| Backend API & DB | `backend/app/main.py` | FastAPI routes, SQLite schema (`projects`, `guided_plans`, `circuit_workspaces`, `circuit_history`, `firmware_files`, `visual_workspaces`, `simulation_sessions`, catalogue tables). |
| Local Planner | `backend/app/planner.py` | Deterministic Arduino Uno R3 project recipes, single & combined (2–3 sensor) circuit/code/assembly builders. |
| AI Chat Proxy | `backend/app/chat.py` | Gemini/OpenAI/custom chat proxy, language handling (`auto`, `ta`, `tanglish`, `en`), and `[[PLAN: ...]]` extraction. |
| Backend Tests | `backend/tests/test_api.py`, `test_chat.py`, `test_planner.py` | API, circuit history, planner, and chat unit tests. |
| App Shell | `frontend/index.html` | Sidebar, topbar, dialogs (`#projectDialog`, `#componentViewerDialog`, `#circuitHistoryDialog`), cache-busted CSS/JS imports. |
| Core UI & Workspaces | `frontend/app.js` | Page routing, Projects, Component/Board libraries, Circuit Workspace (2D editor, auto-save, History dialog), Code Studio, 3D Model Studio, PCB Workspace, Simulation Lab. |
| 3D Bench | `frontend/bench.js` | Three.js 3D interactive Circuit & PCB views sharing state with `app.js`. |
| Project Assistant | `frontend/planner.js` | Chat UI, AI/local mode switching, automatic chat project-name analysis (`analyzeChatProjectName`), persistent chat history (`localStorage`), and Code Studio logic testing. |
| Chat Part Cards | `frontend/chat-parts.js` | Inline component galleries, pin-pair connection lists, and **Circuit connection** action button. |
| Styling | `frontend/styles.css`, `polish.css`, `workspace.css`, `planner.css`, `bench.css` | Light/dark theme, layout, dialog styles, and button alignment. |

---

## 3. History & Persistence Architecture

### Circuit Workspace History
- **Database table:** `circuit_history` in `database/ece_lab.sqlite3` stores `(id, project_id, project_title, board, workspace_json, firmware_json, created_at)`.
- **Endpoints:**
  - `GET /api/circuit-history` (optional `?project_id=...`) — returns saved circuit workspaces ordered by most recently updated, each paired with its attached `firmware` files. Also surfaces older `circuit_workspaces` rows that predate `circuit_history`.
  - `DELETE /api/circuit-history/{history_id}` — removes a history entry.
- **Automatic saving by project name:**
  - Every circuit edit in 2D (`app.js`) or 3D (`bench.js`) calls `pushCircuitUndo()`, which triggers a debounced auto-save (`scheduleCircuitAutoSave` / `flushCircuitAutoSave`) to `PUT /api/projects/{project_id}/circuit`.
  - Pending auto-saves flush automatically when switching projects or navigating away from Circuit Workspace.
  - `record_circuit_history()` upserts by `project_id` so each project maintains one clean, up-to-date history entry under its **project name**, and automatically stays in sync when a project is renamed (`PATCH /api/projects/{project_id}`) or firmware is saved (`PUT /api/projects/{project_id}/firmware`).
- **UI:** Clicking **History** in Circuit Workspace opens `#circuitHistoryDialog`, where users can filter (**All circuits** / **Current project**), inspect/copy attached firmware code, **Open circuit** (restoring the circuit and attaching its firmware), or **Open attached code** in Code Studio.

### Chatbot History (Project Assistant)
- **Storage:** Persisted in `localStorage` under `ece.conversations.v1` (with `sessionStorage` migration fallback).
- **Automatic project naming:** `analyzeChatProjectName(thread)` in `frontend/planner.js` runs on every `save()` and extracts a project name in priority order:
  1. Active/saved plan title (`thread.draft.title` or latest `message.setup.title`).
  2. Explicit project titles or Markdown headings from assistant replies (ignoring generic headings like *Parts*, *Wiring*, *Code*).
  3. Cleaned user project prompts (ignoring greetings like *"hi"* / *"hello"* and stripping lead-in phrases like *"I want to build a..."*) and recognized ECE project patterns (e.g., *ESP32 Weather Station*, *Parking Distance Indicator*, *Smart Greenhouse Monitor*).

---

## 4. UI & Maintenance Conventions

- **Cache busting:** Whenever editing CSS or JS files in `frontend/`, bump the `?v=...` query string in `frontend/index.html`.
- **Button alignment:** Primary buttons (`.button-primary`, `.top-create`, `.chatParts [data-setup]`) must keep `align-items: center; justify-content: center;` so text is vertically and horizontally centered.
- **Circuit Workspace header:** Keep only essential actions — **History**, **Code & test**, and **Save workspace** — and display the active project name as the page subtitle.
- **Safety scope:** Never claim electrical approval, compilation, or hardware verification; preserve `electrical_approval: false` in structural checks.

---

## 5. Change History Log

### 2026-12-29
1. **Fixed "Circuit connection" button alignment & label**
   - Centered flex alignment on `.chatParts [data-setup]` (`frontend/workspace.css`) and `.button-primary, .top-create` (`frontend/polish.css`).
   - Fixed label typo `Circuit conection` → `Circuit connection` in `frontend/chat-parts.js`.
2. **Added Circuit Workspace History with attached firmware code**
   - Added `circuit_history` SQLite table, `record_circuit_history()`, `GET /api/circuit-history`, and `DELETE /api/circuit-history/{history_id}` in `backend/app/main.py`.
   - Added **History** button and `#circuitHistoryDialog` modal in `frontend/index.html`, `frontend/app.js`, and `frontend/workspace.css`.
   - Added backend unit test `test_circuit_history_tracks_saved_workspaces_with_attached_firmware` in `backend/tests/test_api.py`.
3. **Simplified Circuit Workspace header actions**
   - Removed redundant `Parts library`, `Inspect parts`, and `Check structure` buttons from Circuit Workspace, keeping **History**, **Code & test**, and **Save workspace**.
4. **Automatic history saving by project name (Circuit + Chatbot)**
   - Added debounced auto-save (`scheduleCircuitAutoSave` / `flushCircuitAutoSave`) in `frontend/app.js` and per-project history upserts + rename/firmware sync in `backend/app/main.py`.
   - Added `analyzeChatProjectName()` and `localStorage` persistence in `frontend/planner.js` so chatbot history automatically analyzes conversations and saves them under the detected project name.
5. **Replaced Circuit Workspace subtitle with active project name**
   - Replaced `"Place parts and connect their terminals."` with `activeProject?.title` in `renderCircuit()` (`frontend/app.js`).
6. **Added `GEMINI.md`**
   - Created this project memory and change history file at `e:\ECE\GEMINI.md`.
7. **Preserved current page & workspace state across browser refreshes**
   - Added `persistNavState()` and `restoreNavState()` in `frontend/app.js` using `sessionStorage`/`localStorage` (`ece.nav.state.v1`) and URL hash sync (`history.replaceState`) so refreshing stays on the active page (all pages, including active project, project details, active lesson, and simulation demo) instead of resetting to Project Assistant.
8. **Fixed Vercel deployment (`500 FUNCTION_INVOCATION_FAILED`)**
   - Updated `backend/app/main.py` to automatically store SQLite at `/tmp/ece_lab.sqlite3` when `VERCEL` is set (since `/var/task` is read-only) and lazily initialize the database schema on cold starts.
   - Added `api/index.py` (Vercel Python ASGI entrypoint), root `requirements.txt`, `vercel.json` (building `frontend/` into `public/` for CDN serving and rewriting `/api/(.*)` to `/api/index`), and `.vercelignore`.
9. **Added Neon PostgreSQL database support**
   - Added `psycopg[binary]>=3.2,<4` to `requirements.txt` and `backend/requirements.txt`, and documented `DATABASE_URL` in `.env.example`.
   - Updated `backend/app/main.py` to automatically connect to Neon PostgreSQL when `DATABASE_URL`, `POSTGRES_URL`, or `NEON_DATABASE_URL` is set, while falling back to SQLite locally. Replaced SQLite-only syntax (`sqlite_sequence`, `lastrowid`, `INSERT OR IGNORE`) with cross-database SQL (`app_meta`, `RETURNING id`, `ON CONFLICT DO NOTHING`, `LOWER(...) LIKE LOWER(...)`).
10. **Landing page, accounts, obsidian UI theme & auth polish**
   - Synced `frontend/` static assets into `backend/app/static/` for Vercel FastAPI deployments.
   - Removed the pause button from the landing page signal animation (`frontend/signal.js`) so it loops continuously, and removed `Workspaces` / `How it works` labels from `frontend/portal.js`.
   - Seeded default admin account (`admin@gmail.com` / `admin123`) in `backend/app/accounts.py`.
   - Added `frontend/theme-landing.css` applying the landing page's obsidian dark design across all workspace pages (defaulting to obsidian via `ece-lab-theme-v2`) and styled the Admin console & Members table in `frontend/signal.css`.
   - Removed the `Home` link from the account dropdown, hid `#replyLanguage`, fixed `.filter-bar .search-input-wrap` styling, and added custom obsidian **Confirm Logout** modals (`frontend/member.js`, `frontend/portal.js`).
   - Removed `.board-traces` background lines on auth pages and assigned distinct rotatable 3D components (`board-arduino-uno` on Login, `sensor-hc-sr04` on Sign up, `actuator-led` on Forgot password) in `frontend/portal.js` and `frontend/board.js`.
11. **Account Profile management & backend encrypted API key vault**
   - Added **Profile** option to the account dropdown (`frontend/index.html`, `frontend/member.js`) opening an obsidian two-card **Profile & Account** page (`frontend/app.js`, `frontend/theme-landing.css`) backed by `PATCH /account/profile` and `POST /account/password` (`backend/app/accounts.py`).
   - Added server-side authenticated encryption vault (`member_api_keys` table, `PUT /api/chat/key`, `DELETE /api/chat/key`) in `backend/app/chat.py` and `backend/app/main.py`, and updated `frontend/connection.js` & `frontend/planner.js` so provider API keys are never stored in browser memory or sent on chat requests.
   - Added unit tests `test_profile_and_password_updates` (`backend/tests/test_accounts.py`) and `test_backend_encrypted_api_key_vault_and_isolation` (`backend/tests/test_chat.py`).

> **Note for future updates:** Append a new dated entry under **Change History Log** whenever features, UI flows, or APIs are added or modified.
