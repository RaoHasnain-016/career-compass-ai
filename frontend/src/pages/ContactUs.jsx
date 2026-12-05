import { Link } from "react-router-dom";
import { FaEnvelope } from "react-icons/fa";
import Navbar from "../components/Navbar";
import "../styles/static-page.css";

export default function ContactUs() {
  const configuredEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim() || "";
  const supportEmail = /^[A-Z0-9._+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(configuredEmail) ? configuredEmail : "";

  function compose(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const subject = encodeURIComponent(values.get("subject").trim());
    const body = encodeURIComponent(values.get("message").trim());
    window.location.href = `mailto:${supportEmail}?subject=${subject}&body=${body}`;
  }

  return (
    <>
      <Navbar />
      <main className="public-static-page">
        <section className="public-static-hero">
          <h1>Contact support</h1>
          <p>Get help with your account or the student workspace.</p>
        </section>

        <section className="public-static-grid">
          {supportEmail && <form className="static-form-card" onSubmit={compose}>
            <label>Subject<input className="cc-input" name="subject" required maxLength={160} /></label>
            <label>Message<textarea className="cc-textarea" name="message" required maxLength={2000} rows={5} /></label>
            <button className="cc-btn" type="submit"><FaEnvelope aria-hidden="true" /> Open email app</button>
          </form>}
          <aside className="static-info-card">
            <h2>Help and FAQ</h2>
            <p>{supportEmail ? "You can also find answers in the student help centre." : "Email support is unavailable. Sign in to find answers in the student help centre."}</p>
            <Link className="cc-btn secondary" to="/help">Open help centre</Link>
          </aside>
        </section>
      </main>
    </>
  );
}
