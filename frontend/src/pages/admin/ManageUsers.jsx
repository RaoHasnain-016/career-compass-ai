import { useEffect, useMemo, useState } from "react";
import { getFirebaseUser } from "../../services/api";
import { readAdminUsers, updateAdminUser } from "../../services/adminService";
import { AdminPage, AdminTable, AdminSearch, includesSearch } from "./AdminData";

const PAGE_SIZE = 100;
const roles = ["student", "admin"];
const statuses = ["active", "blocked", "disabled"];
const displayDate = (value) => value ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never signed in";

function DirectoryStat({ label, value, tone = "blue" }) {
  return <div className={`cc-card directory-stat ${tone}`}><span>{label}</span><strong>{Number(value || 0).toLocaleString()}</strong></div>;
}

function AccountSetting({ account, field, choices, onUpdate }) {
  const [value, setValue] = useState(account[field]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const yourAccount = account.firebase_uid === getFirebaseUser()?.uid;
  useEffect(() => setValue(account[field]), [account, field]);

  async function submit(event) {
    event.preventDefault();
    if (account[field] === value || saving) return;
    setSaving(true); setFeedback(null);
    try {
      const updated = await updateAdminUser(account.firebase_uid, field, value);
      setFeedback({ text: "Saved" });
      onUpdate(account.firebase_uid, field, updated[field]);
    } catch (error) {
      setValue(account[field]);
      setFeedback({ text: error?.message || "Could not save this change.", error: true });
    } finally { setSaving(false); }
  }

  if (yourAccount) return <span className="directory-self-badge">You · protected</span>;
  if (!account.email) return <span className="directory-muted" title="This app requires an email address to create a linked app account.">Email required for app access</span>;
  return <form className="directory-account-setting" onSubmit={submit}>
    <label className="visually-hidden" htmlFor={`${field}-${account.firebase_uid}`}>{field} for {account.email || account.full_name}</label>
    <select className="cc-select" id={`${field}-${account.firebase_uid}`} disabled={saving} value={value} onChange={(event) => { setValue(event.target.value); setFeedback(null); }}>
      {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
    </select>
    <button className="directory-save-button" type="submit" disabled={saving || value === account[field]}>{saving ? "…" : "Save"}</button>
    {feedback && <small role={feedback.error ? "alert" : "status"} className={feedback.error ? "directory-error" : "directory-success"}>{feedback.text}</small>}
  </form>;
}

function ProviderBadges({ providers = [] }) {
  if (!providers.length) return <span className="directory-muted">Unknown</span>;
  return <span className="directory-provider-list">{providers.map((provider) => <span className={`directory-provider provider-${provider.replace(/[^a-z0-9]/gi, "-")}`} key={provider}>{provider === "google.com" ? "Google" : provider === "password" ? "Email / password" : provider}</span>)}</span>;
}

export default function ManageUsers() {
  const [accounts, setAccounts] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [verificationFilter, setVerificationFilter] = useState("all");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    readAdminUsers({ limit: PAGE_SIZE }).then((page) => {
      if (!active) return;
      setAccounts(Array.isArray(page.users) ? page.users : []);
      setNextCursor(page.next_cursor || null);
      setLoading(false);
    }).catch((failure) => {
      if (!active) return;
      setError(failure?.status === 403 ? "This account does not have administrator access." : failure?.message || "Firebase users could not be loaded.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [attempt]);

  const filteredAccounts = useMemo(() => accounts.filter((account) => {
    const providerMatch = providerFilter === "all" || (providerFilter === "other"
      ? !account.auth_providers?.some((provider) => ["google.com", "password"].includes(provider))
      : account.auth_providers?.includes(providerFilter));
    return includesSearch(query, account.full_name, account.email, account.firebase_uid)
      && (roleFilter === "all" || account.role === roleFilter)
      && (statusFilter === "all" || account.status === statusFilter)
      && (verificationFilter === "all" || account.email_verified === (verificationFilter === "verified"))
      && providerMatch;
  }), [accounts, query, roleFilter, providerFilter, statusFilter, verificationFilter]);

  const counts = useMemo(() => ({
    google: accounts.filter((item) => item.auth_providers?.includes("google.com")).length,
    verified: accounts.filter((item) => item.email_verified).length,
    admins: accounts.filter((item) => item.role === "admin").length,
    synced: accounts.filter((item) => item.synced_to_app).length,
  }), [accounts]);

  async function loadNextPage() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true); setError("");
    try {
      const page = await readAdminUsers({ cursor: nextCursor, limit: PAGE_SIZE });
      setAccounts((current) => [...current, ...(page.users || [])]);
      setNextCursor(page.next_cursor || null);
    } catch (failure) { setError(failure?.message || "The next Firebase page could not be loaded."); }
    finally { setLoadingMore(false); }
  }

  function setAccountField(firebaseUid, field, value) {
    setAccounts((current) => current.map((account) => account.firebase_uid === firebaseUid
      ? { ...account, [field]: value, synced_to_app: true, ...(field === "status" ? { firebase_disabled: value !== "active" } : {}) }
      : account));
  }

  return <AdminPage title="Firebase user directory" description="Manage Firebase Authentication accounts alongside their Career Compass roles and access state.">
    <section className="directory-hero">
      <div><span className="admin-eyebrow">IDENTITY & ACCESS</span><h2>One directory for every Firebase user</h2><p>Accounts come directly from Firebase Authentication and are joined to app roles when available. Passwords and secret credentials are never displayed.</p></div>
      <div className="directory-hero-actions"><span className="directory-source-pill"><i /> Firebase Auth</span><button className="cc-btn secondary" type="button" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>{loading ? "Loading…" : "Reload directory"}</button></div>
    </section>

    <div className="directory-stat-grid">
      <DirectoryStat label="Firebase accounts loaded" value={accounts.length} />
      <DirectoryStat label="Google provider" value={counts.google} tone="violet" />
      <DirectoryStat label="Verified email" value={counts.verified} tone="green" />
      <DirectoryStat label="App administrators" value={counts.admins} tone="orange" />
      <DirectoryStat label="Synced to app database" value={counts.synced} tone="cyan" />
    </div>

    <section className="cc-card directory-browser" aria-labelledby="directory-heading">
      <div className="directory-browser-heading"><div><h2 id="directory-heading">Account directory</h2><p>{filteredAccounts.length.toLocaleString()} shown from {accounts.length.toLocaleString()} loaded accounts{nextCursor ? " · more Firebase pages available" : " · end of Firebase directory"}</p></div><span className="directory-page-indicator">Page size {PAGE_SIZE}</span></div>
      <div className="directory-filters">
        <AdminSearch id="firebase-user-search" label="Search loaded accounts" value={query} onChange={setQuery} />
        <label>Role<select className="cc-select" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="all">All roles</option><option value="admin">Admin</option><option value="student">Student</option></select></label>
        <label>Provider<select className="cc-select" value={providerFilter} onChange={(event) => setProviderFilter(event.target.value)}><option value="all">All providers</option><option value="google.com">Google</option><option value="password">Email/password</option><option value="other">Other / unknown</option></select></label>
        <label>Access<select className="cc-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All access</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
        <label>Email<select className="cc-select" value={verificationFilter} onChange={(event) => setVerificationFilter(event.target.value)}><option value="all">All verification</option><option value="verified">Verified</option><option value="unverified">Unverified</option></select></label>
      </div>

      {error && <div className="cc-card admin-load-error" role="alert"><p>{error}</p><button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>}
      {loading ? <p className="cc-status" role="status">Loading Firebase account directory…</p> : filteredAccounts.length ? <AdminTable label="Firebase Authentication users" columns={["Account", "Providers", "Email", "Firebase", "App role", "App access", "Last sign-in"]}>
        {filteredAccounts.map((account) => <tr key={account.firebase_uid}>
          <td><div className="directory-person">{account.photo_url ? <img src={account.photo_url} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="directory-avatar-fallback">{(account.full_name || account.email || "U").trim().slice(0, 1).toUpperCase()}</span>}<span><strong>{account.full_name || "Firebase user"}</strong><small>{account.synced_to_app ? "App profile linked" : "Firebase only · not synced"} · Joined {account.created_at ? new Date(account.created_at).toLocaleDateString() : "date unavailable"}</small></span></div></td>
          <td><ProviderBadges providers={account.auth_providers} /></td>
          <td><span className="directory-email">{account.email || "No email address"}</span><small className={`directory-verification ${account.email_verified ? "verified" : "unverified"}`}>{account.email_verified ? "Verified" : "Not verified"}</small></td>
          <td><span className={`directory-state ${account.firebase_disabled ? "disabled" : "enabled"}`}><i />{account.firebase_disabled ? "Disabled" : "Enabled"}</span></td>
          <td><AccountSetting account={account} field="role" choices={roles} onUpdate={setAccountField} /></td>
          <td><AccountSetting account={account} field="status" choices={statuses} onUpdate={setAccountField} /></td>
          <td className="directory-last-seen">{displayDate(account.last_sign_in_at)}</td>
        </tr>)}
      </AdminTable> : <div className="directory-empty"><strong>{accounts.length ? "No accounts match these filters" : "No Firebase users found"}</strong><p>{accounts.length ? "Clear or change a filter to see more accounts." : "Firebase Authentication returned an empty user directory."}</p></div>}

      {accounts.length > 0 && <div className="directory-footer"><span>Search and filters apply to the pages loaded so far. Load more to include the rest of the Firebase directory.</span>{nextCursor && <button className="cc-btn" type="button" disabled={loadingMore} onClick={loadNextPage}>{loadingMore ? "Loading next page…" : `Load next ${PAGE_SIZE} Firebase users`}</button>}</div>}
    </section>
  </AdminPage>;
}
