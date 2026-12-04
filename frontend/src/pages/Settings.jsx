import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { FaArrowRight, FaBell, FaShieldAlt, FaSignOutAlt, FaUser } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { auth } from "../firebase/firebase";
import "../styles/workspace-account.css";

export default function Settings() {
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const account = auth.currentUser;
  const name = account?.displayName?.trim() || "Student account";
  const passwordSignIn = account?.providerData?.some(({ providerId }) => providerId === "password");

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      await signOut(auth);
      navigate("/login", { replace: true });
    } catch {
      setSignOutError(true);
      setSigningOut(false);
    }
  }

  return (
    <StudentLayout className="workspace-account">
      <header className="cc-page-header"><div><h1>Settings</h1><p>Manage your account and student workspace.</p></div></header>
      <div className="cc-grid two">
        <section className="cc-card account-section">
          <h2><FaUser aria-hidden="true" /> Account</h2>
          <div className="account-identity">
            <span className="account-initial" aria-hidden="true">{name[0].toUpperCase()}</span>
            <div><strong>{name}</strong>{account?.email && <p>{account.email}</p>}</div>
          </div>
          {account && <p className={`account-verification${account.emailVerified ? " verified" : ""}`}>{account.emailVerified ? "Email verified" : "Email verification pending"}</p>}
          <div className="cc-actions">
            <Link to="/profile-setup" className="cc-btn secondary">Edit student profile</Link>
            {!account?.emailVerified && passwordSignIn && <Link to="/verify-email" className="cc-btn secondary">Verify email</Link>}
            {passwordSignIn && <Link to="/forgot-password" className="cc-btn secondary">Reset password</Link>}
          </div>
        </section>
        <section className="cc-card account-section">
          <h2><FaShieldAlt aria-hidden="true" /> Privacy and session</h2>
          <p>Your session signs out automatically after 20 minutes of inactivity.</p>
          <div className="account-links">
            <Link to="/notifications"><FaBell aria-hidden="true" /> Open notifications <FaArrowRight aria-hidden="true" /></Link>
            <Link to="/terms"><FaShieldAlt aria-hidden="true" /> Terms and privacy <FaArrowRight aria-hidden="true" /></Link>
          </div>
          {signOutError && <p className="cc-status" role="alert">Sign-out could not finish. Try again.</p>}
          <div className="cc-actions">
            <button type="button" className="cc-btn danger" disabled={signingOut} onClick={handleSignOut}>
              <FaSignOutAlt aria-hidden="true" /> {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </section>
      </div>
    </StudentLayout>
  );
}
