import { useEffect, useState } from "react";
import { get, post } from "../../services/api";
import { AdminDataState, AdminPage, AdminTable } from "./AdminData";

const channelLabels = { in_app: "In-app", email: "Email", push: "Browser push" };
const statuses = {
  created: "Created", queued: "Queued", processing: "Processing", sent: "Sent to provider",
  delivered: "Delivery confirmed", read: "Read", permanently_failed: "Permanently failed",
  retry_scheduled: "Retry scheduled", cancelled: "Cancelled",
};
const pageSize = 25;

function date(value) {
  return value ? <time dateTime={value}>{new Date(value).toLocaleString()}</time> : "—";
}

function AttemptHistory({ deliveryId }) {
  const [items, setItems] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    setLoading(true);
    setError(false);
    try {
      const result = await get(`/admin/notification-delivery/${encodeURIComponent(deliveryId)}/attempts`);
      setItems(result.items || []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return <details className="delivery-attempts" onToggle={(event) => {
    if (event.currentTarget.open && !items && !loading && !error) void load();
  }}>
    <summary>Attempt history</summary>
    {loading && <p role="status">Loading attempts…</p>}
    {error && <button type="button" className="cc-btn secondary" onClick={() => { void load(); }}>Reload attempts</button>}
    {items?.length === 0 && <p>No attempts recorded.</p>}
    {items?.length > 0 && <ol>{items.map((item) => <li key={item.number}>
      {statuses[item.result] || item.result || "Processing"} · {date(item.started_at)}
      {item.provider_status && <p>{item.provider_status}</p>}
    </li>)}</ol>}
  </details>;
}

export default function NotificationDelivery() {
  const [result, setResult] = useState({ loading: true, data: null, error: "" });
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  const refresh = () => setAttempt((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    setResult({ loading: true, data: null, error: "" });
    get(`/admin/notification-delivery?offset=${offset}&limit=${pageSize}`, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ data, loading: false, error: "" }); },
      () => { if (!controller.signal.aborted) setResult({ data: null, loading: false, error: "Delivery activity could not be loaded." }); },
    );
    return () => controller.abort();
  }, [offset, attempt]);

  async function retry(item) {
    setBusy(item.delivery_id);
    setNotice(null);
    try {
      await post(`/admin/notification-delivery/${encodeURIComponent(item.delivery_id)}/retry`);
      setNotice({ text: "Retry queued." });
      refresh();
    } catch (failure) {
      setNotice({ error: true, text: failure.message || "Retry could not be queued." });
    } finally {
      setBusy("");
    }
  }

  const data = result.data;
  return <AdminPage title="Notification delivery" description="Review queued updates, delivery attempts, and confirmed outcomes.">
    {notice && <p className="cc-status" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    <AdminDataState {...result} refresh={refresh}>
      {data && <>
        <section className="cc-card delivery-summary" aria-labelledby="delivery-summary-title">
          <h2 id="delivery-summary-title">Delivery activity</h2>
          <dl className="admin-metrics">
            {["queued", "processing", "retry_scheduled", "sent", "delivered", "read", "permanently_failed", "cancelled"].map((status) =>
              <div key={status}><dt>{statuses[status]}</dt><dd>{data.counts?.[status] ?? 0}</dd></div>)}
          </dl>
          <p className="cc-status">{Object.entries(channelLabels).map(([key, label]) => `${label} ${data.channels?.[key] ? "available" : "unavailable"}`).join(" · ")}</p>
          <button type="button" className="cc-btn secondary" onClick={refresh}>Refresh delivery activity</button>
        </section>
        {data.items?.length ? <AdminTable label="Notification delivery log" columns={["Event", "Channel and status", "Attempts", "Delivery confirmation", "Actions"]}>
          {data.items.map((item) => <tr key={item.delivery_id}>
            <td><strong>{item.title}</strong><p>{item.event_type} · {date(item.created_at)}</p><code className="delivery-event-id">{item.event_id}</code></td>
            <td>{channelLabels[item.channel] || item.channel}<p>{statuses[item.status] || item.status}</p>
              {item.provider_status && <p>{item.provider_status}</p>}</td>
            <td><strong>{item.attempt_count}</strong><p>Last {date(item.last_attempt_at)}</p>
              {item.next_attempt_at && <p>Next {date(item.next_attempt_at)}</p>}</td>
            <td>{date(item.delivered_at)}</td>
            <td>{item.attempt_count > 0 && <AttemptHistory deliveryId={item.delivery_id} />}
              {item.can_retry && <button type="button" className="cc-btn secondary" disabled={Boolean(busy)}
                aria-label={`Retry delivery for ${item.title}`} onClick={() => { void retry(item); }}>Retry</button>}</td>
          </tr>)}
        </AdminTable> : <p className="cc-status">No notification delivery activity has been recorded.</p>}
        {(offset > 0 || offset + pageSize < data.total) && <nav className="cc-actions" aria-label="Delivery log pages">
          <button type="button" className="cc-btn secondary" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</button>
          <button type="button" className="cc-btn secondary" disabled={offset + pageSize >= data.total} onClick={() => setOffset(offset + pageSize)}>Next</button>
        </nav>}
      </>}
    </AdminDataState>
  </AdminPage>;
}
