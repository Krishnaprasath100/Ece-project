# ECE LAB

ECE LAB is a local, multi-account engineering workspace for project planning, catalogue lookup, circuit graph editing, source editing, conceptual assembly, PCB placement previews, and virtual logic demonstrations.

## Run on Windows

From PowerShell in this repository:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\scripts\run-dev.ps1
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765). FastAPI's interactive API reference is at [http://127.0.0.1:8765/docs](http://127.0.0.1:8765/docs).

The browser UI uses plain HTML, CSS, and JavaScript and is served by FastAPI. It needs no Node or frontend package installation. Python package installation needs registry access once; normal runtime is local. The SQLite database is created at `database/ece_lab.sqlite3`. Set `ECE_LAB_DB_PATH` in the PowerShell session to choose a different location.

## Accounts and administrator setup

Open `/signup` to create a member account. For the initial administrator, expand **Administrator setup** on that form and enter the private key from `database/admin-setup.txt`. A local SQLite launch generates it next to the database. For PostgreSQL or Vercel, set a long random `ECE_ADMIN_KEY` in the server environment before signup. The key can provision one administrator per database. Keep the file private and remove it after setup. Existing unassigned projects and simulation records go to this administrator.

Save the recovery code shown after signup. The forgot password page uses this code with the registered email address, revokes prior sessions and issues a replacement code. No email is sent. Session cookies last seven days. The workspace account menu links administrators to `/admin` for member search, suspension and reactivation. Keep the lab local until access controls for public registration, HTTPS and rate limiting are configured.

To run API checks:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend\tests -v
```

Docker setup is available with Docker Compose:

```powershell
docker-compose up --build
```

## Chat and guided testing

Open **History** to delete an individual conversation or choose **Clear all chats**. This removes drafts and messages from this tab, leaving built projects intact. The arrow in the header returns to the previous workspace page.

For a combined build, try “motion and temperature” in the local planner. Choose **Any match** for OR logic or **All match** for AND logic. Review the default thresholds and pin map, then select **Build in workspace**. In Code Studio, choose **Run test** and move the sliders. Combined tests use the original recipe logic and require the original sketch and matching saved wiring. They support two or three distinct sensors and one LED. Use connected AI for design guidance on other architectures.

Choose **Connect Gemini** in Project Assistant, enter a Google AI Studio API key and select **Use AI chat**. The default is Gemini 3.5 Flash-Lite. Use a free-tier project for free usage within its quota. Choose **Load my models** to check alternatives, or select OpenAI in the provider menu. Without a connection the local planner remains available.

For automatic Gemini chat on this single-user localhost server, set ECE_GEMINI_KEY in the server process environment before launch. Optionally set ECE_GEMINI_MODEL. Anyone with access to the server can use its quota. Keep it on localhost. Never put the key in a message. For a key entered in the browser, the app keeps it in page memory and sends it through the backend to the selected provider for each AI request. Refresh or disconnect to clear the browser key. Up to 12 recent messages go to the provider, including earlier local messages in that conversation. Start a new chat for a separate context. Provider charges may apply.

Auto follows the language and script of the conversation. Use the selector to request Tamil, Tanglish or English. Other languages depend on the selected model. To use an administrator-configured chat service instead, set the server environment variables in `.env.example` before launch and choose the model from the planner menu.

Try a parking indicator below 30 cm. Review the proposed Uno circuit, select **Build in workspace**, then **Run test** in Code Studio. Select a sample in the results table to inspect its output. When a page key is active, **Ask AI about this sample** sends the selected input, rules and LED states to that provider.

## Current features

- Dashboard counts come from SQLite. Project records support create, edit, duplicate, save, delete, search, and JSON/Markdown export.
- Project workspaces persist circuit nodes and wires, firmware files, conceptual 3D assemblies, and PCB placement previews.
- The component and board catalogues cover starter families. Unknown prices, stock, datasheets, pins, and electrical limits remain explicitly unverified.
- The circuit canvas supports dragging catalogue blocks, adding user-entered terminal labels, connecting terminals, undo/redo, saving, and structural lint.
- Code Studio saves and downloads source. The ten guided Uno projects support virtual LED tests for threshold, comparison, output state and blink timing edits. To change the LED pin, select the Uno in Circuit Workspace, choose D8 through D12, save the circuit and update the pin in the sketch.
- The 3D Studio draws interactive procedural isometric blocks. PCB Workspace places generic blocks on a board outline.
- Simulation Lab provides water-level, fire-alarm, and RC command logic demos. Sessions are saved as virtual demo activity.
- The ECE assistant searches the local catalogue. Learning Center lessons have short quizzes. A browser-local display profile and theme settings are available.

## Engineering limits

This local edition does not include rate limiting or email verification. Keep the server on localhost. Generative chat requires a separate model provider. The logic test recognizes a limited set of Arduino statements and compares sampled outputs with the original project plan. It does not compile arbitrary code, model circuit physics, verify parts or test hardware. A match is specific to those samples. Check the exact hardware and circuit independently.

The circuit lint checks graph structure and some user-entered direction mismatches. It always returns `electrical_approval: false`. Firmware generation is explicitly uncompiled. 3D and PCB exports are workspace JSON, not GLB or Gerber manufacturing files.

## Project layout

- `frontend/`: responsive interface, styles, and browser interactions.
- `backend/app/main.py`: FastAPI routes, SQLite schema initialization, catalogue seed data, persistence, and structural checks.
- `backend/tests/`: API tests for project persistence, circuit review, catalogue status, firmware, assembly, and virtual sessions.
- `database/`: local SQLite data, generated on first run.
- `scripts/run-dev.ps1`: Windows development launcher; prefers `.venv` when present.
- `Dockerfile`, `docker-compose.yml`: local container configuration.

The API uses the `/api` prefix and is documented by FastAPI's OpenAPI page.

## Circuit and PCB views

The default view uses WebGL and locally bundled Three.js. Use **Schematic** or **2D layout** to edit the same data without WebGL. Drag an empty area to orbit, drag a component to reposition it, use Shift + drag to pan and scroll to zoom. **Fit** restores the camera.

In Circuit Workspace, select a part and choose a terminal, then select another part and terminal. The wire list highlights the two ends. On an empty circuit, **Create parking sensor demo** creates a separate guided project. **Run logic** compares the current connections with the guided plan and uses the saved supported sketch in Code Studio. Vary the input to see the LED change. **Trace wires** on a custom circuit animates connection paths only. Moving dots are visual guides and do not represent current, timing or voltage.

In PCB Workspace, **Add circuit parts** adds missing parts from the saved schematic without routing tracks. Review placement, rotate and drag parts, then save the preview. Footprints, mounting holes, wire positions, colours and component dimensions are illustrative. Verify actual pinouts, current, voltage and footprint dimensions independently.

Blender 4.5 LTS sources are in scripts/build_parts.py and scripts/lab-parts.blend. Running Blender with --background --factory-startup --python scripts/build_parts.py regenerates the blend file and frontend/lab-parts.json, replacing edits to the generated files. Other parts use the shared procedural component meshes. Three.js is vendored with its MIT license in frontend/vendor.

