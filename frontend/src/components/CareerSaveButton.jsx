import { FaBookmark, FaRegBookmark } from "react-icons/fa";
import "../styles/career-shortlist.css";

export function ShortlistNotice({ shortlist, label = "Your shortlist" }) {
  const { loadError, notice, retry } = shortlist;
  return <>
    {loadError && <div className="shortlist-feedback" role="alert">
      <p>{label} could not be loaded.</p><button type="button" className="cc-btn secondary" onClick={retry}>Try again</button>
    </div>}
    {notice && <p className="shortlist-feedback" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
  </>;
}

export default function CareerSaveButton({ id, item, title, shortlist, pathway = false, disabled = false, className = "cc-btn secondary", onSavedChange }) {
  const saved = shortlist.isSaved(id);
  const pending = shortlist.pending.has(id);
  const label = pathway ? "Save pathway" : "Save career";
  async function toggle() {
    if (await shortlist.change(item, !saved)) onSavedChange?.();
  }
  return (
    <button type="button" className={`${className} career-save-button`} aria-label={`Save ${title}`}
      aria-pressed={saved} disabled={disabled || shortlist.items === null || pending}
      onClick={toggle}>
      {saved ? <FaBookmark aria-hidden="true" /> : <FaRegBookmark aria-hidden="true" />}
      {pending ? (saved ? "Removing…" : "Saving…") : saved ? "Saved" : label}
    </button>
  );
}
