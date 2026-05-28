"""
Authentication endpoints — register, login, verify email, resend code.
"""

import re
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import User, VerificationCode
from ..services.email_service import generate_code, send_verification_email

router = APIRouter(prefix="/auth", tags=["auth"])


# ── Pydantic Schemas ─────────────────────────────────────────────────────────

class RegisterRequest(BaseModel):
    name: str
    email: str
    password: str

class LoginRequest(BaseModel):
    email: str
    password: str

class VerifyRequest(BaseModel):
    email: str
    code: str

class ResendRequest(BaseModel):
    email: str


# ── Helpers ──────────────────────────────────────────────────────────────────

EMAIL_REGEX = re.compile(
    r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"
)

def validate_email_format(email: str) -> bool:
    """Check email format with regex."""
    return bool(EMAIL_REGEX.match(email))


def validate_email_domain(email: str) -> bool:
    """Check that the email domain has valid MX records (real domain)."""
    try:
        import dns.resolver
        domain = email.split("@")[1]
        # Try MX records first
        try:
            records = dns.resolver.resolve(domain, "MX")
            return len(records) > 0
        except dns.resolver.NoAnswer:
            # Fallback: check if domain has A record
            try:
                dns.resolver.resolve(domain, "A")
                return True
            except Exception:
                return False
    except ImportError:
        # dnspython not installed — skip domain check
        print("[AUTH] dnspython not installed, skipping MX check")
        return True
    except Exception:
        return False


def hash_password(password: str) -> str:
    """Hash a password with bcrypt."""
    try:
        from passlib.context import CryptContext
        ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")
        return ctx.hash(password)
    except ImportError:
        # Fallback: use hashlib if passlib not installed
        import hashlib
        return hashlib.sha256(password.encode()).hexdigest()


def verify_password(plain: str, hashed: str) -> bool:
    """Verify a password against its hash."""
    try:
        from passlib.context import CryptContext
        ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")
        return ctx.verify(plain, hashed)
    except ImportError:
        import hashlib
        return hashlib.sha256(plain.encode()).hexdigest() == hashed


# ── Routes ───────────────────────────────────────────────────────────────────

@router.post("/register")
async def register(req: RegisterRequest, db: Session = Depends(get_db)):
    """Register a new user with email/password. Sends verification code."""
    email = req.email.strip().lower()
    name = req.name.strip()
    password = req.password

    # Validate inputs
    if not name or len(name) < 2:
        raise HTTPException(400, "Name must be at least 2 characters")
    if not validate_email_format(email):
        raise HTTPException(400, "Invalid email format")
    if len(password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")

    # Check domain MX records (real email check)
    if not validate_email_domain(email):
        raise HTTPException(400, "Email domain does not exist. Please use a real email address")

    # Check if email is already taken
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        if existing.auth_provider == "google":
            raise HTTPException(400, "This email is registered via Google. Please use Google Sign-In")
        if existing.is_verified:
            raise HTTPException(400, "This email is already registered. Please log in")
        # User exists but not verified — update password and resend code
        existing.password_hash = hash_password(password)
        existing.name = name
        db.commit()
    else:
        # Create new user
        user = User(
            email=email,
            name=name,
            password_hash=hash_password(password),
            is_verified=False,
            auth_provider="local",
            picture="",
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    # Get user for code generation
    user = db.query(User).filter(User.email == email).first()

    # Invalidate old codes
    db.query(VerificationCode).filter(
        VerificationCode.user_id == user.id,
        VerificationCode.used == False,
    ).update({"used": True})
    db.commit()

    # Generate and save new code
    code = generate_code()
    vc = VerificationCode(
        user_id=user.id,
        code=code,
        expires_at=datetime.utcnow() + timedelta(minutes=10),
        used=False,
    )
    db.add(vc)
    db.commit()

    # Send email
    sent = send_verification_email(email, code, name)
    if not sent:
        raise HTTPException(500, "Failed to send verification email. Please try again")

    return {"status": "verification_sent", "email": email}


@router.post("/verify")
async def verify_email(req: VerifyRequest, db: Session = Depends(get_db)):
    """Verify email with 6-digit code."""
    email = req.email.strip().lower()
    code = req.code.strip()

    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(404, "User not found")

    # Find valid code
    vc = (
        db.query(VerificationCode)
        .filter(
            VerificationCode.user_id == user.id,
            VerificationCode.code == code,
            VerificationCode.used == False,
            VerificationCode.expires_at > datetime.utcnow(),
        )
        .first()
    )

    if not vc:
        raise HTTPException(400, "Invalid or expired code")

    # Mark code as used
    vc.used = True
    user.is_verified = True
    db.commit()

    return {
        "status": "verified",
        "user": {
            "name": user.name,
            "email": user.email,
            "picture": user.picture or "",
        },
    }


@router.post("/login")
async def login(req: LoginRequest, db: Session = Depends(get_db)):
    """Login with email/password."""
    email = req.email.strip().lower()
    password = req.password

    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(401, "Invalid email or password")

    if user.auth_provider == "google":
        raise HTTPException(400, "This account uses Google Sign-In. Please log in with Google")

    if not user.password_hash:
        raise HTTPException(401, "Invalid email or password")

    if not verify_password(password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")

    if not user.is_verified:
        # Resend verification code
        code = generate_code()
        db.query(VerificationCode).filter(
            VerificationCode.user_id == user.id,
            VerificationCode.used == False,
        ).update({"used": True})
        vc = VerificationCode(
            user_id=user.id,
            code=code,
            expires_at=datetime.utcnow() + timedelta(minutes=10),
        )
        db.add(vc)
        db.commit()
        send_verification_email(email, code, user.name)
        raise HTTPException(403, "Email not verified. A new verification code has been sent")

    return {
        "status": "ok",
        "user": {
            "name": user.name,
            "email": user.email,
            "picture": user.picture or "",
        },
    }


@router.post("/resend-code")
async def resend_code(req: ResendRequest, db: Session = Depends(get_db)):
    """Resend verification code to email."""
    email = req.email.strip().lower()

    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(404, "User not found")

    if user.is_verified:
        return {"status": "already_verified"}

    # Invalidate old codes
    db.query(VerificationCode).filter(
        VerificationCode.user_id == user.id,
        VerificationCode.used == False,
    ).update({"used": True})
    db.commit()

    # Generate new code
    code = generate_code()
    vc = VerificationCode(
        user_id=user.id,
        code=code,
        expires_at=datetime.utcnow() + timedelta(minutes=10),
    )
    db.add(vc)
    db.commit()

    sent = send_verification_email(email, code, user.name)
    if not sent:
        raise HTTPException(500, "Failed to send email")

    return {"status": "code_sent"}
