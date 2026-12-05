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
  FaSave,
  FaSearch,
  FaTools,
} from "react-icons/fa";
import {
  getStudentProfile,
  saveStudentProfile,
} from "../services/profileService";
import { auth } from "../firebase/firebase";
import { clearProfileDraft, isStudentProfileMissing, learningPriorities, profileItems as safeArray, readProfileDraft, readProfilePreferences, scoreMaximum, validAcademicScore, writeProfileDraft } from "../services/profileDetails.js";
import { assessmentFor, countryOptions, educationOptionsFor, profileChoicesFor, subjectsFor } from "../data/educationCatalog";
import "../styles/profile-setup.css";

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
  learning_priority: "balanced",
  decision_context: "",
};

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

function validateProfileStep(form, targetStep) {
  if (targetStep === 1) {
    if (!form.age || !form.country || !form.academic_level || !form.class_degree || !form.marks_cgpa || !form.academic_scale || !form.career_direction) {
      return "Please complete age, country, academic level, class/degree, score, score scale, and career direction.";
    }
    if (!Number.isInteger(Number(form.age)) || Number(form.age) < 10 || Number(form.age) > 80) return "Enter your age as a whole number from 10 to 80.";
    if (!validAcademicScore(form.marks_cgpa, form.academic_scale)) {
      return `Enter an academic score greater than 0 and at most ${scoreMaximum[form.academic_scale] || "the selected maximum"}.`;
    }
  }
  if (targetStep === 2 && form.favorite_subjects.length === 0) return "Please select at least one favorite subject.";
  if (targetStep === 3 && form.interests.length === 0) return "Please select at least one interest.";
  if (targetStep === 4 && form.skills.length === 0) return "Please select at least one skill.";
  if (targetStep === 5) {
    if (!form.study_preference) return "Please select your learning preference.";
    if (!form.weekly_study_hours) return "Please enter weekly available study hours.";
    const hours = Number(form.weekly_study_hours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 168) return "Enter weekly study hours from 0 to 168.";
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
  const origin = searchParams.get("from");
  const editingProfile = origin === "profile" || origin === "dashboard";
  const backPath = origin === "dashboard" ? "/dashboard" : editingProfile ? "/profile" : "/welcome";
  const uid = auth.currentUser?.uid;

  const [step, setStep] = useState(1);
  const stepNavigation = useRef(null);
  const savedForm = useRef(initialForm);
  const savedProfile = useRef(false);
  const [highestStep, setHighestStep] = useState(1);
  const [form, setForm] = useState(initialForm);
  const [skillSearch, setSkillSearch] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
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
    let active = true;
    const panelSteps = { academic: 1, subjects: 2, interests: 3, skills: 4, learning: 5, review: 6 };

    function openProfile(prefill, highest = 1) {
      const requestedStep = Object.hasOwn(panelSteps, requestedPanel) ? panelSteps[requestedPanel] : 1;
      const draft = readProfileDraft(uid);
      const values = draft ? {
        ...prefill,
        ...draft,
        favorite_subjects: safeArray(draft.favorite_subjects),
        weak_subjects: safeArray(draft.weak_subjects),
        interests: safeArray(draft.interests),
        skills: safeArray(draft.skills),
      } : prefill;
      let readyStep = highest === 6 ? requestedStep : 1;
      while (readyStep < requestedStep && !validateProfileStep(values, readyStep)) readyStep += 1;
      savedForm.current = prefill;
      savedProfile.current = highest === 6;
      setDraftLoaded(Boolean(draft));
      setDraftStatus(draft ? "Draft saved on this device" : "");
      setForm(values);
      setStep(readyStep);
      setHighestStep(Math.max(highest, readyStep));
    }

    async function loadProfile() {
      setLoadingProfile(true);
      setLoadError("");
      try {
        const profile = await getStudentProfile();
        if (!active) return;
        const parsedPreference = readProfilePreferences(profile?.study_preference);

        openProfile({
          ...initialForm,
          ...parsedPreference,
          age: profile?.age || "",
          country: profile?.country || parsedPreference.country || "",
          academic_level: profile?.academic_level || "",
          class_degree: profile?.class_degree || "",
          marks_cgpa: profile?.marks_cgpa || "",
          academic_scale: parsedPreference.academic_scale || "percentage",
          favorite_subjects: safeArray(profile?.favorite_subjects),
          weak_subjects: safeArray(profile?.weak_subjects),
          interests: safeArray(profile?.interests),
          skills: safeArray(profile?.skills),
        }, 6);
      } catch (error) {
        if (!active) return;
        if (isStudentProfileMissing(error)) {
          openProfile(initialForm);
        } else {
          setLoadError("Your profile could not be loaded. Try again to continue editing.");
        }
      } finally {
        if (active) setLoadingProfile(false);
      }
    }

    loadProfile();
    return () => { active = false; };
  }, [requestedPanel, uid, loadAttempt]);

  useEffect(() => {
    if (loadingProfile || loadError || saving || form === savedForm.current) return;
    const timer = setTimeout(() => {
      const stored = writeProfileDraft(uid, form);
      setDraftStatus(stored ? "Draft saved on this device" : "Device draft unavailable");
      if (stored) setDraftLoaded(true);
    }, 800);

    return () => clearTimeout(timer);
  }, [form, loadingProfile, loadError, saving, uid]);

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

    if (form !== savedForm.current && writeProfileDraft(uid, form)) {
      setDraftLoaded(true);
      setDraftStatus("Draft saved on this device");
    }
    setError("");
    setSuccess("");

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
      `Learning priority: ${Object.hasOwn(learningPriorities, form.learning_priority) ? form.learning_priority : "balanced"}`,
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

      clearProfileDraft(uid);
      savedForm.current = form;
      savedProfile.current = true;
      setDraftLoaded(false);
      setDraftStatus("");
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
      navigate(origin === "dashboard" ? backPath : editingProfile ? "/profile?saved=1" : "/recommendations", { replace: true });
    }
  };

  const handleSkip = () => {
    if (form !== savedForm.current) writeProfileDraft(uid, form);
    navigate("/dashboard");
  };

  const handleClearDraft = () => {
    clearProfileDraft(uid);
    setForm(savedForm.current);
    setStep(1);
    setHighestStep(savedProfile.current ? 6 : 1);
    setDraftLoaded(false);
    setDraftStatus("");
    setSuccess("Device draft discarded.");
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
      <div className="profile-setup-loading" role="status">
        <div className="profile-loader"></div>
        <p>Loading your profile…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="profile-setup-loading">
        <p role="alert">{loadError}</p>
        <button className="primary-action" type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Try again</button>
        <Link to="/dashboard">Back to dashboard</Link>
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
              const isDone = item.id < 6 && !validateProfileStep(form, item.id);
            const isLocked = item.id > highestStep;

            return (
              <button
                type="button"
                key={item.id}
                disabled={saving}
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

      </aside>

      <main className="profile-setup-main">
        <header className="profile-setup-header">
          <div>
            <h1>{editingProfile ? "Edit career profile" : "Build your career profile"}</h1>
            <p>
              Your subjects, interests, and skills help us suggest study and career pathways for your education stage.
            </p>
          </div>

          <div className="completion-box">
            <strong>{completion}% Completed</strong>
            <div role="progressbar" aria-label="Profile setup completion" aria-valuenow={completion} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${completion}%` }}></span>
            </div>
          </div>
        </header>

        {(error || success) && (
          <motion.div
            className={error ? "setup-alert error" : "setup-alert success"}
            role={error ? "alert" : "status"}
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

            {draftStatus && <div className="autosave-pill" role="status"><FaSave aria-hidden="true" />{draftStatus}</div>}
          </div>

          <AnimatePresence mode="wait">
            <motion.fieldset
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.25 }}
              className="setup-step-content"
              disabled={saving}
            >
              {step === 1 && (
                <div className="setup-grid">
                  <div className="setup-field">
                    <label htmlFor="setup-age">Age</label>
                    <input
                      id="setup-age"
                      type="number"
                      min={10}
                      max={80}
                      placeholder="e.g. 20"
                      value={form.age}
                      onChange={(e) => updateField("age", e.target.value)}
                    />
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-level">Academic level</label>
                    <select
                      id="setup-level"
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
                    <label htmlFor="setup-country">Country / education system</label>
                    <select
                      id="setup-country"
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
                    <label htmlFor="setup-programme">{form.academic_level ? `Current ${form.academic_level} class or programme` : "Current class or degree"}</label>
                    <input
                      id="setup-programme"
                      type="text"
                      maxLength={100}
                      placeholder="e.g. BS Computer Science"
                      value={form.class_degree}
                      onChange={(e) =>
                        updateField("class_degree", e.target.value)
                      }
                    />
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-score">Academic score</label>
                    <input
                      id="setup-score"
                      type="number"
                      inputMode="decimal"
                      min={0.01}
                      max={scoreMaximum[form.academic_scale]}
                      step={0.01}
                      placeholder={form.academic_scale === "GPA out of 4" ? "e.g. 3.5" : form.academic_scale === "GPA out of 5" ? "e.g. 4.2" : "e.g. 82"}
                      value={form.marks_cgpa}
                      onChange={(e) =>
                        updateField("marks_cgpa", e.target.value)
                      }
                    />
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-scale">Score scale</label>
                    <select id="setup-scale" value={form.academic_scale} onChange={(e) => updateField("academic_scale", e.target.value)}>
                      <option value="percentage">Percentage (out of 100)</option>
                      <option value="GPA out of 4">GPA out of 4</option>
                      <option value="GPA out of 5">GPA out of 5</option>
                    </select>
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-stream">Academic stream / pathway</label>
                    <select
                      id="setup-stream"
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
                    <label htmlFor="setup-direction">{stageAssessment.directionLabel}</label>
                    <select id="setup-direction" value={form.career_direction} onChange={(e) => updateField("career_direction", e.target.value)}>
                      <option value="">Select a direction</option>
                      {optionsWithSaved(stageAssessment.directionOptions, [form.career_direction]).map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-learning-priority">What should your learning recommendations focus on?</label>
                    <select id="setup-learning-priority" aria-describedby="setup-learning-priority-help" value={Object.hasOwn(learningPriorities, form.learning_priority) ? form.learning_priority : "balanced"} onChange={(e) => updateField("learning_priority", e.target.value)}>
                      {Object.entries(learningPriorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <small id="setup-learning-priority-help">Career matches use your academic stage, subjects, interests, and skills. This choice prioritizes what you learn next.</small>
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-institution">Current institution</label>
                    <input
                      id="setup-institution"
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
                          aria-pressed={form.favorite_subjects.includes(subject)}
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
                          aria-pressed={form.weak_subjects.includes(subject)}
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
                      <label htmlFor="setup-goal">{stageAssessment.contextLabel}</label>
                      <select id="setup-goal" value={form.decision_context} onChange={(e) => updateField("decision_context", e.target.value)}>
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
                        aria-pressed={form.study_preference === option}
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
                      <label htmlFor="setup-study-hours">Weekly available study hours</label>
                      <input
                        id="setup-study-hours"
                        type="number"
                        min={0}
                        max={168}
                        step="any"
                        placeholder="e.g. 10"
                        value={form.weekly_study_hours}
                        onChange={(e) =>
                          updateField("weekly_study_hours", e.target.value)
                        }
                      />
                    </div>

                    <div className="setup-field">
                      <label htmlFor="setup-language">Preferred learning language</label>
                      <select
                        id="setup-language"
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
                      <label htmlFor="setup-timeline">Career goal timeline</label>
                      <select
                        id="setup-timeline"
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
                    <p>Learning focus: {learningPriorities[form.learning_priority] || learningPriorities.balanced}</p>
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
            </motion.fieldset>
          </AnimatePresence>

          <div className="setup-actions">
            <button
              type="button"
              className="back-btn"
              disabled={saving}
              onClick={step === 1 ? () => navigate(backPath) : goBack}
            >
              <FaArrowLeft />
              {step === 1 ? (origin === "dashboard" ? "Back to dashboard" : editingProfile ? "Back to profile" : "Back to welcome") : "Back"}
            </button>

            <div>
              <button type="button" className="skip-btn" onClick={handleSkip} disabled={saving}>
                Skip for now
              </button>

              {draftLoaded && (
                <button
                  type="button"
                  className="skip-btn"
                  disabled={saving}
                  onClick={handleClearDraft}
                >
                  Discard device draft
                </button>
              )}

              {step < 6 && !editingProfile ? (
                <button type="button" className="primary-action" onClick={goNext}>
                  Continue
                  <FaArrowRight />
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-action"
                  onClick={handleFindMatches}
                  disabled={saving}
                >
                  {saving ? "Saving…" : editingProfile ? "Save profile" : "Save profile and find matches"}
                  <FaArrowRight />
                </button>
              )}
            </div>
          </div>
        </motion.section>

      </main>

    </div>
  );
}

export default ProfileSetup;
