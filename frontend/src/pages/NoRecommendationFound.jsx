import { Link } from "react-router-dom";
import { FaCompass } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";

export default function NoRecommendationFound() {
  return (
    <StudentLayout>
      <header className="cc-page-header"><div><h1>Explore your options</h1></div></header>
      <section className="cc-empty">
        <FaCompass aria-hidden="true" />
        <h2>Look for your next study or career step</h2>
        <p>Review your saved subjects, interests and skills, or browse available career paths for your education stage.</p>
        <div className="cc-actions">
          <Link className="cc-btn" to="/recommendations">View recommendations</Link>
          <Link className="cc-btn secondary" to="/profile-setup">Edit your profile</Link>
          <Link className="cc-btn secondary" to="/career-discovery?view=catalog">Browse career options</Link>
        </div>
      </section>
    </StudentLayout>
  );
}
