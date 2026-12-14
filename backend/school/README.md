# Py Nexus staff portal

This is a separate Node 24 application under backend/school. It serves the connected UI at / and creates its own edu_ tables on first start. It leaves the legacy internship app, Prisma models and offline preview unchanged. Use a dedicated database per school or coaching centre. Changing SCHOOL_MODE only changes terminology. Never reuse one database for different institutions.

## Local review

Use Node 24. Run the following in PowerShell from the repository root. Local SQLite uses built-in Node modules. Use fictional data for review.

```powershell
cd backend/school
node --test integration.cjs
$env:SCHOOL_SQLITE = Join-Path $HOME "nexus-review.sqlite"
$env:SCHOOL_MODE = "school"
$env:SCHOOL_NAME = "Example School"
$env:SCHOOL_HEAD_EMAIL = "head@example.org"
$env:SCHOOL_HEAD_NAME = "Principal"
$env:SCHOOL_HEAD_PASSWORD = [System.Net.NetworkCredential]::new("", (Read-Host "Initial password (12+ characters)" -AsSecureString)).Password
node server.cjs
```

Open http://127.0.0.1:3100 in the same machine's browser. Remove SCHOOL_HEAD_PASSWORD from the shell after initial setup. Subsequent starts use the stored credentials. For coaching use SCHOOL_MODE=coaching and a different database path. The test uses only temporary SQLite databases.

Sign in as head. Enroll a teacher and enter a class or course and a unique password. Sign out and sign in as that teacher to enroll students, mark a complete day's register, assign group work or raise a concern. Refresh to fetch changes made by other accounts. Search by name, ID, roll or group. The principal can view student records and respond to concerns. Only the reporting teacher and head can see that thread. Each teacher belongs to one group. Teachers sharing a group share its register and assignments. Dates use Asia/Kolkata.

## PostgreSQL review

Install the existing backend dependencies in backend, including pg. Set SCHOOL_DATABASE_URL to a dedicated PostgreSQL database URL using environment variables, not a committed file. This takes precedence over SQLite. The database user must be able to create tables and indexes on startup. The SQL file initializes empty databases and does not migrate old internship records. Test first on a disposable PostgreSQL instance. The local integration suite does not exercise PostgreSQL.

All JSON routes require POST, Content-Type application/json and X-Nexus set to 1. /login accepts email and password. /state returns the signed-in account's scoped directory, attendance, tasks and concerns. /logout revokes the cookie. Principal writes use /teachers and /reply. Teacher writes use /students, /attendance, /assignments and /concerns. Each write runs in a transaction and returns refreshed state.

## Before live use

Keep local until approved. Verify the UI in a browser and run PostgreSQL acceptance tests. Set up teacher password rotation and account recovery, staff deactivation, backups, audit history and retention before storing real student records. For production the server requires PostgreSQL and uses Secure cookies. Terminate HTTPS at a trusted proxy on the same host, set SCHOOL_ORIGIN to the exact HTTPS origin and configure appropriate rate limits. The server listens only on loopback.
