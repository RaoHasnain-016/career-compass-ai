import { Link } from "react-router-dom";
import { FaArrowRight, FaCompass } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";

export default function WelcomeOnboarding() {
  return (
    <StudentLayout>
      <header className="cc-page-header">
        <div><h1>Start your career journey</h1><p>Add your education, interests and skills to find options you can act on.</p></div>
      </header>
      <section className="cc-card">
        <h2>Get personalized guidance</h2>
        <p>Use your profile to compare career matches, plan your studies and find the skills to build next.</p>
        <div className="cc-actions">
          <Link className="cc-btn" to="/profile-setup"><FaCompass aria-hidden="true" /> Set up your profile</Link>
          <Link className="cc-btn secondary" to="/dashboard">Go to dashboard <FaArrowRight aria-hidden="true" /></Link>
        </div>
      </section>
    </StudentLayout>
  );
}
