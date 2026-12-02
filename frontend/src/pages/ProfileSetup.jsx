import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  FaArrowLeft,
  FaArrowRight,
  FaBookOpen,
  FaBrain,
  FaCheck,
  FaCompass,
  FaGraduationCap,
  FaLightbulb,
  FaPlus,
  FaRobot,
  FaSave,
  FaSearch,
  FaTools,
} from "react-icons/fa";
import {
  getStudentProfile,
  saveStudentProfile,
} from "../services/profileService";
import { assessmentFor, countryOptions, educationOptionsFor, profileChoicesFor, subjectsFor } from "../data/educationCatalog";
import "../styles/profile-setup.css";

const DRAFT_KEY = "careerCompassProfileDraft";

const learningOptions = [
  "Video-based learning",
  "Reading documentation",
  "Project-based learning",
  "Practice exercises",
  "Mentor-guided learning",
  "Short courses",
];

const steps = [
  { id: 1, title: "Academic Info", icon: <FaGraduationCap /> },
  { id: 2, title: "Subjects", icon: <FaBookOpen /> },
  { id: 3, title: "Interests", icon: <FaBrain /> },
  { id: 4, title: "Skills", icon: <FaTools /> },
  { id: 5, title: "Learning Preferences", icon: <FaLightbulb /> },
  { id: 6, title: "Review", icon: <FaCheck /> },
];

const initialForm = {
  age: "",
  country: "",
  academic_level: "",
  class_degree: "",
  marks_cgpa: "",
  academic_scale: "percentage",
  education_stream: "",
  current_institution: "",
  favorite_subjects: [],
  weak_subjects: [],
  interests: [],
  skills: [],
  study_preference: "",
  weekly_study_hours: "",
  preferred_language: "",
  career_goal_timeline: "",
  career_direction: "",
  decision_context: "",
};

function safeArray(value) {
  if (!value) return [];

  if (Array.isArray(value)) return value;

  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function toggleValue(list, value) {
  if (list.includes(value)) {
    return list.filter((item) => item !== value);
  }

  return [...list, value];
}

function optionsWithSaved(options, saved) {
  return [...new Set([...options, ...saved.filter(Boolean)])];
}

function CustomProfileOption({ kind, onAdd }) {
  const [value, setValue] = useState("");

  const addOption = () => {
    const option = value.trim();
    if (!option) return;
    onAdd(option);
    setValue("");
  };

  return (
    <div className="custom-skill-row">
      <input
        type="text"
        aria-label={`Custom ${kind}`}
        placeholder={`Add another ${kind}`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            addOption();
          }
        }}
      />
      <button type="button" aria-label={`Add custom ${kind}`} onClick={addOption}>
        <FaPlus aria-hidden="true" />
        Add
      </button>
    </div>
  );
}

function parseStudyPreference(value = "") {
  const parts = (value || "").split("|").map((item) => item.trim());

  const parsed = {
    study_preference: parts[0] || "",
    weekly_study_hours: "",
    preferred_language: "",
    career_goal_timeline: "",
    education_stream: "",
    current_institution: "",
    country: "",
    academic_scale: "percentage",
    career_direction: "",
    decision_context: "",
  };

  parts.slice(1).forEach((part) => {
    const lower = part.toLowerCase();

    if (lower.startsWith("weekly study hours:")) {
      parsed.weekly_study_hours = part.replace(/weekly study hours:/i, "").trim();
    }

    if (lower.startsWith("preferred language:")) {
      parsed.preferred_language = part.replace(/preferred language:/i, "").trim();
    }

    if (lower.startsWith("career goal timeline:")) {
      parsed.career_goal_timeline = part
        .replace(/career goal timeline:/i, "")
        .trim();
    }

    if (lower.startsWith("education stream:")) {
      parsed.education_stream = part.replace(/education stream:/i, "").trim();
    }

    if (lower.startsWith("current institution:")) {
      parsed.current_institution = part
        .replace(/current institution:/i, "")
        .trim();
    }

    if (lower.startsWith("country:")) {
      parsed.country = part.replace(/country:/i, "").trim();
    }

    if (lower.startsWith("academic scale:")) {
      parsed.academic_scale = part.replace(/academic scale:/i, "").trim();
    }

    if (lower.startsWith("career direction:")) {
      parsed.career_direction = part.replace(/career direction:/i, "").trim();
    }

    if (lower.startsWith("decision context:")) {
      parsed.decision_context = part.replace(/decision context:/i, "").trim();
    }
  });

  return parsed;
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveDraft(form) {
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({
      ...form,
      last_saved_at: new Date().toISOString(),
    })
  );
}

