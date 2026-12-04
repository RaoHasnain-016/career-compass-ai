import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaComments, FaCopy, FaRobot } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { getChatHistory } from "../services/chatbotService";
import "../styles/chatbot-page.css";

export default function ChatHistory() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  const [copyStatus, setCopyStatus] = useState("");

  useEffect(() => {
    let active = true;

    async function loadHistory() {
      try {
        setLoading(true);
        setError("");
        const data = await getChatHistory();
        if (active) setHistory(data.slice().reverse());
      } catch (error) {
        if (active) setError(error.message || "Chat history could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadHistory();

    return () => {
      active = false;
    };
  }, [attempt]);

  if (loading) {
    return (
      <StudentLayout className="chat-history-page">
        <div className="cc-loading">
          <div className="cc-loader">
            <FaComments />
          </div>
          <h2>Loading chat history…</h2>
        </div>
      </StudentLayout>
    );
  }

  const query = search.trim().toLocaleLowerCase();
  const shown = query
    ? history.filter((item) => [item.question, item.response].some((text) => text?.toLocaleLowerCase().includes(query)))
    : history;

  const copyReply = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Reply copied.");
    } catch {
      setCopyStatus("Could not copy this reply. You can select the text to copy it.");
    }
  };

  return (
    <StudentLayout className="chat-history-page">
      <header className="cc-page-header">
        <div>
          <h1>Chat History</h1>
          <p>Find the questions you asked and the replies you received.</p>
        </div>
        <Link className="cc-btn" to="/chatbot">
          Open career chat
        </Link>
      </header>

      {error ? (
        <div className="cc-error" role="alert">
          <p>{error}</p>
          <button className="cc-btn secondary" type="button" onClick={() => {
            setLoading(true);
            setAttempt((value) => value + 1);
          }}>Retry history</button>
        </div>
      ) : history.length === 0 ? (
        <div className="cc-empty">
          <FaRobot />
          <h2>No chat history yet</h2>
          <p>Your replies will appear here after your first question.</p>
          <Link className="cc-btn" to="/chatbot">Ask a question</Link>
        </div>
      ) : (
        <>
          <label className="chat-history-search">
            <span>Search saved messages</span>
            <input type="search" value={search} onChange={(event) => {
              setSearch(event.target.value);
              setVisibleCount(20);
            }} />
          </label>
          {copyStatus && <p className="chat-copy-status" role="status">{copyStatus}</p>}
          {shown.length ? (
            <div className="chat-history-list">
              {shown.slice(0, visibleCount).map((item) => (
                <article className="cc-card chat-history-entry" key={item.message_id}>
                  {item.created_at && (
                    <time dateTime={item.created_at}>
                      {new Date(item.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                    </time>
                  )}
                  <h2 dir="auto">{item.question}</h2>
                  <p dir="auto">{item.response}</p>
                  <button className="chat-inline-action" type="button" onClick={() => copyReply(item.response)}>
                    <FaCopy /> Copy reply
                  </button>
                </article>
              ))}
              {shown.length > visibleCount && (
                <button type="button" className="cc-btn secondary" onClick={() => setVisibleCount((count) => count + 20)}>
                  Show more messages
                </button>
              )}
            </div>
          ) : <p role="status">No saved messages match your search.</p>}
        </>
      )}
    </StudentLayout>
  );
}
