import os
import json
import csv
import io
import time
import hashlib
import urllib.request
import datetime
import secrets
from typing import List, Optional
from fastapi import FastAPI, Depends, Header, HTTPException, Query, status, UploadFile, File, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from sqlalchemy import or_, text, inspect

from backend.database import engine, Base, get_db
from backend.models import (
    User, PolicySetting, StandardDefinition, EvaluationReport, AuditLog,
    ActivePolicy, LoginState, PasswordHistory, UserSession, ReportFeedback, Notification
)
from backend.schemas import (
    LoginRequest, TokenResponse, UserResponse, UserCreate, UserUpdate, PasswordChange, ProfileUpdate,
    PolicyInput, PolicyEvaluateRequest, EvaluationResult, StandardUpdate,
    FeedbackCreate, FeedbackResponse, NotifyAdminRequest, NotificationResponse, HibpTestRequest
)
from backend.auth import (
    hash_password, verify_password, create_access_token,
    get_current_user, require_admin, require_analyst_or_admin, require_auditor_or_admin
)
from backend.compliance_engine import evaluate_policy
from backend.seed_data import seed_database
from backend.policy_enforcement import (
    get_active_policy, get_login_state, validate_password, remember_password, check_pwned_password
)

# Create tables
Base.metadata.create_all(bind=engine)


def ensure_schema_columns():
    """Add new columns to existing tables when upgrading an existing DB."""
    inspector = inspect(engine)
    tables = inspector.get_table_names()
    if "evaluation_reports" in tables:
        existing_cols = {col["name"] for col in inspector.get_columns("evaluation_reports")}
        with engine.begin() as conn:
            if "review_status" not in existing_cols:
                conn.execute(text("ALTER TABLE evaluation_reports ADD COLUMN review_status VARCHAR(50) NOT NULL DEFAULT 'Pending Review'"))
            if "parent_report_id" not in existing_cols:
                conn.execute(text("ALTER TABLE evaluation_reports ADD COLUMN parent_report_id INTEGER"))
            if "is_archived" not in existing_cols:
                conn.execute(text("ALTER TABLE evaluation_reports ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE"))
            if "archived_at" not in existing_cols:
                conn.execute(text("ALTER TABLE evaluation_reports ADD COLUMN archived_at TIMESTAMP"))
            if "archived_by" not in existing_cols:
                conn.execute(text("ALTER TABLE evaluation_reports ADD COLUMN archived_by VARCHAR(255)"))
    if "notifications" in tables:
        notif_cols = {col["name"] for col in inspector.get_columns("notifications")}
        with engine.begin() as conn:
            if "is_archived" not in notif_cols:
                conn.execute(text("ALTER TABLE notifications ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE"))


ensure_schema_columns()

# Seed database on initial startup
with Session(bind=engine) as db:
    seed_database(db)
    # Backfill review_status for existing reports that already have feedback
    reports_pending = db.query(EvaluationReport).filter(EvaluationReport.review_status == "Pending Review").all()
    for rep in reports_pending:
        latest_fb = (
            db.query(ReportFeedback)
            .filter(ReportFeedback.report_id == rep.id, ReportFeedback.status.in_(["Approved", "Needs Revision", "Flagged", "Addressed"]))
            .order_by(ReportFeedback.created_at.desc())
            .first()
        )
        if latest_fb:
            rep.review_status = latest_fb.status
    db.commit()

app = FastAPI(
    title="PasswordPolicy Checker API",
    description="Backend API for Evaluating Password Policy Compliance and Security Risks (IT23/L #23)",
    version="2.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json"
)

@app.get("/docs", include_in_schema=False)
def docs_redirect():
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/api/docs")

# Enable CORS for React frontend (Vite default port 5173, 5174, 3000, etc.)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ALLOWED_ROLES = ("Administrator", "Security Analyst", "Auditor")

def normalize_role(role: Optional[str]) -> Optional[str]:
    if role == "Viewer":
        return "Auditor"
    return role

def record_audit(db: Session, action: str, details: str, user_name: str, user_role: str, ip: str = "127.0.0.1", score: Optional[float] = None, commit: bool = True):
    audit = AuditLog(
        action=action,
        details=details,
        user_name=user_name,
        user_role=user_role,
        ip_address=ip,
        score_snapshot=score,
        timestamp=datetime.datetime.utcnow()
    )
    db.add(audit)
    if commit:
        db.commit()

# -------------------------------------------------------------
# AUTHENTICATION ENDPOINTS
# -------------------------------------------------------------
@app.post("/api/auth/login", response_model=TokenResponse)
def login(creds: LoginRequest, request: Request, db: Session = Depends(get_db)):
    now = datetime.datetime.utcnow()
    client_ip = request.client.host if request.client else "127.0.0.1"
    normalized_email = creds.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not user or not user.is_active:
        record_audit(db, "LOGIN_FAILED", f"Failed sign-in attempt for email '{normalized_email}' (unknown or inactive account).", normalized_email or "Unknown", "Unauthenticated", client_ip)
        raise HTTPException(status_code=401, detail="Invalid email or password")
    state = get_login_state(db, user.id)
    if state.locked_until and state.locked_until > now:
        record_audit(db, "LOGIN_FAILED", f"Blocked sign-in attempt for locked account {user.email}.", user.full_name, user.role, client_ip)
        raise HTTPException(status_code=429, detail="Account temporarily locked. Try again later.")
    policy = get_active_policy(db)
    if not verify_password(creds.password, user.hashed_password):
        window = (policy.lockout_reset_min if policy else 15)
        if state.last_failed_at and now > state.last_failed_at + datetime.timedelta(minutes=window):
            state.failed_attempts = 0
        state.failed_attempts += 1
        state.last_failed_at = now
        limit = policy.max_failed_attempts if policy else 5
        if limit and state.failed_attempts >= limit:
            state.locked_until = now + datetime.timedelta(minutes=policy.lockout_duration_min if policy else 15)
            state.failed_attempts = 0
        if state.locked_until and state.locked_until > now:
            record_audit(db, "ACCOUNT_LOCKED", f"Account {user.email} temporarily locked after failed sign-in attempts.", user.full_name, user.role, client_ip, commit=False)
        else:
            record_audit(db, "LOGIN_FAILED", f"Invalid password attempt for {user.email}.", user.full_name, user.role, client_ip, commit=False)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password"
        )
    state.failed_attempts = 0
    state.locked_until = None
    state.last_failed_at = None
    session_id = secrets.token_hex(32)
    token = create_access_token({"sub": user.email, "jti": session_id})
    db.add(UserSession(id=session_id, user_id=user.id, expires_at=now + datetime.timedelta(hours=24)))
    record_audit(db, "USER_LOGIN", f"User {user.full_name} ({user.email}) logged in successfully.", user.full_name, user.role, client_ip, commit=False)
    db.commit()

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role,
            "department": user.department,
            "must_change_password": False,
        }
    }