function validateProfileStep(form, targetStep) {
  if (targetStep === 1) {
    if (!form.age || !form.country || !form.academic_level || !form.class_degree || !form.marks_cgpa || !form.academic_scale || !form.career_direction) {
      return "Please complete age, country, academic level, class/degree, score, score scale, and career direction.";
    }
    if (Number(form.age) < 10 || Number(form.age) > 80) return "Please enter a valid age.";
    if (Number(form.marks_cgpa) <= 0) return "Please enter valid marks or CGPA.";
  }
  if (targetStep === 2 && form.favorite_subjects.length === 0) return "Please select at least one favorite subject.";
  if (targetStep === 3 && form.interests.length === 0) return "Please select at least one interest.";
  if (targetStep === 4 && form.skills.length === 0) return "Please select at least one skill.";
  if (targetStep === 5) {
    if (!form.study_preference) return "Please select your learning preference.";
    if (!form.weekly_study_hours) return "Please enter weekly available study hours.";
    if (!form.preferred_language) return "Please select preferred learning language.";
    if (!form.career_goal_timeline) return "Please select your career goal timeline.";
    if (!form.decision_context) return "Please select the decision you need help with.";
  }
  return "";
}

function ProfileSetup() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedPanel = searchParams.get("step");

  const [step, setStep] = useState(1);
  const stepNavigation = useRef(null);
  const [highestStep, setHighestStep] = useState(1);
  const [form, setForm] = useState(initialForm);
  const [skillSearch, setSkillSearch] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [draftLoaded, setDraftLoaded] = useState(false);

  const completion = useMemo(() => {
    const checks = [
      Boolean(form.age),
      Boolean(form.country),
      Boolean(form.academic_level),
      Boolean(form.class_degree),
      Boolean(form.marks_cgpa),
      Boolean(form.academic_scale),
      Boolean(form.education_stream),
      Boolean(form.current_institution),
      form.favorite_subjects.length > 0,
      form.weak_subjects.length > 0,
      form.interests.length > 0,
      form.skills.length > 0,
      Boolean(form.study_preference),
      Boolean(form.weekly_study_hours),
      Boolean(form.preferred_language),
      Boolean(form.career_goal_timeline),
      Boolean(form.career_direction),
      Boolean(form.decision_context),
    ];

    const done = checks.filter(Boolean).length;

    return Math.round((done / checks.length) * 100);
  }, [form]);

  const profileChoices = profileChoicesFor(form);
  const interestOptions = optionsWithSaved(profileChoices.interests, form.interests);
  const skillQuery = skillSearch.trim().toLowerCase();
  const filteredSkills = optionsWithSaved(profileChoices.skills, form.skills)
    .filter((skill) => skill.toLowerCase().includes(skillQuery));

  const educationCatalog = useMemo(
    () => educationOptionsFor(form.country),
    [form.country]
  );

  const stageSubjects = useMemo(
    () => subjectsFor(form.country, form.academic_level, form.education_stream),
    [form.country, form.academic_level, form.education_stream]
  );

  const stageAssessment = useMemo(
    () => assessmentFor(form.academic_level),
    [form.academic_level]
  );
  const streamOptions = educationCatalog.streams[form.academic_level] || ["General / exploring options"];
  const profileContext = [form.academic_level, form.education_stream, form.career_direction].filter(Boolean).join(" · ");

  useEffect(() => {
    function openProfile(prefill, highest = 1) {
      const requestedStep = requestedPanel === "interests" ? 3 : requestedPanel === "skills" ? 4 : 1;
      let readyStep = 1;
      while (readyStep < requestedStep && !validateProfileStep(prefill, readyStep)) readyStep += 1;
      setForm(prefill);
      setStep(readyStep);
      setHighestStep(Math.max(highest, readyStep));
    }

    async function loadProfile() {
      try {
        setLoadingProfile(true);

        const profile = await getStudentProfile();
        const parsedPreference = parseStudyPreference(profile?.study_preference);

        openProfile({
          ...initialForm,
          age: profile?.age || "",
          country: profile?.country || parsedPreference.country,
          academic_level: profile?.academic_level || "",
          class_degree: profile?.class_degree || "",
          marks_cgpa: profile?.marks_cgpa || "",
          academic_scale: parsedPreference.academic_scale || "percentage",
          favorite_subjects: safeArray(profile?.favorite_subjects),
          weak_subjects: safeArray(profile?.weak_subjects),
          interests: safeArray(profile?.interests),
          skills: safeArray(profile?.skills),
          study_preference: parsedPreference.study_preference,
          weekly_study_hours: parsedPreference.weekly_study_hours,
          preferred_language: parsedPreference.preferred_language,
          career_goal_timeline: parsedPreference.career_goal_timeline,
          education_stream: parsedPreference.education_stream,
          current_institution: parsedPreference.current_institution,
          career_direction: parsedPreference.career_direction,
          decision_context: parsedPreference.decision_context,
        }, 6);
      } catch {
        const draft = loadDraft();

        if (draft) {
          openProfile({
            ...initialForm,
            ...draft,
            favorite_subjects: safeArray(draft.favorite_subjects),
            weak_subjects: safeArray(draft.weak_subjects),
            interests: safeArray(draft.interests),
            skills: safeArray(draft.skills),
          });
          setDraftLoaded(true);
        }
      } finally {
        setLoadingProfile(false);
      }
    }

    loadProfile();
  }, [requestedPanel]);

  useEffect(() => {
    if (loadingProfile) return;

    const timer = setTimeout(() => {
      setAutoSaving(true);
      saveDraft(form);

      setTimeout(() => {
        setAutoSaving(false);
      }, 550);
    }, 800);

    return () => clearTimeout(timer);
  }, [form, loadingProfile]);

  const currentStep = steps.find((item) => item.id === step);

  const updateField = (field, value) => {
    setError("");
    setSuccess("");

    setForm((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const toggleArrayField = (field, value) => {
    setError("");
    setSuccess("");

    setForm((prev) => ({
      ...prev,
      [field]: toggleValue(prev[field], value),
    }));
  };

  const addCustomOption = (field, value, suggestions) => {
    const normalized = value.toLowerCase();
    const canonical = suggestions.find((option) => option.toLowerCase() === normalized) || value;
    setError("");
    setSuccess("");
    setForm((previous) => previous[field].some((option) => option.toLowerCase() === normalized)
      ? previous
      : { ...previous, [field]: [...previous[field], canonical] });
    if (field === "skills") setSkillSearch("");
  };

  const changeAcademicLevel = (level) => {
    const { directionOptions, contextOptions } = assessmentFor(level);
    const streams = educationCatalog.streams[level] || [];
    setError("");
    setSuccess("");
    setSkillSearch("");
    setForm((previous) => ({
      ...previous,
      academic_level: level,
      education_stream: streams.includes(previous.education_stream) ? previous.education_stream : "",
      career_direction: directionOptions.includes(previous.career_direction) ? previous.career_direction : "",
      decision_context: contextOptions.includes(previous.decision_context) ? previous.decision_context : "",
    }));
  };

  const validateStep = (targetStep = step) => validateProfileStep(form, targetStep);

  const validateAllSteps = () => {
    for (let index = 1; index <= 5; index += 1) {
      const validationMessage = validateStep(index);

      if (validationMessage) {
        setStep(index);
        setError(validationMessage);
        return false;
      }
    }

    return true;
  };

  const goNext = () => {
    const validationMessage = validateStep();

    if (validationMessage) {
      setError(validationMessage);
      return;
    }

    saveDraft(form);
    setError("");
    setSuccess("Step saved successfully.");

    const nextStep = Math.min(step + 1, 6);
    setStep(nextStep);
    setHighestStep((prev) => Math.max(prev, nextStep));
  };

  const goBack = () => {
    setError("");
    setSuccess("");
    setStep((prev) => Math.max(prev - 1, 1));
  };

  const handleStepClick = (targetStep) => {
    if (targetStep <= highestStep) {
      setError("");
      setSuccess("");
      setStep(targetStep);
      return;
    }

    const validationMessage = validateStep(step);

    if (validationMessage) {
      setError(validationMessage);
      return;
    }

    setHighestStep(targetStep);
    setStep(targetStep);
  };

  const buildBackendPayload = () => {
    const preferenceParts = [
      form.study_preference,
      form.weekly_study_hours
        ? `Weekly study hours: ${form.weekly_study_hours}`
        : "",
      form.preferred_language
        ? `Preferred language: ${form.preferred_language}`
        : "",
      form.career_goal_timeline
        ? `Career goal timeline: ${form.career_goal_timeline}`
        : "",
      form.education_stream ? `Education stream: ${form.education_stream}` : "",
      form.current_institution
        ? `Current institution: ${form.current_institution}`
        : "",
      form.country ? `Country: ${form.country}` : "",
      form.academic_scale ? `Academic scale: ${form.academic_scale}` : "",
      form.career_direction ? `Career direction: ${form.career_direction}` : "",
      form.decision_context ? `Decision context: ${form.decision_context}` : "",
    ].filter(Boolean);

    return {
      age: String(form.age || ""),
      country: form.country,
      academic_level: form.academic_level,
      class_degree: form.class_degree,
      marks_cgpa: Number(form.marks_cgpa) || 0,
      favorite_subjects: form.favorite_subjects,
      weak_subjects: form.weak_subjects,
      interests: form.interests,
      skills: form.skills,
      study_preference: preferenceParts.join(" | "),
    };
  };

  const handleSaveProfile = async () => {
    setError("");
    setSuccess("");

    if (!validateAllSteps()) {
      return false;
    }

    try {
      setSaving(true);

      const payload = buildBackendPayload();

      await saveStudentProfile(payload);

      localStorage.removeItem(DRAFT_KEY);
      setSuccess("Profile saved successfully.");

      return true;
    } catch (error) {
      console.error(error);
      setError(error.message || "Profile could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleFindMatches = async () => {
    if (await handleSaveProfile()) {
      navigate("/recommendations", { replace: true });
    }
  };

  const handleSkip = () => {
    saveDraft(form);
    navigate("/dashboard");
  };

  const handleClearDraft = () => {
    localStorage.removeItem(DRAFT_KEY);
    setForm(initialForm);
    setStep(1);
    setHighestStep(1);
    setDraftLoaded(false);
    setSuccess("Draft cleared successfully.");
    setError("");
  };

  useEffect(() => {
    const nav = stepNavigation.current;
    const activeStep = nav?.querySelector('[aria-current="step"]');
    if (!activeStep || nav.scrollWidth <= nav.clientWidth) return;

    const viewport = nav.getBoundingClientRect();
    const active = activeStep.getBoundingClientRect();
    if (active.left < viewport.left) {
      nav.scrollLeft -= viewport.left - active.left;
    } else if (active.right > viewport.right) {
      nav.scrollLeft += active.right - viewport.right;
    }
  }, [step, loadingProfile]);

  if (loadingProfile) {
    return (
      <div className="profile-setup-loading">
        <div className="profile-loader"></div>
        <p>Preparing your AI profile setup...</p>
      </div>
    );
  }

  return (
    <div className="profile-setup-page">
      <aside className="profile-setup-sidebar">
        <Link to="/" className="profile-setup-brand">
          <span>
            <FaCompass />
          </span>
          <div>
            <strong>Career Compass AI</strong>
            <small>Profile Setup</small>
          </div>
        </Link>

        <nav className="setup-steps" aria-label="Profile setup steps" ref={stepNavigation}>
          {steps.map((item) => {
            const isActive = item.id === step;
            const isDone = item.id < step || highestStep > item.id;
            const isLocked = item.id > highestStep;

            return (
              <button
                type="button"
                key={item.id}
                aria-current={isActive ? "step" : undefined}
                className={[
                  "setup-step",
                  isActive ? "active" : "",
                  isDone && !isActive ? "done" : "",
                  isLocked ? "locked" : "",
                ].join(" ")}
                onClick={() => handleStepClick(item.id)}
              >
                <span>{isDone && !isActive ? <FaCheck /> : item.icon}</span>
                <strong>{item.title}</strong>
              </button>
            );
          })}
        </nav>

        <div className="setup-ai-prompt">
          <div>
            <FaRobot />
            <strong>AI Prompt</strong>
          </div>
          <p>
            Complete your profile to unlock accurate recommendations tailored to
            your unique academic DNA.
          </p>
        </div>
      </aside>

      <main className="profile-setup-main">
        <header className="profile-setup-header">
          <div>
            <span className="profile-ai-badge">
              <FaRobot />
              AI Personalization Engine
            </span>
            <h1>Build Your Career Profile</h1>
            <p>
              Tell us about your academics, interests, and skills so our AI can
              recommend the best career paths for you.
            </p>
          </div>

          <div className="completion-box">
            <strong>{completion}% Completed</strong>
            <div>
              <span style={{ width: `${completion}%` }}></span>
            </div>
          </div>
        </header>

        {draftLoaded && (
          <motion.div
            className="setup-alert success"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            Draft restored from your previous session.
          </motion.div>
        )}

        {(error || success) && (
          <motion.div
            className={error ? "setup-alert error" : "setup-alert success"}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            {error || success}
          </motion.div>
        )}

        <motion.section
          className="profile-form-card"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="profile-form-top">
            <div className="step-title">
              <span>{currentStep.icon}</span>
              <div>
                <h2>{currentStep.title}</h2>
                <p>Step {step} of 6</p>
              </div>
            </div>

            <div className="autosave-pill">
              <FaSave />
              {autoSaving ? "Auto-saving..." : "Draft saved"}
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.25 }}
              className="setup-step-content"
            >
              {step === 1 && (
                <div className="setup-grid">
                  <div className="setup-field">
                    <label>Age</label>
                    <input
                      type="number"
                      placeholder="e.g. 20"
                      value={form.age}
                      onChange={(e) => updateField("age", e.target.value)}
                    />
                  </div>

                  <div className="setup-field">
                    <label>Academic Level</label>
                    <select
                      value={form.academic_level}
                      disabled={!form.country}
                      onChange={(e) => changeAcademicLevel(e.target.value)}
                    >
                      <option value="">{form.country ? "Select your level" : "Select country first"}</option>
                      {optionsWithSaved(educationCatalog.levels, [form.academic_level]).map((level) => (
                        <option key={level} value={level}>{level}</option>
                      ))}
                    </select>
                  </div>

                  <div className="setup-field">
                    <label>Country / education system</label>
                    <select
                      value={form.country}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          country: e.target.value,
                          academic_level: "",
                          education_stream: "",
                          academic_scale: "percentage",
                          career_direction: "",
                          decision_context: "",
                          favorite_subjects: [],
                          weak_subjects: [],
                        }))
                      }
                    >
                      <option value="">Select your country</option>
                      {countryOptions.map((country) => (
                        <option key={country} value={country}>{country}</option>
                      ))}
                    </select>
                  </div>

                  <div className="setup-field">
                    <label>{form.academic_level ? `Current ${form.academic_level} class or programme` : "Class / Current Degree"}</label>
                    <input
                      type="text"
                      placeholder="e.g. BS Computer Science"
                      value={form.class_degree}
                      onChange={(e) =>
                        updateField("class_degree", e.target.value)
                      }
                    />
                  </div>

                  <div className="setup-field">
                    <label>Academic Score</label>
                    <input
                      type="number"
                      placeholder={form.academic_scale === "GPA out of 4" ? "e.g. 3.5" : form.academic_scale === "GPA out of 5" ? "e.g. 4.2" : "e.g. 82"}
                      value={form.marks_cgpa}
                      onChange={(e) =>
                        updateField("marks_cgpa", e.target.value)
                      }
                    />
                  </div>

                  <div className="setup-field">
                    <label>Score Scale</label>
                    <select value={form.academic_scale} onChange={(e) => updateField("academic_scale", e.target.value)}>
                      <option value="percentage">Percentage (out of 100)</option>
                      <option value="GPA out of 4">GPA out of 4</option>
                      <option value="GPA out of 5">GPA out of 5</option>
                    </select>
                  </div>

                  <div className="setup-field">
                    <label>Academic stream / pathway</label>
                    <select
                      value={form.education_stream}
                      onChange={(e) =>
                        updateField("education_stream", e.target.value)
                      }
                    >
                      <option value="">Select your pathway</option>
                      {optionsWithSaved(streamOptions, [form.education_stream]).map((stream) => (
                        <option key={stream} value={stream}>{stream}</option>
                      ))}
                    </select>
                  </div>

                  <div className="setup-field">
                    <label>{stageAssessment.directionLabel}</label>
                    <select value={form.career_direction} onChange={(e) => updateField("career_direction", e.target.value)}>
                      <option value="">Select a direction</option>
                      {optionsWithSaved(stageAssessment.directionOptions, [form.career_direction]).map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div className="setup-field">
                    <label>Current Institution</label>
                    <input
                      type="text"
                      placeholder="e.g. University / College name"
                      value={form.current_institution}
                      onChange={(e) =>
                        updateField("current_institution", e.target.value)
                      }
                    />
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="subject-section">
                  <div>
                    <h3>Favorite Subjects</h3>
                    <p>Select subjects available in your education system that you enjoy and perform well in.</p>

                    <div className="chip-grid">
                      {optionsWithSaved(stageSubjects, form.favorite_subjects).map((subject) => (
                        <button
                          type="button"
                          key={`fav-${subject}`}
                          className={
                            form.favorite_subjects.includes(subject)
                              ? "chip selected"
                              : "chip"
                          }
                          onClick={() =>
                            toggleArrayField("favorite_subjects", subject)
                          }
                        >
                          {subject}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3>Weak Subjects</h3>
                    <p>Select subjects where you need improvement.</p>

                    <div className="chip-grid">
                      {optionsWithSaved(stageSubjects, form.weak_subjects).map((subject) => (
                        <button
                          type="button"
                          key={`weak-${subject}`}
                          className={
                            form.weak_subjects.includes(subject)
                              ? "chip weak selected"
                              : "chip weak"
                          }
                          onClick={() =>
                            toggleArrayField("weak_subjects", subject)
                          }
                        >
                          {subject}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div>
                  <h3 className="setup-section-title">What would you like to explore?</h3>
                  {profileContext && <p className="setup-choice-context">{profileContext}</p>}
                  <p className="setup-section-copy">{profileChoices.interestPrompt}</p>

                  <div className="interest-grid">
                    {interestOptions.map((interest) => (
                      <motion.button
                        type="button"
                        key={interest}
                        aria-pressed={form.interests.includes(interest)}
                        className={
                          form.interests.includes(interest)
                            ? "interest-card selected"
                            : "interest-card"
                        }
                        whileHover={{ y: -5 }}
                        onClick={() => toggleArrayField("interests", interest)}
                      >
                        <FaBrain aria-hidden="true" />
                        <span>{interest}</span>
                      </motion.button>
                    ))}
                  </div>

                  <CustomProfileOption kind="interest" onAdd={(value) => addCustomOption("interests", value, interestOptions)} />
                </div>
              )}

              {step === 4 && (
                <div>
                  <h3 className="setup-section-title">What skills do you already use?</h3>
                  {profileContext && <p className="setup-choice-context">{profileContext}</p>}
                  <p className="setup-section-copy">{profileChoices.skillPrompt}</p>
                  <div className="skill-search">
                    <FaSearch aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Search suggested and selected skills"
                      placeholder="Search skills"
                      value={skillSearch}
                      onChange={(e) => setSkillSearch(e.target.value)}
                    />
                  </div>

                  <div className="chip-grid">
                    {filteredSkills.map((skill) => (
                      <button
                        type="button"
                        key={skill}
                        aria-pressed={form.skills.includes(skill)}
                        className={
                          form.skills.includes(skill) ? "chip selected" : "chip"
                        }
                        onClick={() => toggleArrayField("skills", skill)}
                      >
                        {skill}
                      </button>
                    ))}
                  </div>
                  {filteredSkills.length === 0 && <p className="setup-section-copy">No skills match your search. Add a skill below.</p>}

                  <CustomProfileOption kind="skill" onAdd={(value) => addCustomOption("skills", value, profileChoices.skills)} />
                </div>
              )}

              {step === 5 && (
                <div>
                  <div className="stage-assessment-intro">
                    <span>Stage-aware assessment</span>
                    <h3>{stageAssessment.title}</h3>
                    <p>Your answers shape recommendations and next steps for your current education stage.</p>
                  </div>

                  <div className="setup-grid extra-preferences">
                    <div className="setup-field">
                      <label>{stageAssessment.contextLabel}</label>
                      <select value={form.decision_context} onChange={(e) => updateField("decision_context", e.target.value)}>
                        <option value="">Select your current goal</option>
                        {optionsWithSaved(stageAssessment.contextOptions, [form.decision_context]).map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <h3 className="setup-section-title">
                    How do you prefer to learn?
                  </h3>

                  <div className="learning-grid">
                    {learningOptions.map((option) => (
                      <motion.button
                        type="button"
                        key={option}
                        className={
                          form.study_preference === option
                            ? "learning-card selected"
                            : "learning-card"
                        }
                        whileHover={{ y: -5 }}
                        onClick={() => updateField("study_preference", option)}
                      >
                        <FaLightbulb />
                        <span>{option}</span>
                      </motion.button>
                    ))}
                  </div>

                  <div className="setup-grid extra-preferences">
                    <div className="setup-field">
                      <label>Weekly Available Study Hours</label>
                      <input
                        type="number"
                        placeholder="e.g. 10"
                        value={form.weekly_study_hours}
                        onChange={(e) =>
                          updateField("weekly_study_hours", e.target.value)
                        }
                      />
                    </div>

                    <div className="setup-field">
                      <label>Preferred Learning Language</label>
                      <select
                        value={form.preferred_language}
                        onChange={(e) =>
                          updateField("preferred_language", e.target.value)
                        }
                      >
                        <option value="">Select language</option>
                        <option value="English">English</option>
                        <option value="Urdu">Urdu</option>
                        <option value="English + Urdu">English + Urdu</option>
                      </select>
                    </div>

                    <div className="setup-field">
                      <label>Career Goal Timeline</label>
                      <select
                        value={form.career_goal_timeline}
                        onChange={(e) =>
                          updateField("career_goal_timeline", e.target.value)
                        }
                      >
                        <option value="">Select timeline</option>
                        <option value="3 months">3 months</option>
                        <option value="6 months">6 months</option>
                        <option value="1 year">1 year</option>
                        <option value="2 years">2 years</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {step === 6 && (
                <div className="review-grid">
                  <div className="review-card">
                    <h3>Academic Profile</h3>
                    <p>{form.academic_level || "Not selected"}</p>
                    <p>{form.class_degree || "Degree not added"}</p>
                    <p>Score: {form.marks_cgpa || "N/A"} ({form.academic_scale})</p>
                    <p>Stream: {form.education_stream || "N/A"}</p>
                    <p>Country: {form.country || "N/A"}</p>
                    <p>Institution: {form.current_institution || "N/A"}</p>
                    <p>Career direction: {form.career_direction || "N/A"}</p>
                    <p>Current goal: {form.decision_context || "N/A"}</p>
                  </div>

                  <div className="review-card">
                    <h3>Strong Subjects</h3>
                    <div className="tag-list">
                      {form.favorite_subjects.map((item) => (
                        <span key={item}>{item}</span>
                      ))}
                    </div>
                  </div>

                  <div className="review-card">
                    <h3>Weak Subjects</h3>
                    <div className="tag-list weak">
                      {form.weak_subjects.map((item) => (
                        <span key={item}>{item}</span>
                      ))}
                    </div>
                  </div>

                  <div className="review-card">
                    <h3>Interests</h3>
                    <div className="tag-list">
                      {form.interests.map((item) => (
                        <span key={item}>{item}</span>
                      ))}
                    </div>
                  </div>

                  <div className="review-card">
                    <h3>Skills</h3>
                    <div className="tag-list">
                      {form.skills.map((item) => (
                        <span key={item}>{item}</span>
                      ))}
                    </div>
                  </div>

                  <div className="readiness-card">
                    <h3>Profile Readiness</h3>
                    <strong>{completion}%</strong>
                    <p>
                      More complete profile data helps Career Compass AI generate
                      better recommendations.
                    </p>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          <div className="setup-actions">
            <button
              type="button"
              className="back-btn"
              onClick={step === 1 ? () => navigate("/welcome") : goBack}
            >
              <FaArrowLeft />
              {step === 1 ? "Back to Welcome" : "Back"}
            </button>

            <div>
              <button type="button" className="skip-btn" onClick={handleSkip}>
                Skip for now
              </button>

              {draftLoaded && (
                <button
                  type="button"
                  className="skip-btn"
                  onClick={handleClearDraft}
                >
                  Clear Draft
                </button>
              )}

              {step < 6 ? (
                <button type="button" className="primary-action" onClick={goNext}>
                  Save & Continue
                  <FaArrowRight />
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-action"
                  onClick={handleFindMatches}
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save Profile and Find Matches"}
                  <FaArrowRight />
                </button>
              )}
            </div>
          </div>
        </motion.section>

        <div className="profile-support-grid">
          <div className="students-card">
            <img
              src="https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=900&q=80"
              alt="students"
            />
            <div>Join 50,000+ students navigating their futures</div>
          </div>

          <div className="did-you-know">
            <FaBrain />
            <h3>Did you know?</h3>
            <p>
              Profiles with complete academic info receive more accurate career
              matching.
            </p>
          </div>
        </div>
      </main>

    </div>
  );
}

export default ProfileSetup;
