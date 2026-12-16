# Py Nexus | School and coaching management

Py Nexus gives a principal or coaching head a searchable student directory and gives teachers a daily register. The same application supports school classes and coaching courses. Each installation uses one institution and one database.

## What each role can do

| Workflow | Principal or head | Teacher |
| --- | --- | --- |
| Staff | Enroll a teacher and assign a class or course | Sign in to the assigned group |
| Students | Search all groups by name, student ID, roll number or group. Read records only. | Enroll students and view the assigned group |
| Attendance | Review a student's attendance | Mark a full daily register and correct previous entries |
| Assignments | Review work in a student's record | Assign work to the entire group with a due date |
| Concerns | Reply to a teacher and resolve the concern | Raise a question or complaint for a student and read the reply |

There are two staff roles. Students do not need accounts. A teacher belongs to one group. Teachers in the same group share assignments and attendance. Only the reporting teacher and the principal can see a concern.

## Architecture

```mermaid
flowchart TD
  A[Mobile or desktop browser] --> B[Vercel static UI]
  A -->|Same-origin staff requests| C[Vercel gateway]
  C -->|HTTPS and shared secret| D[Render Node.js API]
  D -->|Private connection| E[(PostgreSQL)]
  F[Render health check] -->|GET /health| D
```

- **frontend/public/index.html** contains the responsive interface. Tables become compact records on phones.
- **frontend/api/gateway.js** checks the browser origin and allowed actions. It forwards only the staff cookie to the configured API and keeps the gateway secret on the server.
- **server.cjs** checks role and group membership on every action. Login uses scrypt password hashes and eight-hour sessions. The database stores a digest of the session token.
- **schema.sql** defines staff, groups, students, sessions, attendance, assignments and concerns. A roll number is unique within a group. Each student has one attendance record per day.
- **db.cjs** runs each change in a transaction. PostgreSQL uses a bounded pool. SQLite is for local review. Dates follow Asia/Kolkata.

## Run locally on Windows

Install Node.js 24 and open PowerShell at the repository root. Use fictional records while testing.

```powershell
npm ci
npm test
$env:SCHOOL_SQLITE = Join-Path $HOME "py-nexus-school.sqlite"
$env:SCHOOL_MODE = "school"
$env:SCHOOL_NAME = "Example School"
$env:SCHOOL_HEAD_EMAIL = "head@example.org"
$env:SCHOOL_HEAD_PASSWORD = [System.Net.NetworkCredential]::new("", (Read-Host "Initial password, at least 12 characters" -AsSecureString)).Password
npm start
```

Open [the local portal](http://127.0.0.1:3100). The server creates the first head account only when the database has none. After stopping the first run, remove the bootstrap password with `Remove-Item Env:SCHOOL_HEAD_PASSWORD`. Changing the initial password variable does not reset an existing account.

Sign in as head, enroll a teacher and enter a class name. Sign out and use the teacher account to enroll students. Record attendance, assign work and raise a concern. Sign back in as head to search the directory and reply. Refresh to see changes made by other staff.

For coaching, set SCHOOL_MODE to coaching and choose a separate database. The mode changes labels. It does not partition data.

## Principal password recovery

Only a trusted hosting administrator can reset the principal password. Open the Render web service environment settings.

1. Keep `SCHOOL_HEAD_EMAIL` set to the existing principal email.
2. Set `SCHOOL_HEAD_PASSWORD` to a fresh password of 12–128 characters. Set `SCHOOL_HEAD_RESET_ID` to a new unique request label such as a UUID. Use letters, digits, hyphens or underscores, 8–80 characters.
3. Save and deploy both changes together. Check the service logs for “Principal password reset completed” and sign in with the new password. A rejected reset leaves the previous account intact.
4. Remove the password and request ID from the service environment after verification. Never put a password in Git, logs or chat.

A successful reset revokes all principal sessions. A consumed ID cannot run twice, even after a restart. Teacher accounts and school records are unaffected. The login page does not accept reset requests.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:browser
```

The integration suite uses disposable SQLite databases. To exercise PostgreSQL, set NEXUS_TEST_PG to a dedicated test database URL with permission to create schemas. The suite creates and drops a temporary schema. Never set this variable on a live service. The gateway test uses a mock upstream. The browser test starts a separate local server and checks the staff workflows and page width at 320, 390, 768 and 1366 pixels. CHROME_PATH can point to a local Chromium executable.

## Deploy the two services

1. In Render, create a Blueprint from the branch containing [render.yaml](render.yaml). The template requests a free web service and PostgreSQL database in Singapore. Review availability, expiry and cost before confirming. Use test records on the free plan.
2. Enter SCHOOL_NAME, SCHOOL_HEAD_EMAIL and SCHOOL_HEAD_PASSWORD in Render. Optionally set SCHOOL_HEAD_NAME and change SCHOOL_MODE. Render supplies SCHOOL_DATABASE_URL and generates GATEWAY_SECRET. Keep both private. Remove the bootstrap password after first setup.
3. Check the Render service's /health path. It queries the database and should return HTTP 200. Production staff endpoints require the gateway secret.
4. In Vercel, select the same repository and branch with the project root set to `frontend`. The build copies only the web page into `dist`. Use [frontend/vercel.json](frontend/vercel.json). Set RENDER_API_ORIGIN to the HTTPS Render service origin without a trailing slash. Copy the matching GATEWAY_SECRET into Vercel's server environment. Never give an untrusted preview access to the production database.
5. Deploy Vercel. Confirm login, logout, a teacher enrollment, attendance and a concern reply with fictional records. A working sign-in page alone does not verify the API. The Render API and the Vercel gateway must agree on the same secret.

## Operating limits

The current scope is a small institution. Each refresh loads the authorized directory and history. The sign-in limiter is per process and per email. Before using live student records, arrange durable database backups and test restoration, implement staff deactivation and teacher password recovery, define retention and audit requirements, and validate access with your institution. The schema initializes an empty database. It does not import records from earlier applications. Back up the database before any future schema migration.
