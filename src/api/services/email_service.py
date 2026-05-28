"""
Email verification service — sends 6-digit codes via SMTP.
Uses Gmail SMTP by default. Configure via environment variables:
  SMTP_EMAIL    — sender email (e.g. your-app@gmail.com)
  SMTP_PASSWORD — app password (NOT your regular password)
  SMTP_HOST     — SMTP server (default: smtp.gmail.com)
  SMTP_PORT     — SMTP port (default: 587)
"""

import os
import random
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

SMTP_EMAIL = os.getenv("SMTP_EMAIL", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))


def generate_code() -> str:
    """Generate a random 6-digit verification code."""
    return f"{random.randint(100000, 999999)}"


def send_verification_email(to_email: str, code: str, username: str = "User") -> bool:
    """
    Send a beautiful HTML verification email with the 6-digit code.
    Returns True on success, False on failure.
    """
    if not SMTP_EMAIL or not SMTP_PASSWORD:
        print(f"[EMAIL] SMTP not configured. Code for {to_email}: {code}")
        return True  # In dev mode, just print the code

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"🔐 Ammy AI — Your verification code: {code}"
    msg["From"] = f"Ammy AI Music <{SMTP_EMAIL}>"
    msg["To"] = to_email

    html = f"""
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body {{ margin: 0; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; background: #0c0c0c; }}
        .container {{ max-width: 480px; margin: 40px auto; background: #161616; border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,0.1); }}
        .header {{ background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%); padding: 40px 32px; text-align: center; }}
        .logo {{ font-size: 28px; font-weight: 800; color: #ffffff; letter-spacing: 2px; text-transform: uppercase; }}
        .body {{ padding: 32px; }}
        .greeting {{ font-size: 18px; color: #ffffff; margin-bottom: 16px; font-weight: 600; }}
        .text {{ font-size: 14px; color: #a0a0a0; line-height: 1.6; margin-bottom: 24px; }}
        .code-box {{ text-align: center; margin: 24px 0; }}
        .code {{ display: inline-block; font-size: 36px; font-weight: 800; letter-spacing: 12px; color: #ffffff; background: #0c0c0c; border: 2px solid rgba(255,255,255,0.15); border-radius: 12px; padding: 16px 32px; font-family: 'Courier New', monospace; }}
        .warning {{ font-size: 12px; color: #666; text-align: center; margin-top: 24px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,0.08); }}
        .footer {{ text-align: center; padding: 20px 32px; font-size: 11px; color: #444; }}
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div class="logo">◼ Ammy AI</div>
        </div>
        <div class="body">
          <div class="greeting">Hi, {username}!</div>
          <div class="text">
            You're almost there! Enter the verification code below to complete your registration on Ammy AI Music.
          </div>
          <div class="code-box">
            <div class="code">{code}</div>
          </div>
          <div class="text" style="text-align: center; font-size: 13px;">
            This code expires in <strong style="color: #fff;">10 minutes</strong>.
          </div>
          <div class="warning">
            If you didn't request this code, you can safely ignore this email.
          </div>
        </div>
        <div class="footer">
          © 2024 Ammy AI Music. All rights reserved.
        </div>
      </div>
    </body>
    </html>
    """

    msg.attach(MIMEText(html, "html"))

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT) as server:
            server.starttls()
            server.login(SMTP_EMAIL, SMTP_PASSWORD)
            server.sendmail(SMTP_EMAIL, to_email, msg.as_string())
        print(f"[EMAIL] Verification code sent to {to_email}")
        return True
    except Exception as e:
        print(f"[EMAIL] Failed to send email to {to_email}: {e}")
        return False
