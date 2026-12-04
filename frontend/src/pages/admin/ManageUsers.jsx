import { useState } from "react";
import { getFirebaseUser } from "../../services/api";
import { readAdminUsers, updateAdminUser } from "../../services/adminService";
import { AdminDataState, AdminPage, AdminSearch, AdminTable, includesSearch, useAdminData } from "./AdminData";

const roles = ["student", "admin"];
const statuses = ["active", "blocked", "disabled"];

function AccountSetting({ account, field, choices, onUpdate }) {
  const [value, setValue] = useState(account[field]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const yourAccount = account.firebase_uid === getFirebaseUser()?.uid;
  if (yourAccount || !choices.includes(account[field])) return account[field] || "Unspecified";

  async function submit(event) {
    event.preventDefault();
    if (account[field] === value || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateAdminUser(account.user_id, field, value);
      setFeedback({ text: "Saved" });
      onUpdate(account.user_id, field, updated[field]);
    } catch {
      setFeedback({ text: "Could not save. Try again.", error: true });
    } finally {
      setSaving(false);
    }
  }

  const label = `${field === "role" ? "Role" : "Status"} for ${account.full_name || account.email || "account"}`;
  return (
    <form className="admin-account-setting" onSubmit={submit}>
      <div>
        <select className="cc-select" aria-label={label} disabled={saving} value={value} onChange={(event) => {
          setValue(event.target.value);
          setFeedback(null);
        }}>
          {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
        </select>
        <button className="cc-btn secondary" type="submit" aria-label={`Save ${label}`} disabled={saving || value === account[field]}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </form>
  );
}

export default function ManageUsers() {
  const result = useAdminData(readAdminUsers);
  const [query, setQuery] = useState("");
  const accounts = result.data?.filter((item) => includesSearch(query, item.full_name, item.email)) || [];
  function setAccountField(userId, field, value) {
    result.setData((users) => users?.map((user) => user.user_id === userId ? { ...user, [field]: value } : user));
  }

  return (
    <AdminPage title="User accounts" description="Review account roles and statuses.">
      <AdminSearch id="user-filter" label="Search by name or email" value={query} onChange={setQuery} />
      <AdminDataState {...result} empty={!accounts.length && (query.trim() ? "No accounts match this search." : "There are no accounts to review.")}>
        <AdminTable label="User accounts" columns={["Name", "Email", "Role", "Status"]}>
          {accounts.map((account) => (
            <tr key={account.user_id}>
              <td>{account.full_name || "Unspecified"}</td>
              <td>{account.email || "Unspecified"}</td>
              <td><AccountSetting account={account} field="role" choices={roles} onUpdate={setAccountField} /></td>
              <td><AccountSetting account={account} field="status" choices={statuses} onUpdate={setAccountField} /></td>
            </tr>
          ))}
        </AdminTable>
      </AdminDataState>
    </AdminPage>
  );
}
