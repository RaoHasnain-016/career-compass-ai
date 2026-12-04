import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaEdit, FaUser } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { auth } from "../firebase/firebase";
import { getStudentProfile } from "../services/profileService";
import { isStudentProfileMissing, profileItems, readProfilePreferences } from "../services/profileDetails.js";
import "../styles/student-profile-page.css";

const profileSections = [
  ["personal", "Personal information", "academic"],
  ["academic", "Academic background", "academic"],
  ["subjects", "Academic subjects", "subjects"],
  ["interests", "Career interests", "interests"],
  ["skills", "Current skills", "skills"],
  ["learning", "Learning and career preferences", "learning"],
];

const editProfilePath = (step) => `/profile-setup?from=profile&step=${step}`;

function ProfileSection({ section, children }) {
  const [id, title, step] = section;
  return (
    <section className="cc-card profile-section" id={id} aria-labelledby={`profile-${id}-title`}>
      <header>
        <h2 id={`profile-${id}-title`}>{title}</h2>
        <Link to={editProfilePath(step)} aria-label={`Edit ${title.toLowerCase()}`}>Edit</Link>
      </header>
      {children}
    </section>
  );
}

function Fields({ items }) {
  return (
    <dl className="profile-fields">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || <span className="profile-unrecorded">Not added</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

function RecordedItems({ items, empty }) {
  const values = [...new Set(profileItems(items))];
  return values.length > 0 ? (
    <ul className="profile-tags">{values.map((item) => <li key={item}>{item}</li>)}</ul>
  ) : <p className="profile-unrecorded">{empty}</p>;
}

function completionPercent(profile) {
  const count = (value) => Array.isArray(value) ? value.length : profileItems(value).length;
  const checks = [
    profile.age, profile.academic_level, profile.class_degree, profile.marks_cgpa,
    count(profile.favorite_subjects), count(profile.weak_subjects), count(profile.interests),
    count(profile.skills), profile.study_preference,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

export default function StudentProfile() {
  const [searchParams] = useSearchParams();
  const [state, setState] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const user = auth.currentUser;
  const uid = user?.uid;

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    getStudentProfile().then((profile) => {
      if (active) setState(profile ? { status: "ready", profile } : { status: "error" });
    }).catch((error) => {
      if (!active) return;
      setState({ status: isStudentProfileMissing(error) ? "missing" : "error" });
    });
    return () => { active = false; };
  }, [attempt, uid]);

  const { status, profile } = state;
  const ready = status === "ready" && Boolean(profile);
  const preferences = readProfilePreferences(profile?.study_preference);
  const completion = ready ? completionPercent(profile) : null;
  const name = user?.displayName || "Student";
  const score = profile?.marks_cgpa == null ? "" : `${profile.marks_cgpa}${preferences.academic_scale === "percentage" ? "%" : preferences.academic_scale ? " · " + preferences.academic_scale : ""}`;

  return (
    <StudentLayout className="student-profile-page">
      <header className="cc-page-header">
        <div>
          <h1>My profile</h1>
          <p>Review the information used to personalize your study and career guidance.</p>
        </div>
        {ready && <Link className="cc-btn" to={editProfilePath("academic")}><FaEdit aria-hidden="true" /> Edit profile</Link>}
      </header>

      {status === "loading" && <div className="cc-card" role="status">Loading your profile…</div>}
      {status === "error" && (
        <div className="cc-error" role="alert">
          <h2>Profile unavailable</h2><p>Your saved information could not be loaded.</p>
          <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </div>
      )}
      {status === "missing" && (
        <div className="cc-empty">
          <h2>Set up your profile</h2>
          <p>Add your education information, interests, and skills to see relevant pathways and learning options.</p>
          <Link to="/profile-setup" className="cc-btn">Start profile setup</Link>
        </div>
      )}
      {ready && (
        <>
          {searchParams.get("saved") === "1" && <p className="cc-card profile-saved-notice" role="status">Your profile was saved.</p>}
          <section className="cc-card profile-identity-card" aria-label="Account and profile completion">
            {user?.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <span className="profile-avatar"><FaUser aria-hidden="true" /></span>}
            <div>
              <h2>{name}</h2>
              {user?.email && <p>{user.email}</p>}
            </div>
            <div className="profile-completion">
              <label htmlFor="student-profile-progress">Profile completion <strong>{completion}%</strong></label>
              <progress id="student-profile-progress" max="100" value={completion} />
              {completion < 100 && <p>Add missing subjects, skills, and preferences to improve the detail in your guidance.</p>}
            </div>
          </section>

          <nav aria-label="Profile sections" className="profile-section-nav">
            {profileSections.map(([id, title]) => <a key={id} href={`#${id}`}>{title}</a>)}
          </nav>

          <div className="profile-info-grid">
            <ProfileSection section={profileSections[0]}>
              <Fields items={[["Name", user?.displayName], ["Email", user?.email], ["Age", profile.age], ["Country / education system", profile.country || preferences.country]]} />
            </ProfileSection>
            <ProfileSection section={profileSections[1]}>
              <Fields items={[["Education level", profile.academic_level], ["Current class or programme", profile.class_degree], ["Academic score", score], ["Academic stream", preferences.education_stream], ["Institution", preferences.current_institution]]} />
            </ProfileSection>
            <ProfileSection section={profileSections[2]}>
              <h3>Favorite subjects</h3>
              <RecordedItems items={profile.favorite_subjects} empty="No favorite subjects recorded." />
              <h3>Subjects to improve</h3>
              <RecordedItems items={profile.weak_subjects} empty="No subjects marked for improvement." />
            </ProfileSection>
            <ProfileSection section={profileSections[3]}>
              <RecordedItems items={profile.interests} empty="No career interests recorded." />
            </ProfileSection>
            <ProfileSection section={profileSections[4]}>
              <RecordedItems items={profile.skills} empty="No skills recorded. Add skills you already practise." />
            </ProfileSection>
            <ProfileSection section={profileSections[5]}>
              <Fields items={[
                ["Learning method", preferences.study_preference],
                ["Weekly study hours", preferences.weekly_study_hours],
                ["Learning language", preferences.preferred_language],
                ["Career direction", preferences.career_direction],
                ["Decision to make", preferences.decision_context],
                ["Goal timeline", preferences.career_goal_timeline],
              ]} />
              {profile.selected_career_id && <Link to={`/career/${encodeURIComponent(profile.selected_career_id)}`}>View your selected career</Link>}
            </ProfileSection>
          </div>
        </>
      )}
    </StudentLayout>
  );
}