@app.get("/api/auth/me")
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    state = get_login_state(db, current_user.id)
    policy = get_active_policy(db)
    now = datetime.datetime.utcnow()
    return {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "role": current_user.role,
        "department": current_user.department,
        "must_change_password": False,
    }


@app.post("/api/auth/logout")
def logout(request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    import jwt
    from backend.auth import SECRET_KEY, ALGORITHM
    token = request.headers.get("authorization", "").removeprefix("Bearer ")
    session_id = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])["jti"]
    db.delete(db.get(UserSession, session_id))
    db.commit()
    return {"message": "Signed out"}


@app.post("/api/auth/change-password")
def change_password(payload: PasswordChange, request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    policy = get_active_policy(db)
    validate_password(payload.new_password, current_user.email, policy, db, current_user.id)
    if verify_password(payload.new_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Choose a different password")
    db.add(PasswordHistory(user_id=current_user.id, password_hash=current_user.hashed_password))
    current_user.hashed_password = hash_password(payload.new_password)
    remember_password(db, current_user.id)
    db.query(UserSession).filter(UserSession.user_id == current_user.id).delete(synchronize_session=False)
    db.commit()
    record_audit(db, "PASSWORD_CHANGED", f"User {current_user.email} changed their password", current_user.full_name, current_user.role, request.client.host if request.client else "127.0.0.1")
    return {"message": "Password changed. Sign in again."}


@app.put("/api/auth/profile")
def update_profile(payload: ProfileUpdate, request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cleaned_name = payload.full_name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Full name cannot be empty")
    current_user.full_name = cleaned_name
    db.commit()
    db.refresh(current_user)
    record_audit(db, "PROFILE_UPDATED", f"User {current_user.email} updated display name", current_user.full_name, current_user.role, request.client.host if request.client else "127.0.0.1")
    state = get_login_state(db, current_user.id)
    return {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "role": current_user.role,
        "department": current_user.department,
        "is_active": current_user.is_active,
        "must_change_password": state.must_change_password,
    }

# -------------------------------------------------------------
# USER MANAGEMENT (ADMINISTRATOR ONLY)
# -------------------------------------------------------------
@app.get("/api/users", response_model=List[UserResponse])
def list_users(current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.query(User).order_by(User.id.asc()).all()


def generate_temp_password(email: str, policy, db: Session, user_id: Optional[int] = None) -> str:
    """Generate a policy-compliant one-time temporary password."""
    from string import ascii_letters, digits

    length = min(72, max(20, policy.min_length if policy else 15), policy.max_length if policy else 72)
    if length < 4 or (policy and policy.min_length > length):
        raise HTTPException(status_code=400, detail="Active policy cannot generate a usable temporary password")

    alphabet = ascii_letters + digits + "!@#$%*?"
    for _ in range(12):
        characters = [
            secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ"),
            secrets.choice("abcdefghjkmnpqrstuvwxyz"),
            secrets.choice(digits),
            secrets.choice("!@#$%*?"),
        ]
        characters += [secrets.choice(alphabet) for _ in range(length - 4)]
        secrets.SystemRandom().shuffle(characters)
        candidate = "".join(characters)
        try:
            validate_password(candidate, email, policy, db, user_id, enforce_age=False)
            return candidate
        except HTTPException:
            continue
    raise HTTPException(status_code=400, detail="Could not generate a password that satisfies the active policy")


CORE_ACCOUNTS = (
    ("admin@secpolicy.org", "Kristine Paula S. Coretico", "Administrator", "Systems Administration & Security Unit"),
    ("analyst@secpolicy.org", "Alex Vance", "Security Analyst", "IT Security & Assurance"),
    ("auditor@secpolicy.org", "Jordan Lee", "Auditor", "IT Audit & Compliance"),
)


@app.post("/api/users/seed-demo")
def seed_demo_users(request: Request, response: Response, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Remove legacy/extra accounts and provision fresh Admin, Analyst, and Auditor accounts with one-time passwords."""
    policy = get_active_policy(db)
    core_emails = {email for email, _, _, _ in CORE_ACCOUNTS}

    # Remove all users outside the 3 core accounts (keeping current_user's row only if it's one of them; otherwise replace cleanly)
    extra_users = db.query(User).filter(~User.email.in_(core_emails)).all()
    if extra_users:
        extra_ids = [u.id for u in extra_users if u.id != current_user.id]
        if extra_ids:
            db.query(UserSession).filter(UserSession.user_id.in_(extra_ids)).delete(synchronize_session=False)
            db.query(PasswordHistory).filter(PasswordHistory.user_id.in_(extra_ids)).delete(synchronize_session=False)
            db.query(LoginState).filter(LoginState.user_id.in_(extra_ids)).delete(synchronize_session=False)
            db.query(User).filter(User.id.in_(extra_ids)).delete(synchronize_session=False)

    created = []
    for email, name, role, department in CORE_ACCOUNTS:
        user = db.query(User).filter(User.email == email).first()
        password = generate_temp_password(email, policy, db, user.id if user else None)
        password_hash = hash_password(password)
        if user is None:
            user = User(email=email, full_name=name, role=role, department=department, hashed_password=password_hash, is_active=True)
            db.add(user)
            db.flush()
        else:
            user.full_name = name
            user.role = role
            user.department = department
            user.hashed_password = password_hash
            user.is_active = True
        state = get_login_state(db, user.id)
        state.must_change_password = True
        state.failed_attempts = 0
        state.locked_until = None
        if user.id != current_user.id:
            db.query(UserSession).filter(UserSession.user_id == user.id).delete(synchronize_session=False)
        created.append({"email": email, "full_name": name, "role": role, "temporary_password": password})

    db.commit()
    record_audit(db, "PROVISION_CORE_ACCOUNTS", f"Provisioned {len(created)} core role accounts", current_user.full_name, current_user.role, request.client.host if request.client else "127.0.0.1")
    response.headers["Cache-Control"] = "no-store"
    return {"created": created, "skipped": []}

@app.post("/api/users", response_model=UserResponse)
def create_user(u: UserCreate, request: Request, response: Response, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    email = u.email.strip().lower()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="User with this email already exists")
    policy = get_active_policy(db)
    raw_password = (u.password or "").strip()
    generated_temp = None
    if raw_password:
        validate_password(raw_password, email, policy, db)
    else:
        raw_password = generate_temp_password(email, policy, db)
        generated_temp = raw_password

    role_val = normalize_role(u.role)
    if role_val not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail="Invalid role")
    
    new_user = User(
        email=email,
        full_name=u.full_name,
        role=role_val,
        department=u.department,
        hashed_password=hash_password(raw_password),
        is_active=True,
        created_at=datetime.datetime.utcnow()
    )
    db.add(new_user)
    db.flush()
    remember_password(db, new_user.id)
    get_login_state(db, new_user.id).must_change_password = True

    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(db, "CREATE_USER", f"Admin created user {new_user.email} with role {new_user.role}", current_user.full_name, current_user.role, client_ip, commit=False)
    db.commit()
    db.refresh(new_user)
    response.headers["Cache-Control"] = "no-store"
    return UserResponse(
        id=new_user.id,
        email=new_user.email,
        full_name=new_user.full_name,
        role=new_user.role,
        department=new_user.department,
        is_active=new_user.is_active,
        created_at=new_user.created_at,
        temporary_password=generated_temp or raw_password,
    )


@app.post("/api/users/{user_id}/reset-password")
def reset_user_password(user_id: int, request: Request, response: Response, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    policy = get_active_policy(db)
    temp_password = generate_temp_password(user.email, policy, db, user.id)
    db.add(PasswordHistory(user_id=user.id, password_hash=user.hashed_password))
    user.hashed_password = hash_password(temp_password)
    remember_password(db, user.id)
    state = get_login_state(db, user.id)
    state.must_change_password = True
    state.failed_attempts = 0
    state.locked_until = None
    db.query(UserSession).filter(UserSession.user_id == user.id).delete(synchronize_session=False)
    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(db, "RESET_PASSWORD", f"Admin reset password for {user.email}", current_user.full_name, current_user.role, client_ip, commit=False)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "temporary_password": temp_password,
    }

@app.put("/api/users/{user_id}", response_model=UserResponse)
def update_user(user_id: int, u: UserUpdate, request: Request, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    normalized_role = normalize_role(u.role) if u.role is not None else None
    if normalized_role is not None and normalized_role not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail="Invalid role")
    if user.role == "Administrator" and (normalized_role not in (None, "Administrator") or u.is_active is False):
        admins = db.query(User).filter(User.role == "Administrator", User.is_active == True).count()
        if admins <= 1:
            raise HTTPException(status_code=400, detail="At least one active administrator is required")
    if u.full_name is not None: user.full_name = u.full_name
    if normalized_role is not None: user.role = normalized_role
    if u.department is not None: user.department = u.department
    if u.is_active is not None: user.is_active = u.is_active
    if u.password:
        validate_password(u.password, user.email, get_active_policy(db), db, user.id, enforce_age=False)
        if verify_password(u.password, user.hashed_password):
            raise HTTPException(status_code=400, detail="Choose a different password")
        db.add(PasswordHistory(user_id=user.id, password_hash=user.hashed_password))
        user.hashed_password = hash_password(u.password)
        remember_password(db, user.id)
        get_login_state(db, user.id).must_change_password = True
        db.query(UserSession).filter(UserSession.user_id == user.id).delete(synchronize_session=False)

    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(db, "UPDATE_USER", f"Admin updated user {user.email}", current_user.full_name, current_user.role, client_ip, commit=False)
    db.commit()
    db.refresh(user)
    return user

# -------------------------------------------------------------
# STANDARDS ENDPOINTS
# -------------------------------------------------------------
@app.get("/api/standards", dependencies=[Depends(get_current_user)])
def get_standards(db: Session = Depends(get_db)):
    return db.query(StandardDefinition).all()

@app.get("/api/standards/{standard_id}", dependencies=[Depends(get_current_user)])
def get_standard_by_id(standard_id: str, db: Session = Depends(get_db)):
    std = db.query(StandardDefinition).filter(StandardDefinition.id == standard_id).first()
    if not std:
        raise HTTPException(status_code=404, detail="Standard not found")
    return std

@app.put("/api/standards/{standard_id}")
def update_standard(standard_id: str, payload: StandardUpdate, request: Request, current_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    std = db.query(StandardDefinition).filter(StandardDefinition.id == standard_id).first()
    if not std:
        raise HTTPException(status_code=404, detail="Standard not found")
    
    std.recommended_min_length = payload.recommended_min_length
    std.requires_complexity = payload.requires_complexity
    std.max_failed_attempts_threshold = payload.max_failed_attempts_threshold
    std.min_lockout_duration_minutes = payload.min_lockout_duration_minutes
    std.recommended_max_password_age_days = payload.recommended_max_password_age_days
    std.recommended_password_history_count = payload.recommended_password_history_count
    std.requires_breached_dictionary_check = payload.requires_breached_dictionary_check
    std.mfa_recommendation = payload.mfa_recommendation
    std.updated_at = datetime.datetime.utcnow()

    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(db, "UPDATE_STANDARD", f"Updated standard limits for {std.name}", current_user.full_name, current_user.role, client_ip, commit=False)
    db.commit()
    return std

# -------------------------------------------------------------
# POLICY EVALUATION & SAMPLES
# -------------------------------------------------------------
@app.get("/api/policies/active")
def active_policy(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    policy = get_active_policy(db)
    return policy.model_dump() if policy else None


@app.put("/api/policies/active")
def activate_policy(payload: PolicyInput, request: Request, db: Session = Depends(get_db), current_user: User = Depends(require_admin)):
    if payload.min_length > payload.max_length:
        raise HTTPException(status_code=400, detail="Minimum length cannot exceed maximum length")
    if payload.require_mfa:
        raise HTTPException(status_code=400, detail="MFA cannot be activated because this app has no second-factor verification yet")
    if payload.max_failed_attempts and payload.lockout_duration_min == 0:
        raise HTTPException(status_code=400, detail="Lockout duration must be greater than zero")
    active = db.get(ActivePolicy, 1)
    if active is None:
        active = ActivePolicy(id=1)
        db.add(active)
    active.rules_json = payload.model_dump_json()
    active.activated_at = datetime.datetime.utcnow()
    for user in db.query(User).filter(User.is_active == True).all():
        get_login_state(db, user.id).must_change_password = True
        if user.id != current_user.id and user.role in ("Security Analyst", "Auditor"):
            db.add(Notification(
                recipient_user_id=user.id,
                sender_name=current_user.full_name,
                sender_role=current_user.role,
                title=f"Policy Activated: {payload.name}",
                message=f"{current_user.full_name} activated '{payload.name}' for application accounts.",
                category="policy_activated",
            ))
    record_audit(db, "ACTIVATE_POLICY", f"Activated policy '{payload.name}' for application accounts", current_user.full_name, current_user.role, request.client.host if request.client else "127.0.0.1", commit=False)
    db.commit()
    return {"message": "Policy activated. Users must change passwords at next sign-in.", "policy": payload.model_dump()}


@app.get("/api/policies/samples", dependencies=[Depends(get_current_user)])
def get_policy_samples(db: Session = Depends(get_db)):
    presets = db.query(PolicySetting).filter(PolicySetting.is_sample_preset == True).all()
    return presets

@app.post("/api/policies/evaluate")
def evaluate_policy_endpoint(
    req: PolicyEvaluateRequest,
    request: Request,
    current_user: User = Depends(require_analyst_or_admin),
    db: Session = Depends(get_db)
):
    std = db.query(StandardDefinition).filter(StandardDefinition.id == req.standard_id).first()
    if not std:
        std = db.query(StandardDefinition).filter(StandardDefinition.id == "NIST_SP_800_63B").first()

    eval_result = evaluate_policy(req, std)
    evaluator_name = current_user.full_name if current_user else "Security Analyst"
    evaluator_role = current_user.role if current_user else "Security Analyst"

    report_id = None
    if req.save_report:
        report = EvaluationReport(
            policy_name=req.name,
            standard_id=std.id,
            standard_name=std.name,
            overall_compliance_score=eval_result["overall_compliance_score"],
            grade_letter=eval_result["grade_letter"],
            risk_level=eval_result["risk_level"],
            executive_summary=eval_result["executive_summary"],
            findings_json=json.dumps([f.dict() for f in eval_result["findings"]]),
            scores_breakdown_json=json.dumps(eval_result["scores_breakdown"].dict()),
            policy_snapshot_json=json.dumps(req.dict()),
            passed_count=eval_result["passed_count"],
            warning_count=eval_result["warning_count"],
            failed_count=eval_result["failed_count"],
            evaluated_by_user=evaluator_name,
            evaluated_at=datetime.datetime.utcnow(),
            review_status="Pending Review",
            parent_report_id=req.revised_from_report_id,
        )
        db.add(report)
        db.flush()
        report_id = report.id

        is_revision = False
        if req.revised_from_report_id:
            parent_rep = db.query(EvaluationReport).filter(EvaluationReport.id == req.revised_from_report_id).first()
            if parent_rep:
                is_revision = True
                if parent_rep.review_status in ("Needs Revision", "Flagged", "Pending Review"):
                    parent_rep.review_status = "Addressed"
                db.add(ReportFeedback(
                    report_id=parent_rep.id,
                    author_id=current_user.id,
                    author_name=evaluator_name,
                    author_role=evaluator_role,
                    status="Addressed",
                    comment=f"Policy revised and re-evaluated in Report #{report_id} ({eval_result['overall_compliance_score']}%, Grade {eval_result['grade_letter']}).",
                ))

        # Notify active Auditors that a new or revised evaluation report is ready for review
        auditors = db.query(User).filter(User.is_active == True, User.role == "Auditor", User.id != current_user.id).all()
        for auditor in auditors:
            db.add(Notification(
                recipient_user_id=auditor.id,
                sender_name=evaluator_name,
                sender_role=evaluator_role,
                title=(
                    f"Revised Report Ready ({eval_result['overall_compliance_score']}%): {req.name}"
                    if is_revision
                    else f"New Evaluation Report: {req.name} ({eval_result['overall_compliance_score']}%)"
                ),
                message=(
                    f"{evaluator_name} revised '{req.name}' (from Report #{req.revised_from_report_id}) against {std.name} — Grade {eval_result['grade_letter']}, {eval_result['risk_level']} Risk. Ready for re-audit."
                    if is_revision
                    else f"{evaluator_name} evaluated '{req.name}' against {std.name} (Grade {eval_result['grade_letter']}, {eval_result['risk_level']} Risk). Ready for audit review."
                ),
                category="info",
                report_id=report_id,
            ))

        client_ip = request.client.host if request.client else "127.0.0.1"
        record_audit(
            db, "POLICY_EVALUATION",
            f"Evaluated policy '{req.name}' against {std.name}. Score: {eval_result['overall_compliance_score']}% ({eval_result['grade_letter']})",
            evaluator_name, evaluator_role, client_ip, eval_result["overall_compliance_score"],
            commit=False
        )
        db.commit()

    return {
        "id": report_id,
        "policy_name": req.name,
        "standard_id": std.id,
        "standard_name": std.name,
        "overall_compliance_score": eval_result["overall_compliance_score"],
        "grade_letter": eval_result["grade_letter"],
        "risk_level": eval_result["risk_level"],
        "executive_summary": eval_result["executive_summary"],
        "scores_breakdown": eval_result["scores_breakdown"],
        "findings": eval_result["findings"],
        "passed_count": eval_result["passed_count"],
        "warning_count": eval_result["warning_count"],
        "failed_count": eval_result["failed_count"],
        "evaluated_at": datetime.datetime.utcnow(),
        "evaluated_by": evaluator_name,
        "review_status": "Pending Review",
        "parent_report_id": req.revised_from_report_id,
    }

@app.post("/api/policies/import")
async def import_policy_file(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(require_analyst_or_admin),
    db: Session = Depends(get_db),
):
    filename = file.filename.lower()
    content = await file.read()
    client_ip = request.client.host if request.client else "127.0.0.1"
    
    if filename.endswith(".json"):
        try:
            data = json.loads(content.decode("utf-8"))
            record_audit(
                db, "POLICY_IMPORTED",
                f"Imported external JSON policy file '{file.filename}'.",
                current_user.full_name, current_user.role, client_ip
            )
            return data
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid JSON file format: {str(e)}")
    
    elif filename.endswith(".csv"):
        try:
            text = content.decode("utf-8-sig")
            reader = csv.DictReader(io.StringIO(text))
            rows = list(reader)
            if not rows:
                raise HTTPException(status_code=400, detail="CSV file is empty")
            row = rows[0]
            # Map common headers to policy keys
            def get_val(keys, default):
                for k in keys:
                    for rk in row.keys():
                        if rk.strip().lower() == k.strip().lower():
                            val = row[rk].strip()
                            if isinstance(default, bool):
                                return val.lower() in ["1", "true", "yes", "y", "enable", "enabled"]
                            elif isinstance(default, int):
                                try: return int(val)
                                except: return default
                            return val
                return default

            parsed_policy = {
                "name": get_val(["name", "policy_name", "policy"], "Imported Policy"),
                "description": get_val(["description", "desc"], "Imported from CSV"),
                "min_length": get_val(["min_length", "minimum_length", "length", "minlen"], 8),
                "max_length": get_val(["max_length", "maximum_length", "maxlen"], 64),
                "require_uppercase": get_val(["require_uppercase", "uppercase", "upper"], True),
                "require_lowercase": get_val(["require_lowercase", "lowercase", "lower"], True),
                "require_digit": get_val(["require_digit", "numbers", "digit", "digits"], True),
                "require_special": get_val(["require_special", "special", "symbols", "symbol"], True),
                "min_categories": get_val(["min_categories", "categories"], 3),
                "max_failed_attempts": get_val(["max_failed_attempts", "lockout_threshold", "lockout"], 5),
                "lockout_duration_min": get_val(["lockout_duration_min", "lockout_duration", "duration"], 15),
                "lockout_reset_min": get_val(["lockout_reset_min", "reset_duration"], 15),
                "max_password_age_days": get_val(["max_password_age_days", "max_age", "expiration", "expire_days"], 90),
                "min_password_age_days": get_val(["min_password_age_days", "min_age"], 1),
                "password_history_count": get_val(["password_history_count", "history", "history_count"], 5),
                "disallow_common": get_val(["disallow_common", "dictionary_check"], True),
                "disallow_username": get_val(["disallow_username", "no_username"], True),
                "require_mfa": get_val(["require_mfa", "mfa"], False),
            }
            record_audit(
                db, "POLICY_IMPORTED",
                f"Imported external CSV policy file '{file.filename}'.",
                current_user.full_name, current_user.role, client_ip
            )
            return parsed_policy
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to parse CSV file: {str(e)}")
    elif filename.endswith(".inf"):
        try:
            text_content = content.decode("utf-8-sig", errors="ignore")
            kv = {}
            for line in text_content.splitlines():
                line = line.strip()
                if "=" in line and not line.startswith("[") and not line.startswith(";"):
                    k, v = line.split("=", 1)
                    kv[k.strip().lower()] = v.strip()
            if not kv:
                raise HTTPException(status_code=400, detail="No key=value settings found in .inf file")

            def inf_int(key, default):
                try:
                    return int(kv[key])
                except (KeyError, ValueError):
                    return default

            complexity_on = inf_int("passwordcomplexity", 1) == 1
            parsed_policy = {
                "name": file.filename.rsplit(".", 1)[0],
                "description": f"Imported from Windows GPO security template ({file.filename})",
                "min_length": max(1, inf_int("minimumpasswordlength", 8)),
                "max_length": 64,
                "require_uppercase": complexity_on,
                "require_lowercase": complexity_on,
                "require_digit": complexity_on,
                "require_special": complexity_on,
                "min_categories": 3 if complexity_on else 1,
                "max_failed_attempts": max(0, inf_int("lockoutbadcount", 5)),
                "lockout_duration_min": max(0, inf_int("lockoutduration", 15)),
                "lockout_reset_min": max(0, inf_int("resetlockoutcount", 15)),
                "max_password_age_days": max(0, inf_int("maximumpasswordage", 90)),
                "min_password_age_days": max(0, inf_int("minimumpasswordage", 1)),
                "password_history_count": max(0, inf_int("passwordhistorysize", 5)),
                "disallow_common": True,
                "disallow_username": True,
                "require_mfa": False,
            }
            record_audit(
                db, "POLICY_IMPORTED",
                f"Imported Windows GPO .inf policy file '{file.filename}'.",
                current_user.full_name, current_user.role, client_ip
            )
            return parsed_policy
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to parse .inf file: {str(e)}")
    else:
        raise HTTPException(status_code=400, detail="Only .json, .csv, and .inf files are supported")

# -------------------------------------------------------------
# EVALUATION REPORTS & EXPORT
# -------------------------------------------------------------
@app.get("/api/reports", dependencies=[Depends(get_current_user)])
def list_reports(archived: bool = Query(False), db: Session = Depends(get_db)):
    reports = (
        db.query(EvaluationReport)
        .filter(EvaluationReport.is_archived == archived)
        .order_by(EvaluationReport.evaluated_at.desc())
        .all()
    )
    results = []
    for r in reports:
        results.append({
            "id": r.id,
            "policy_name": r.policy_name,
            "standard_id": r.standard_id,
            "standard_name": r.standard_name,
            "overall_compliance_score": r.overall_compliance_score,
            "grade_letter": r.grade_letter,
            "risk_level": r.risk_level,
            "passed_count": r.passed_count,
            "warning_count": r.warning_count,
            "failed_count": r.failed_count,
            "evaluated_by_user": r.evaluated_by_user,
            "evaluated_at": r.evaluated_at,
            "review_status": r.review_status or "Pending Review",
            "parent_report_id": r.parent_report_id,
            "is_archived": bool(r.is_archived),
            "archived_at": r.archived_at,
            "archived_by": r.archived_by,
        })
    return results

@app.get("/api/reports/{report_id}", dependencies=[Depends(get_current_user)])
def get_report(report_id: int, db: Session = Depends(get_db)):
    r = db.query(EvaluationReport).filter(EvaluationReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found")
    
    return {
        "id": r.id,
        "policy_name": r.policy_name,
        "standard_id": r.standard_id,
        "standard_name": r.standard_name,
        "overall_compliance_score": r.overall_compliance_score,
        "grade_letter": r.grade_letter,
        "risk_level": r.risk_level,
        "executive_summary": r.executive_summary,
        "findings": json.loads(r.findings_json),
        "scores_breakdown": json.loads(r.scores_breakdown_json),
        "policy_snapshot": json.loads(r.policy_snapshot_json),
        "passed_count": r.passed_count,
        "warning_count": r.warning_count,
        "failed_count": r.failed_count,
        "evaluated_by_user": r.evaluated_by_user,
        "evaluated_at": r.evaluated_at,
        "review_status": r.review_status or "Pending Review",
        "parent_report_id": r.parent_report_id,
        "is_archived": bool(r.is_archived),
        "archived_at": r.archived_at,
        "archived_by": r.archived_by,
    }


@app.post("/api/reports/{report_id}/archive")
def archive_report(
    report_id: int,
    request: Request,
    current_user: User = Depends(require_analyst_or_admin),
    db: Session = Depends(get_db),
):
    r = db.query(EvaluationReport).filter(EvaluationReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found")
    r.is_archived = True
    r.archived_at = datetime.datetime.utcnow()
    r.archived_by = current_user.full_name
    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(
        db, "REPORT_ARCHIVED",
        f"Archived evaluation report #{r.id} ('{r.policy_name}').",
        current_user.full_name, current_user.role, client_ip, r.overall_compliance_score,
        commit=False,
    )
    db.commit()
    return {"ok": True, "id": r.id, "is_archived": True, "archived_at": r.archived_at, "archived_by": r.archived_by}


@app.post("/api/reports/{report_id}/restore")
def restore_report(
    report_id: int,
    request: Request,
    current_user: User = Depends(require_analyst_or_admin),
    db: Session = Depends(get_db),
):
    r = db.query(EvaluationReport).filter(EvaluationReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found")
    r.is_archived = False
    r.archived_at = None
    r.archived_by = None
    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(
        db, "REPORT_RESTORED",
        f"Restored evaluation report #{r.id} ('{r.policy_name}') from archive.",
        current_user.full_name, current_user.role, client_ip, r.overall_compliance_score,
        commit=False,
    )
    db.commit()
    return {"ok": True, "id": r.id, "is_archived": False}

@app.get("/api/reports/{report_id}/export-csv")
def export_report_csv(
    report_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    r = db.query(EvaluationReport).filter(EvaluationReport.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Report not found")
    
    findings = json.loads(r.findings_json)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["PasswordPolicy Checker Compliance Report"])
    writer.writerow(["Report ID", r.id])
    writer.writerow(["Policy Name", r.policy_name])
    writer.writerow(["Standard", r.standard_name])
    writer.writerow(["Compliance Score", f"{r.overall_compliance_score}% (Grade {r.grade_letter})"])
    writer.writerow(["Risk Level", r.risk_level])
    writer.writerow(["Evaluator", r.evaluated_by_user])
    writer.writerow(["Timestamp", r.evaluated_at.isoformat()])
    writer.writerow([])
    writer.writerow(["Category", "Finding Title", "Status", "Severity", "Current Setting", "Standard Requirement", "Risk Description", "Recommendation"])
    for f in findings:
        writer.writerow([
            f.get("rule_category", ""),
            f.get("title", ""),
            f.get("status", ""),
            f.get("severity", ""),
            f.get("current_value", ""),
            f.get("standard_requirement", ""),
            f.get("risk_description", ""),
            f.get("recommendation", "")
        ])
    
    content = output.getvalue()
    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(
        db, "REPORT_EXPORTED",
        f"Exported CSV report #{r.id} ('{r.policy_name}', Score: {r.overall_compliance_score}%).",
        current_user.full_name, current_user.role, client_ip, r.overall_compliance_score
    )
    return Response(
        content=content,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=compliance_report_{r.id}.csv"}
    )

# -------------------------------------------------------------
# DASHBOARD STATS & AUDIT LOGS
# -------------------------------------------------------------
@app.get("/api/dashboard/stats", dependencies=[Depends(get_current_user)])
def get_dashboard_stats(db: Session = Depends(get_db)):
    reports = db.query(EvaluationReport).filter(EvaluationReport.is_archived == False).all()
    total_evals = len(reports)
    avg_score = round(sum(r.overall_compliance_score for r in reports) / total_evals, 1) if total_evals > 0 else 0.0
    
    risk_counts = {"Low": 0, "Moderate": 0, "High": 0, "Critical": 0}
    grade_counts = {"A+": 0, "A": 0, "B": 0, "C": 0, "D": 0, "F": 0}
    for r in reports:
        if r.risk_level in risk_counts:
            risk_counts[r.risk_level] += 1
        if r.grade_letter in grade_counts:
            grade_counts[r.grade_letter] += 1

    standards_count = db.query(StandardDefinition).count()
    recent_reports = (
        db.query(EvaluationReport)
        .filter(EvaluationReport.is_archived == False)
        .order_by(EvaluationReport.evaluated_at.desc())
        .limit(5)
        .all()
    )

    return {
        "total_evaluations": total_evals,
        "average_compliance_score": avg_score,
        "risk_breakdown": risk_counts,
        "grade_breakdown": grade_counts,
        "standards_count": standards_count,
        "recent_evaluations": [
            {
                "id": r.id,
                "policy_name": r.policy_name,
                "standard_name": r.standard_name,
                "overall_compliance_score": r.overall_compliance_score,
                "grade_letter": r.grade_letter,
                "risk_level": r.risk_level,
                "review_status": r.review_status or "Pending Review",
                "evaluated_at": r.evaluated_at
            }
            for r in recent_reports
        ]
    }

@app.get("/api/audit", dependencies=[Depends(require_auditor_or_admin)])
def get_audit_logs(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=5, le=100),
    search: str = Query("", max_length=100),
    action: str = Query("", max_length=100),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLog)
    if search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(or_(
            AuditLog.action.ilike(term), AuditLog.details.ilike(term),
            AuditLog.user_name.ilike(term), AuditLog.user_role.ilike(term),
            AuditLog.ip_address.ilike(term),
        ))
    if action:
        query = query.filter(AuditLog.action == action)
    total = query.count()
    items = query.order_by(AuditLog.timestamp.desc(), AuditLog.id.desc()).offset((page - 1) * page_size).limit(page_size).all()
    actions = [row[0] for row in db.query(AuditLog.action).distinct().order_by(AuditLog.action).all()]
    return {"items": items, "total": total, "page": page, "page_size": page_size, "actions": actions}

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "app": "PasswordPolicy Checker",
        "project": "#23 IT23/L",
        "author": "Kristine Paula S. Coretico",
        "engine": "FastAPI + SQLAlchemy + React"
    }

@app.get("/api/reports/{report_id}/feedback", response_model=List[FeedbackResponse])
def get_report_feedback(report_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    report = db.query(EvaluationReport).filter(EvaluationReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    return (
        db.query(ReportFeedback)
        .filter(ReportFeedback.report_id == report_id)
        .order_by(ReportFeedback.created_at.desc())
        .all()
    )


@app.post("/api/reports/{report_id}/feedback", response_model=FeedbackResponse)
def add_report_feedback(
    report_id: int,
    payload: FeedbackCreate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = db.query(EvaluationReport).filter(EvaluationReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    if current_user.role == "Administrator":
        raise HTTPException(status_code=403, detail="Administrators view feedback read-only")

    if current_user.role == "Security Analyst":
        has_auditor_feedback = (
            db.query(ReportFeedback)
            .filter(ReportFeedback.report_id == report_id, ReportFeedback.author_role == "Auditor")
            .first()
        )
        if not has_auditor_feedback:
            raise HTTPException(
                status_code=400,
                detail="Security Analysts can only reply after an Auditor has left feedback on this report",
            )
        allowed_statuses = {"Addressed", "Comment"}
    else:
        allowed_statuses = {"Approved", "Needs Revision", "Flagged", "Comment"}

    status_val = payload.status if payload.status in allowed_statuses else ("Addressed" if current_user.role == "Security Analyst" else "Comment")
    comment_text = payload.comment.strip()
    if not comment_text:
        raise HTTPException(status_code=400, detail="Feedback comment cannot be empty")

    feedback = ReportFeedback(
        report_id=report_id,
        author_id=current_user.id,
        author_name=current_user.full_name,
        author_role=current_user.role,
        status=status_val,
        comment=comment_text,
    )
    db.add(feedback)

    # Update the report's overall review_status based on the action
    if current_user.role == "Auditor" and status_val in ("Approved", "Needs Revision", "Flagged"):
        report.review_status = status_val
    elif current_user.role == "Security Analyst" and status_val == "Addressed":
        report.review_status = "Addressed"

    # Notify relevant users based on who left feedback
    if current_user.role == "Auditor":
        recipients = db.query(User).filter(
            User.is_active == True,
            User.role.in_(["Security Analyst", "Administrator"]),
            User.id != current_user.id,
        ).all()
        notif_title = f"Auditor Feedback ({status_val}): {report.policy_name}"
        notif_msg = f"{current_user.full_name} commented on '{report.policy_name}': \"{comment_text[:120]}\""
    else:
        recipients = db.query(User).filter(
            User.is_active == True,
            User.role == "Auditor",
            User.id != current_user.id,
        ).all()
        notif_title = f"Analyst Update ({status_val}): {report.policy_name}"
        notif_msg = f"{current_user.full_name} responded on '{report.policy_name}': \"{comment_text[:120]}\""

    for recipient in recipients:
        db.add(Notification(
            recipient_user_id=recipient.id,
            sender_name=current_user.full_name,
            sender_role=current_user.role,
            title=notif_title,
            message=notif_msg,
            category="feedback",
            report_id=report_id,
        ))

    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(
        db,
        "REPORT_FEEDBACK",
        f"{current_user.role} posted '{status_val}' feedback on report #{report_id} ({report.policy_name}).",
        current_user.full_name,
        current_user.role,
        client_ip,
        commit=False,
    )
    db.commit()
    db.refresh(feedback)
    return feedback


@app.get("/api/notifications")
def list_notifications(
    archived: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    items = (
        db.query(Notification)
        .filter(
            Notification.recipient_user_id == current_user.id,
            Notification.is_archived == archived,
        )
        .order_by(Notification.created_at.desc())
        .limit(40)
        .all()
    )
    unread_count = (
        db.query(Notification)
        .filter(
            Notification.recipient_user_id == current_user.id,
            Notification.is_read == False,
            Notification.is_archived == False,
        )
        .count()
    )
    archived_count = (
        db.query(Notification)
        .filter(
            Notification.recipient_user_id == current_user.id,
            Notification.is_archived == True,
        )
        .count()
    )
    return {"items": items, "unread_count": unread_count, "archived_count": archived_count}


@app.post("/api/notifications/notify-admin")
def notify_admin_for_policy(
    payload: NotifyAdminRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_analyst_or_admin),
):
    admins = db.query(User).filter(User.is_active == True, User.role == "Administrator").all()
    if not admins:
        raise HTTPException(status_code=404, detail="No active administrators found to notify")

    if payload.report_id:
        rep = db.query(EvaluationReport).filter(EvaluationReport.id == payload.report_id).first()
        if rep and rep.review_status in ("Needs Revision", "Flagged"):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot request activation: Report #{rep.id} is marked '{rep.review_status}' by an Auditor. Revise the policy and re-evaluate or address the auditor's findings first.",
            )

    score_txt = f" ({payload.compliance_score}%)" if payload.compliance_score is not None else ""
    custom_note = payload.message.strip() if payload.message else "Ready for administrator review and activation."
    notified_count = 0
    for admin in admins:
        if admin.id == current_user.id:
            continue
        db.add(Notification(
            recipient_user_id=admin.id,
            sender_name=current_user.full_name,
            sender_role=current_user.role,
            title=f"Activation Request: {payload.policy_name}{score_txt}",
            message=f"{current_user.full_name} ({current_user.role}) submitted '{payload.policy_name}' for review. {custom_note}",
            category="activation_request",
            report_id=payload.report_id,
        ))
        notified_count += 1

    # Also notify Auditors if a report is attached so they can review it
    if payload.report_id:
        auditors = db.query(User).filter(User.is_active == True, User.role == "Auditor").all()
        for auditor in auditors:
            db.add(Notification(
                recipient_user_id=auditor.id,
                sender_name=current_user.full_name,
                sender_role=current_user.role,
                title=f"Policy Submitted for Review: {payload.policy_name}{score_txt}",
                message=f"{current_user.full_name} submitted '{payload.policy_name}' to Administration. Ready for audit review.",
                category="info",
                report_id=payload.report_id,
            ))

    client_ip = request.client.host if request.client else "127.0.0.1"
    record_audit(
        db,
        "NOTIFY_ADMIN",
        f"{current_user.full_name} notified Administrator(s) to review '{payload.policy_name}'.",
        current_user.full_name,
        current_user.role,
        client_ip,
        score=payload.compliance_score,
        commit=False,
    )
    db.commit()
    return {"message": f"Notified {notified_count or len(admins)} administrator(s).", "notified_count": notified_count}


@app.post("/api/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notif = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.recipient_user_id == current_user.id,
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_read = True
    db.commit()
    return {"ok": True}


@app.post("/api/notifications/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db.query(Notification).filter(
        Notification.recipient_user_id == current_user.id,
        Notification.is_read == False,
        Notification.is_archived == False,
    ).update({"is_read": True})
    db.commit()
    return {"ok": True}


@app.post("/api/notifications/{notification_id}/archive")
def archive_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notif = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.recipient_user_id == current_user.id,
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_archived = True
    notif.is_read = True
    db.commit()
    return {"ok": True}


@app.post("/api/notifications/{notification_id}/restore")
def restore_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notif = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.recipient_user_id == current_user.id,
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_archived = False
    db.commit()
    return {"ok": True}


@app.get("/api/integrations/status", dependencies=[Depends(get_current_user)])
def get_integrations_status(db: Session = Depends(get_db)):
    dialect = db.get_bind().dialect.name
    db_start = time.perf_counter()
    db_connected = False
    try:
        db.execute(text("SELECT 1"))
        db_connected = True
    except Exception:
        db_connected = False
    db_latency_ms = round((time.perf_counter() - db_start) * 1000, 1)

    standards = db.query(StandardDefinition).all()
    keepalive_enabled = bool(os.getenv("KEEPALIVE_TOKEN"))

    # Live HIBP API reachability probe (k-anonymity 5-char prefix range)
    hibp_start = time.perf_counter()
    hibp_online = False
    hibp_error = None
    try:
        req = urllib.request.Request(
            "https://api.pwnedpasswords.com/range/00000",
            headers={"User-Agent": "PasswordPolicyChecker/2.0", "Add-Padding": "true"},
        )
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            hibp_online = resp.status == 200
    except Exception as exc:
        hibp_online = False
        hibp_error = str(exc)
    hibp_latency_ms = round((time.perf_counter() - hibp_start) * 1000, 1)

    return {
        "database": {
            "provider": "Supabase PostgreSQL (Third-Party Cloud SSL)" if dialect == "postgresql" else "Local SQLite (Embedded)",
            "dialect": dialect,
            "connected": db_connected,
            "latency_ms": db_latency_ms,
        },
        "benchmarks": {
            "provider": ", ".join(s.name for s in standards) if standards else "None",
            "count": len(standards),
            "status": "Active" if standards else "Empty",
        },
        "policy_import": {
            "endpoint": "/api/policies/import",
            "formats": ["JSON", "CSV", "INF"],
            "sources": ["Active Directory GPO (.inf)", "CSV Policy Matrix", "JSON Schema"],
            "status": "Ready",
        },
        "openapi": {
            "docs_url": "/api/docs",
            "protocol": "REST / HTTPS JSON",
            "status": "Available",
        },
        "hibp": {
            "provider": "Have I Been Pwned (HIBP) Pwned Passwords API",
            "method": "SHA-1 k-anonymity (5-char prefix)",
            "online": hibp_online,
            "latency_ms": hibp_latency_ms,
            "status": "Online" if hibp_online else "Offline",
            "error": hibp_error,
        },
        "keepalive": {
            "provider": "GitHub Actions Scheduler",
            "configured": keepalive_enabled,
            "status": "Configured" if keepalive_enabled else "Local Mode",
        },
    }


@app.post("/api/integrations/hibp-test")
def test_hibp_live(payload: HibpTestRequest, current_user: User = Depends(get_current_user)):
    start = time.perf_counter()
    sha1_hex = hashlib.sha1(payload.password.encode("utf-8")).hexdigest().upper()
    prefix = sha1_hex[:5]
    count = check_pwned_password(payload.password, timeout=3.5)
    latency_ms = round((time.perf_counter() - start) * 1000, 1)
    return {
        "reachable": count is not None,
        "breached": bool(count and count > 0),
        "breach_count": count or 0,
        "prefix_sent": prefix,
        "latency_ms": latency_ms,
    }

@app.get("/api/keepalive", include_in_schema=False)
def keepalive(
    db: Session = Depends(get_db),
    keepalive_token: Optional[str] = Header(default=None, alias="X-Keepalive-Token"),
):
    configured_token = os.getenv("KEEPALIVE_TOKEN")
    if not configured_token:
        raise HTTPException(status_code=503, detail="Keepalive is not configured")
    if not keepalive_token or not secrets.compare_digest(keepalive_token, configured_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if db.get_bind().dialect.name != "postgresql":
        raise HTTPException(status_code=503, detail="PostgreSQL is not connected")

    # Read an application table so this checks real database activity.
    db.query(StandardDefinition.id).limit(1).first()
    return {"status": "ok"}

# Mount React static build if present (for single-service deployment on Render)
frontend_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "dist"))
if os.path.exists(frontend_dist):
    assets_dir = os.path.join(frontend_dist, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")
    images_dir = os.path.join(frontend_dist, "images")
    if os.path.exists(images_dir):
        app.mount("/images", StaticFiles(directory=images_dir), name="images")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        # Do not intercept api routes or docs
        if full_path.startswith("api") or full_path.startswith("docs") or full_path.startswith("openapi.json"):
            raise HTTPException(status_code=404, detail="Not Found")
        file_path = os.path.join(frontend_dist, full_path)
        if os.path.exists(file_path) and os.path.isfile(file_path):
            return FileResponse(file_path)
        return FileResponse(os.path.join(frontend_dist, "index.html"))

