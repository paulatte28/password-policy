# #23 PasswordPolicy Checker

> **A Web-Based System for Evaluating Password Policy Compliance and Security Risks**  
> **Course:** System Administration and Maintenance – IT23/L (Code: 3493 • 7:30–9:30PM)  
> **Author:** Kristine Paula S. Coretico  
> **Unit:** Systems Administration and Security Unit

---

## System Overview

**PasswordPolicy Checker** is a full-stack security compliance and policy governance platform built with **FastAPI**, **SQLAlchemy**, **React**, and **Vite**. It enables organizations to author, import, evaluate, compare, audit, and enforce password policies against industry benchmarks (**NIST SP 800-63B**, **OWASP ASVS v4.0**, **CIS Security Benchmark v8**, and **Custom Organization Standards**).

### Key Features

1. **6-Dimension Compliance Engine**
   - **Password Length:** Evaluates minimum/maximum character length against benchmark thresholds.
   - **Password Complexity:** Checks character diversity (uppercase, lowercase, digits, symbols, minimum categories).
   - **Account Lockout:** Validates failed-attempt thresholds, lockout duration, and reset windows against brute-force attacks.
   - **Password Expiration:** Assesses minimum and maximum password age against modern guidance (e.g., NIST SP 800-63B).
   - **Password Reuse (History):** Evaluates password history retention depth.
   - **Defense-in-Depth & Hygiene:** Screens common/breached passwords (including live **Have I Been Pwned** SHA-1 k-anonymity check), username exclusion, and MFA readiness.

2. **Role-Based Access Control (RBAC) & Review Workflow**
   - **Administrator:** Manages user accounts, configures custom benchmark standards, views audit logs, and activates approved policies for application accounts.
   - **Security Analyst:** Authors or imports policies (`.json`, `.csv`, `.inf`), runs compliance evaluations, compares reports, revises policies flagged by auditors, and notifies administrators for activation.
   - **Auditor (Read-Only):** Inspects evaluation reports, policy comparisons, and activity logs, and submits structured review feedback (`Approved`, `Needs Revision`, `Flagged`, `Comment`).

3. **Report Review Lifecycle, Revision Flow & Enforcement**
   - Every saved report tracks a `review_status` (`Pending Review`, `Needs Revision`, `Flagged`, `Addressed`, `Approved`).
   - If an Auditor marks a report as **`Needs Revision`** or **`Flagged`**, the system **blocks Administrator activation requests** for that report until the Security Analyst revises the policy in the Policy Editor and submits a new evaluation (linked via `parent_report_id`) or addresses the findings.
   - Actionable controls appear directly in **Reports**, **Auditor Review & Feedback**, and **Notifications** (including quick `Revise Policy`, `Mark Addressed`, `Approve Report`, and `Request Revision` actions).

4. **Archive & Restore**
   - Dedicated **Archive** page in the sidebar for both **Archived Reports** and **Archived Notifications**, with full **Restore** support and audit logging (`REPORT_ARCHIVED`, `REPORT_RESTORED`).

5. **Export & Auditability**
   - Export evaluation reports as **CSV** or **Print / Save PDF**.
   - Full **Activity Log** tracking logins, policy evaluations, imports, exports, feedback, activation requests, and archiving.

---

## Architectural Stack

- **Backend:** Python (FastAPI + SQLAlchemy + Pydantic)
- **Frontend:** React + Vite + Lucide Icons + Chart.js
- **Database:** Supabase PostgreSQL (with automatic local SQLite fallback `passwordpolicy.db` in development)
- **Authentication:** JWT (`HS256`) with BCrypt password hashing & server-side `UserSession` tracking

---

## Setup Guide

### Prerequisites

- **Python 3.10+**
- **Node.js 18+** & **npm**
- **Git**

### 1. Clone the Repository

```powershell
git clone https://github.com/paulatte28/password-policy.git
cd password-policy
```

### 2. Backend Setup (Python & FastAPI)

Create and activate a virtual environment, then install dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Configure environment variables in `backend/.env` (optional for local SQLite; required for PostgreSQL or custom bootstrap accounts):

```env
# Optional: Leave unset locally to use SQLite (passwordpolicy.db)
# DATABASE_URL=postgresql://postgres.[YOUR-PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres

# Optional: Bootstrap initial accounts (passwords must be 15–72 characters)
# BOOTSTRAP_ADMIN_EMAIL=admin@secpolicy.org
# BOOTSTRAP_ADMIN_PASSWORD=YourStrongAdminPassword15+
# BOOTSTRAP_ANALYST_EMAIL=analyst@secpolicy.org
# BOOTSTRAP_ANALYST_PASSWORD=YourStrongAnalystPassword15+
# BOOTSTRAP_AUDITOR_EMAIL=auditor@secpolicy.org
# BOOTSTRAP_AUDITOR_PASSWORD=YourStrongAuditorPassword15+
```

> **Note:** On the Login page, you can also click **Seed Demo Accounts** (or call `POST /api/users/seed-demo`) when no accounts exist yet, or sign in with your configured bootstrap accounts.

### 3. Frontend Setup (React + Vite)

```powershell
cd frontend
npm install
cd ..
```

---

## How to Run

### Option 1: One-Click Startup (Windows)

Double-click or run:

```powershell
.\start_all.bat
```

This launches both the FastAPI backend (`http://localhost:8000`) and Vite React frontend (`http://localhost:5173`) in separate terminal windows.

### Option 2: Run Manually

**Terminal 1 — FastAPI Backend:**

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload --port 8000
```

- Backend API: **http://localhost:8000**
- Swagger / OpenAPI Docs: **http://localhost:8000/docs**

**Terminal 2 — React + Vite Frontend:**

```powershell
cd frontend
npm run dev
```

- Web App: **http://localhost:5173**

---

## Supabase PostgreSQL & Keepalive

To connect a live **Supabase** database:

1. Set `DATABASE_URL` in `backend/.env` (or in your hosting provider's environment variables):
   ```env
   DATABASE_URL=postgresql://postgres.[YOUR-PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres
   ```
2. Restart the backend. SQLAlchemy will automatically create and migrate all required tables.

### Keep the Free Supabase Project Active

The GitHub Actions workflow in [`.github/workflows/supabase-keepalive.yml`](.github/workflows/supabase-keepalive.yml) calls `/api/keepalive` four times per day to query `standard_definitions` and keep the database active.

1. Generate a token with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. In your deployment environment (e.g., Vercel), set `DATABASE_URL` and `KEEPALIVE_TOKEN`.
3. In GitHub **Settings → Secrets and variables → Actions → New repository secret**, add `KEEPALIVE_TOKEN` with the same value.
4. Trigger **Actions → Supabase keepalive → Run workflow** to verify (`{"status":"ok"}`).
