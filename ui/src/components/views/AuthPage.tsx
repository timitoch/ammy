/**
 * AuthPage — full authentication page with Login, Register, and Verify states.
 * Supports both email/password and Google OAuth.
 */

import { useState, useRef, useEffect } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { authRegister, authLogin, authVerify, authResendCode } from "../../api";
import type { UserInfo } from "../../types";
import "./AuthPage.css";

type AuthMode = "login" | "register" | "verify";

interface Props {
  onLoginSuccess: (credentialResponse: any) => void; // Google OAuth
  onEmailAuth: (user: UserInfo) => void;             // Email auth
  initialMode?: AuthMode;
  onClose?: () => void;
}

export default function AuthPage({ onLoginSuccess, onEmailAuth, initialMode, onClose }: Props) {
  const [mode, setMode] = useState<AuthMode>(initialMode || "login");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");

  // Form fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Verification
  const [verifyEmail, setVerifyEmail] = useState("");
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const clearForm = () => {
    setError("");
    setSuccessMsg("");
    setName("");
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
  };

  const switchMode = (m: AuthMode) => {
    clearForm();
    setMode(m);
  };

  // ── Register ────────────────────────────────────────────────
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (name.trim().length < 2) { setError("Name must be at least 2 characters"); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError("Please enter a valid email"); return; }
    if (password.length < 6) { setError("Password must be at least 6 characters"); return; }
    if (password !== confirmPassword) { setError("Passwords do not match"); return; }

    setLoading(true);
    try {
      const res = await authRegister(name.trim(), email.trim().toLowerCase(), password);
      setVerifyEmail(res.email);
      setCode(["", "", "", "", "", ""]);
      setMode("verify");
      setResendCooldown(60);
      setSuccessMsg("Verification code sent to your email!");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Login ───────────────────────────────────────────────────
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email.trim()) { setError("Please enter your email"); return; }
    if (!password) { setError("Please enter your password"); return; }

    setLoading(true);
    try {
      const res = await authLogin(email.trim().toLowerCase(), password);
      onEmailAuth(res.user);
    } catch (err: any) {
      // If email not verified, switch to verify mode
      if (err.message.includes("not verified")) {
        setVerifyEmail(email.trim().toLowerCase());
        setCode(["", "", "", "", "", ""]);
        setMode("verify");
        setResendCooldown(60);
        setSuccessMsg("A verification code has been sent to your email");
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  // ── Verify ──────────────────────────────────────────────────
  const handleCodeChange = (index: number, value: string) => {
    if (value && !/^\d$/.test(value)) return; // only digits
    const newCode = [...code];
    newCode[index] = value;
    setCode(newCode);

    // Auto-focus next
    if (value && index < 5) {
      codeRefs.current[index + 1]?.focus();
    }

    // Auto-submit when all filled
    if (newCode.every(c => c !== "")) {
      submitCode(newCode.join(""));
    }
  };

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !code[index] && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
  };

  const handleCodePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasted.length === 6) {
      const newCode = pasted.split("");
      setCode(newCode);
      submitCode(pasted);
    }
  };

  const submitCode = async (codeStr: string) => {
    setError("");
    setLoading(true);
    try {
      const res = await authVerify(verifyEmail, codeStr);
      onEmailAuth(res.user);
    } catch (err: any) {
      setError(err.message);
      setCode(["", "", "", "", "", ""]);
      codeRefs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0) return;
    setError("");
    try {
      await authResendCode(verifyEmail);
      setResendCooldown(60);
      setSuccessMsg("New code sent!");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      setError(err.message);
    }
  };

  // ── Render ──────────────────────────────────────────────────
  return (
    <div className="auth-page">
      <div className="auth-bg-pattern" />
      <div className="auth-container" style={{ position: 'relative' }}>
        {onClose && (
          <button 
            onClick={onClose}
            className="auth-close-btn" 
            style={{ position: 'absolute', top: '16px', right: '16px', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '24px' }}
          >
            ×
          </button>
        )}

        {/* Logo */}
        <div className="auth-logo">
          <div className="auth-logo-box">A</div>
          <span>Ammy AI</span>
        </div>

        {/* ── VERIFY MODE ── */}
        {mode === "verify" && (
          <div className="auth-card auth-card--verify fade-in">
            <div className="auth-card-header">
              <h2>Verify Your Email</h2>
              <p>We sent a 6-digit code to <strong>{verifyEmail}</strong></p>
            </div>

            {successMsg && <div className="auth-success">{successMsg}</div>}
            {error && <div className="auth-error">{error}</div>}

            <div className="auth-code-inputs" onPaste={handleCodePaste}>
              {code.map((digit, i) => (
                <input
                  key={i}
                  ref={el => { codeRefs.current[i] = el; }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={e => handleCodeChange(i, e.target.value)}
                  onKeyDown={e => handleCodeKeyDown(i, e)}
                  className="auth-code-digit"
                  autoFocus={i === 0}
                  disabled={loading}
                />
              ))}
            </div>

            {loading && (
              <div className="auth-loading">
                <div className="auth-spinner" />
                <span>Verifying...</span>
              </div>
            )}

            <div className="auth-resend">
              <span>Didn't receive the code?</span>
              <button
                onClick={handleResend}
                disabled={resendCooldown > 0}
                className="auth-link-btn"
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend Code"}
              </button>
            </div>

            <button className="auth-back-btn" onClick={() => switchMode("login")}>
              ← Back to Login
            </button>
          </div>
        )}

        {/* ── LOGIN MODE ── */}
        {mode === "login" && (
          <div className="auth-card fade-in">
            <div className="auth-card-header">
              <h2>Welcome Back</h2>
              <p>Sign in to your Ammy AI account</p>
            </div>

            {error && <div className="auth-error">{error}</div>}

            <form onSubmit={handleLogin} className="auth-form">
              <div className="auth-field">
                <label>Email</label>
                <div className="auth-input-wrap">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
                  <input
                    type="email"
                    placeholder="your@email.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    disabled={loading}
                    autoComplete="email"
                  />
                </div>
              </div>

              <div className="auth-field">
                <label>Password</label>
                <div className="auth-input-wrap">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    disabled={loading}
                    autoComplete="current-password"
                  />
                  <button type="button" className="auth-eye-btn" onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                    )}
                  </button>
                </div>
              </div>

              <button type="submit" className="auth-submit-btn" disabled={loading}>
                {loading ? <div className="auth-spinner-sm" /> : "Sign In"}
              </button>
            </form>

            <div className="auth-divider">
              <span>or</span>
            </div>

            <div className="auth-google-wrap">
              <GoogleLogin
                onSuccess={onLoginSuccess}
                onError={() => setError("Google login failed")}
                theme="outline"
                shape="rectangular"
                size="large"
                width="320"
              />
            </div>

            <div className="auth-switch">
              Don't have an account?{" "}
              <button className="auth-link-btn" onClick={() => switchMode("register")}>
                Create one
              </button>
            </div>
          </div>
        )}

        {/* ── REGISTER MODE ── */}
        {mode === "register" && (
          <div className="auth-card fade-in">
            <div className="auth-card-header">
              <h2>Create Account</h2>
              <p>Join Ammy AI Music</p>
            </div>

            {error && <div className="auth-error">{error}</div>}

            <form onSubmit={handleRegister} className="auth-form">
              <div className="auth-field">
                <label>Name</label>
                <div className="auth-input-wrap">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                  <input
                    type="text"
                    placeholder="Your name"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    disabled={loading}
                    autoComplete="name"
                  />
                </div>
              </div>

              <div className="auth-field">
                <label>Email</label>
                <div className="auth-input-wrap">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
                  <input
                    type="email"
                    placeholder="your@email.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    disabled={loading}
                    autoComplete="email"
                  />
                </div>
              </div>

              <div className="auth-field">
                <label>Password</label>
                <div className="auth-input-wrap">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Min. 6 characters"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    disabled={loading}
                    autoComplete="new-password"
                  />
                  <button type="button" className="auth-eye-btn" onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                    )}
                  </button>
                </div>
              </div>

              <div className="auth-field">
                <label>Confirm Password</label>
                <div className="auth-input-wrap">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Repeat password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    disabled={loading}
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <button type="submit" className="auth-submit-btn" disabled={loading}>
                {loading ? <div className="auth-spinner-sm" /> : "Create Account"}
              </button>
            </form>

            <div className="auth-divider">
              <span>or</span>
            </div>

            <div className="auth-google-wrap">
              <GoogleLogin
                onSuccess={onLoginSuccess}
                onError={() => setError("Google login failed")}
                theme="outline"
                shape="rectangular"
                size="large"
                width="320"
              />
            </div>

            <div className="auth-switch">
              Already have an account?{" "}
              <button className="auth-link-btn" onClick={() => switchMode("login")}>
                Sign in
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
