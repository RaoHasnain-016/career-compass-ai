import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FaArrowRight, FaCompass } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { generateCareerRecommendations, recommendationCalculationError } from "../services/recommendationService";

export default function RecommendationLoading() {
  const navigate = useNavigate();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setWorking(true);
    setError("");
    try {
      await generateCareerRecommendations();
      navigate("/recommendations", { replace: true });
    } catch (failure) {
      setError(recommendationCalculationError(failure));
      setWorking(false);
    }
  }

  return (
    <StudentLayout>
      <header className="cc-page-header">
        <div><h1>Find your next path</h1><p>Use your saved profile to compare recommended careers and study pathways.</p></div>
      </header>
      <section className="cc-card" aria-busy={working}>
        <h2>Generate career recommendations</h2>
        {working && <p className="cc-status" role="status">Analyzing your saved profile…</p>}
        {error && <p className="cc-status" role="alert">{error}</p>}
        <div className="cc-actions">
          <button className="cc-btn" type="button" disabled={working} onClick={generate}>
            <FaCompass aria-hidden="true" /> {working ? "Generating…" : "Generate matches"}
          </button>
          <Link className="cc-btn secondary" to="/recommendations">View existing recommendations <FaArrowRight aria-hidden="true" /></Link>
        </div>
      </section>
    </StudentLayout>
  );
}
