import { useCallback, useEffect, useState } from "react";
import AdminLayout from "../../layouts/AdminLayout";

export function useAdminData(load) {
  const [result, setResult] = useState({ loading: true, data: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setResult({ loading: true, data: null, error: "" });
    load().then(
      (data) => { if (active) setResult({ data, loading: false, error: "" }); },
      (error) => {
        if (active) setResult({
          data: null,
          loading: false,
          error: error?.status === 403 ? "This account does not have administrator access." : "Data could not be loaded.",
        });
      },
    );
    return () => { active = false; };
  }, [load, attempt]);
  return { ...result, refresh, setData: (update) => setResult((previous) => ({ ...previous, data: update(previous.data) })) };
}

export function AdminPage({ title, description, children }) {
  return (
    <AdminLayout>
      <header className="cc-page-header">
        <div><h1>{title}</h1><p>{description}</p></div>
      </header>
      {children}
    </AdminLayout>
  );
}

export function AdminDataState({ loading, error, refresh, empty, children }) {
  if (loading) return <p className="cc-status" role="status">Loading…</p>;
  if (error) return <div className="cc-card admin-load-error"><p role="alert">{error}</p><button className="cc-btn secondary" type="button" onClick={refresh}>Try again</button></div>;
  if (empty) return <p className="cc-status">{empty}</p>;
  return children;
}

export function AdminTable({ label, columns, children }) {
  return (
    <div className="cc-card admin-table-card">
      <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
        <table>
          <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminSearch({ id, label, value, onChange }) {
  return (
    <div className="admin-filter">
      <label htmlFor={id}>{label}</label>
      <input type="search" className="cc-input" id={id} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

export function includesSearch(query, ...fields) {
  return fields.some((field) => String(field ?? "").toLowerCase().includes(query.trim().toLowerCase()));
}
