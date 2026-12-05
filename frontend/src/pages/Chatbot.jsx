import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  FaBolt,
  FaBookOpen,
  FaBrain,
  FaCheckCircle,
  FaClock,
  FaComment,
  FaCopy,
  FaHistory,
  FaLightbulb,
  FaPaperPlane,
  FaPlayCircle,
  FaPlus,
  FaRedo,
  FaRobot,
  FaUserCircle,
} from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { auth } from "../firebase/firebase";
import StudentUpdateLink from "../components/StudentUpdateLink";
import { formatUpdateDate } from "../components/NotificationItems";
import { askChatbot, getChatState } from "../services/chatbotService";
import "../styles/chatbot-page.css";

const suggestedQuestions = [
  {
    label: "Weekly learning plan",
    text: "Create a weekly learning plan.",
    icon: <FaPlayCircle />,
  },
  {
    label: "Next lesson",
    text: "Suggest my next available lesson.",
    icon: <FaBookOpen />,
  },
  {
    label: "Why this career?",
    text: "Why was this career recommended to me?",
    icon: <FaLightbulb />,
  },
  {
    label: "Skills first",
    text: "What skills should I improve first?",
    icon: <FaBolt />,
  },
  {
    label: "Analyze skill gaps",
    text: "Analyze my current skill gaps.",
    icon: <FaBolt />,
  },
  {
    label: "Roadmap",
    text: "Explain the roadmap for my top recommendation.",
    icon: <FaCheckCircle />,
  },
  {
    label: "Resources",
    text: "Suggest free resources for my missing skills.",
    icon: <FaLightbulb />,
  },
  {
    label: "Video lessons",
    text: "Show video lessons for my missing skills.",
    icon: <FaPlayCircle />,
  },
  {
    label: "Articles",
    text: "Suggest free articles for my missing skills.",
    icon: <FaLightbulb />,
  },
  {
    label: "Study options",
    text: "Which study options match my goals?",
    icon: <FaBrain />,
  },
  {
    label: "Career plan",
    text: "Help me build a career development plan.",
    icon: <FaComment />,
  },
  {
    label: "Career readiness",
    text: "How can I improve my career readiness?",
    icon: <FaCheckCircle />,
  },
  {
    label: "Study routine",
    text: "How can I build a better study routine this week?",
    icon: <FaClock />,
  },
];

const careerPrompts = [
  { label: "Best options", text: "Which careers best match my profile?" },
  { label: "Compare my matches", text: "Compare my top careers." },
  { label: "First step", text: "What should I do first?" },
];

const replyModeLabels = {
  casual_chat: "Conversation",
  profile_analysis: "Profile analysis",
  general_guidance: "Quick answer",
  knowledge_base: "Knowledge base",
  local_llm: "AI model reply",
  conversation_pilot: "Conversational pilot",
  knowledge_fallback: "Saved guidance",
  profile_guidance: "Career Compass guidance",
  official_sources: "Official-source lookup",
  career_llm: "Career model with pathway evidence",
  bedrock_career_llm: "AWS Bedrock · GPT-OSS 20B",
  career_guidance: "Pathway-based guidance",
  learning_guidance: "Learning catalog guidance",
};

const messageVariants = {
  hidden: { opacity: 0, y: 14, scale: 0.98 },
  visible: { opacity: 1, y: 0, scale: 1 },
};

function historyToMessages(history) {
  return history.flatMap((item) => [
    {
      role: "user",
      text: item.question,
      id: `${item.message_id}-q`,
      createdAt: item.created_at,
    },
    {
      role: "assistant",
      text: item.response,
      id: `${item.message_id}-a`,
      createdAt: item.created_at,
      ...replyEvidence(item),
    },
  ]);
}

function replyEvidence(reply) {
  return {
    replyMode: reply?.reply_mode || reply?.answer_mode,
    sources: Array.isArray(reply?.sources) ? reply.sources : [],
    sourceTopic: reply?.source_topic,
    sourceStatus: reply?.source_status,
    sourcesCheckedAt: reply?.sources_checked_at,
  };
}

function PathwayEvidence({ items }) {
  return (
    <details className="chat-pathway-evidence">
      <summary>Recommendation evidence</summary>
      <ul className="chat-pathway-list">
        {items.map((item) => (
          <li key={item.id || item.title}>
            <div className="chat-pathway-header">
              <strong dir="auto">{item.title}</strong>
              {Number.isFinite(item.match_score) && (
                <span>{Math.round(item.match_score)}/100 model fit</span>
              )}
            </div>
            {item.route_type && <p className="chat-pathway-type" dir="auto">{item.route_type}</p>}
            {item.why && <p dir="auto">{item.why}</p>}
            {item.education_requirement && <p dir="auto">{item.education_requirement}</p>}
            {Array.isArray(item.considerations) && item.considerations.map((note) => (
              <p key={note} dir="auto">{note}</p>
            ))}
            {Array.isArray(item.next_steps) && item.next_steps.length > 0 && (
              <p dir="auto"><strong>First step</strong> {item.next_steps[0]}</p>
            )}
            <StudentUpdateLink url={item.url}>{item.source || "View source"}</StudentUpdateLink>
          </li>
        ))}
      </ul>
    </details>
  );
}

function formatTime(value) {
  if (!value) return "";

  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function cleanMarkdownMarker(text) {
  return text.replace(/^\*\*/, "").replace(/\*\*$/, "").replace(/:$/, "").trim();
}

function isHeading(line) {
  return (
    /^\*\*[^*]+\*\*$/.test(line) ||
    /^[A-Z][A-Za-z0-9 /&-]{2,32}:$/.test(line)
  );
}

function isBullet(line) {
  return /^[-*]\s+/.test(line);
}

function isNumbered(line) {
  return /^\d+\.\s+/.test(line);
}

const workspaceDestination = String.raw`(?:\/learning-plan|\/learning\/item\/[a-zA-Z0-9_-]{1,100}(?:\?lesson=[a-zA-Z0-9_-]{1,120})?)`;
const workspaceMarkdown = new RegExp(String.raw`^\[([^\]\n]+)\]\((${workspaceDestination})\)$`);
const inlineMarkdown = new RegExp(String.raw`(\[[^\]\n]+\]\(${workspaceDestination}\)|\*\*[^*]+\*\*|\x60[^\x60]+\x60|https?:\/\/[^\s)]+)`, "g");

function renderInline(text) {
  const parts = String(text).split(inlineMarkdown);

  return parts.map((part, index) => {
    if (!part) return null;

    const workspaceLink = part.match(workspaceMarkdown);
    if (workspaceLink) return <Link key={index} to={workspaceLink[2]}>{workspaceLink[1]}</Link>;

    if (/^\*\*[^*]+\*\*$/.test(part)) {
      return <strong key={`${part}-${index}`}>{cleanMarkdownMarker(part)}</strong>;
    }
    if (/^`[^`]+`$/.test(part)) {
      return <code key={index} dir="ltr">{part.slice(1, -1)}</code>;
    }

    if (/^https?:\/\//.test(part)) {
      return (
        <a key={`${part}-${index}`} href={part} target="_blank" rel="noreferrer" dir="ltr">
          {part}
        </a>
      );
    }

    return <span key={`${part}-${index}`}>{part}</span>;
  });
}

function renderMessageContent(text) {
  const fence = "```";
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n");

  if (!lines.length) {
    return <p>I could not generate a response.</p>;
  }

  const content = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }
    if (line.startsWith(fence)) {
      const lineNumber = index;
      const code = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith(fence)) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      content.push(<pre key={`code-${lineNumber}`} dir="ltr" tabIndex={0}><code>{code.join("\n")}</code></pre>);
      continue;
    }

    if (isHeading(line)) {
      content.push(
        <h3 key={`heading-${index}`} dir="auto">{cleanMarkdownMarker(line)}</h3>
      );
      index += 1;
      continue;
    }

    if (isBullet(line)) {
      const items = [];

      while (index < lines.length && isBullet(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*]\s+/, ""));
        index += 1;
      }

      content.push(
        <ul key={`list-${index}`} dir="auto">
          {items.map((item, itemIndex) => (
            <li key={`${item}-${itemIndex}`}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (isNumbered(line)) {
      const items = [];

      while (index < lines.length && isNumbered(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+\.\s+/, ""));
        index += 1;
      }

      content.push(
        <ol key={`steps-${index}`} dir="auto">
          {items.map((item, itemIndex) => (
            <li key={`${item}-${itemIndex}`}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    const paragraphLines = [];

    while (
      index < lines.length &&
      lines[index].trim() &&
      !lines[index].trim().startsWith(fence) &&
      !isHeading(lines[index].trim()) &&
      !isBullet(lines[index].trim()) &&
      !isNumbered(lines[index].trim())
    ) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }

    content.push(
      <p key={`paragraph-${index}`} dir="auto">
        {paragraphLines.map((paragraphLine, lineIndex) => (
          <span key={`${paragraphLine}-${lineIndex}`}>
            {renderInline(paragraphLine)}
            {lineIndex < paragraphLines.length - 1 && <br />}
          </span>
        ))}
      </p>
    );
  }

  return content;
}

export default function Chatbot() {
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const careerId = location.state?.careerId || "";
  const careerTitle = location.state?.careerTitle || "";
  const prompt = typeof location.state?.prompt === "string" ? location.state.prompt : "";
  const requestedCourse = location.state?.learningCourseId;
  const requestedLesson = location.state?.learningLessonId;
  const requestedOpportunity = location.state?.educationOpportunityId;
  const [learningCourseId, setLearningCourseId] = useState(requestedCourse || "");
  const [learningLessonId, setLearningLessonId] = useState(requestedLesson || "");
  const [educationOpportunityId, setEducationOpportunityId] = useState(requestedOpportunity || "");
  const historyRef = useRef(null);
  const inputRef = useRef(null);
  const followLatest = useRef(true);
  const sendingRef = useRef(false);
  const latestMessageId = useRef("");
  const conversationBoundary = useRef(null);
  const firstName = auth.currentUser?.displayName?.trim().split(/\s+/)[0];

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState(prompt);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [pilotAvailable, setPilotAvailable] = useState(false);
  const [usePilot, setUsePilot] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (prompt) setInput(prompt);
    setLearningCourseId(requestedCourse || "");
    setLearningLessonId(requestedLesson || "");
    setEducationOpportunityId(requestedOpportunity || "");
  }, [prompt, requestedCourse, requestedLesson, requestedOpportunity]);

  useEffect(() => {
    let active = true;

    async function loadHistory() {
      try {
        const chat = await getChatState(40);
        if (active) {
          setPilotAvailable(chat.pilotAvailable);
          setMessages(historyToMessages(chat.history));
          latestMessageId.current = chat.history.at(-1)?.message_id || "";
        }
      } catch (error) {
        if (active) setHistoryError(error.message || "Recent messages could not be loaded.");
      } finally {
        if (active) setLoadingHistory(false);
      }
    }

    loadHistory();

    return () => {
      active = false;
    };
  }, [historyAttempt]);

  useLayoutEffect(() => {
    const history = historyRef.current;
    if (history && followLatest.current) {
      history.scrollTop = history.scrollHeight;
    }
  }, [loadingHistory, messages, sending]);

  useEffect(() => {
    const history = historyRef.current;
    if (!history || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (followLatest.current) history.scrollTop = history.scrollHeight;
    });
    observer.observe(history);
    return () => observer.disconnect();
  }, []);

  const restartHistory = () => {
    if (sendingRef.current) return;
    setHistoryError("");
    setLoadingHistory(true);
    setHistoryAttempt((value) => value + 1);
  };

  const startNewChat = () => {
    if (sendingRef.current || loadingHistory || (historyError && !latestMessageId.current)) return;
    conversationBoundary.current = latestMessageId.current;
    setMessages([]);
    setFailedAttempt(null);
    setCopyStatus("");
    setInput("");
    setLearningCourseId("");
    setLearningLessonId("");
    setEducationOpportunityId("");
    setHistoryError("");
    inputRef.current?.focus();
  };

  const copyReply = async (message) => {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopyStatus("Reply copied.");
    } catch {
      setCopyStatus("Could not copy this reply. You can select the text to copy it.");
    }
  };

  const sendMessage = async (text = input, replacingId) => {
    const trimmed = text.trim();
    if (!trimmed || sendingRef.current || loadingHistory) return;

    const startedAt = performance.now();
    const userMessage = {
      role: "user",
      text: trimmed,
      id: `user-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };

    followLatest.current = true;
    sendingRef.current = true;
    setFailedAttempt(null);
    setCopyStatus("");
    setMessages((prev) => [...prev.filter((message) => message.id !== replacingId), userMessage]);
    if (!replacingId) setInput("");
    setSending(true);

    try {
      const response = await askChatbot(trimmed, {
        careerId,
        learningCourseId,
        learningLessonId,
        educationOpportunityId,
        pilot: pilotAvailable && usePilot,
        contextAfterId: conversationBoundary.current,
        includePriorContext: !(conversationBoundary.current === "" && !latestMessageId.current),
      });
      const responseText = response?.response || response?.message;
      if (!responseText?.trim()) throw new Error("The assistant returned an empty reply.");
      latestMessageId.current = response?.message_id || latestMessageId.current;
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: responseText,
          id: response?.message_id || `assistant-${Date.now()}`,
          createdAt: new Date().toISOString(),
          ...replyEvidence(response),
          responseTime: `${Math.max(
            1,
            Math.round((performance.now() - startedAt) / 1000)
          )}s`,
        },
      ]);
    } catch (error) {
      setFailedAttempt({
        id: userMessage.id,
        text: trimmed,
        error: error.message || "The assistant could not reply. Please try again.",
      });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  return (
    <StudentLayout className="chatbot-page">
      <header className="chat-hero">
        <motion.div
          className="chat-bot-mark"
          initial={reduceMotion ? false : { rotate: -8, scale: 0.92 }}
          animate={{ rotate: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 180, damping: 14 }}
        >
          <FaRobot />
          <span></span>
        </motion.div>

        <div className="chat-hero-copy">
          <h1>AI Career Assistant</h1>
          <p>
            {careerTitle
              ? `Focused on ${careerTitle} with your roadmap context.`
              : educationOpportunityId
                ? "Ask about the source, eligibility, or deadline for this opportunity."
                : learningLessonId
                  ? "Ask about this lesson using its published guide."
                  : learningCourseId
                ? "Ask about this course, its lessons, or what to study next."
                : "Ask a question, plan your studies, or compare career pathways in English, Urdu, or Roman Urdu."}
          </p>
        </div>

        <div className="chat-hero-actions">
          <button
            type="button"
            className="chat-history-link"
            onClick={startNewChat}
            disabled={loadingHistory || sending || Boolean(historyError && !latestMessageId.current)}
          >
            <FaPlus /> New chat
          </button>
          <Link className="chat-history-link" to="/chat-history">
            <FaHistory />
            History
          </Link>
        </div>
      </header>

      <div className="chat-layout">
        <section className="chat-panel">
          <div
            className="chat-history"
            ref={historyRef}
            role="region"
            aria-label="Chat messages"
            tabIndex={0}
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              followLatest.current = scrollHeight - scrollTop - clientHeight <= 32;
            }}
          >
            {loadingHistory && (
              <div className="chat-system-note">
                <FaClock />
                Loading recent messages…
              </div>
            )}
            {historyError && (
              <div className="chat-system-note" role="alert">
                {historyError}
                <button type="button" className="chat-inline-action" onClick={restartHistory} disabled={sending}>Try again</button>
              </div>
            )}
            {!loadingHistory && messages.length === 0 && (
              <div className="chat-welcome">
                <h2>{firstName ? `Hi, ${firstName}` : "What would you like to explore?"}</h2>
                <p>Ask me to compare your options, explain a career match, or plan what to learn next.</p>
              </div>
            )}

            <AnimatePresence initial={false}>
              {messages.map((message) => (
                <motion.div
                  key={message.id}
                  className={`chat-message ${
                    message.role === "user" ? "user" : "assistant"
                  }`}
                  variants={messageVariants}
                  initial={reduceMotion ? false : "hidden"}
                  animate="visible"
                  exit={reduceMotion ? undefined : "hidden"}
                  transition={{ duration: reduceMotion ? 0 : 0.2 }}
                >
                  <span className="chat-avatar">
                    {message.role === "user" ? <FaUserCircle /> : <FaRobot />}
                  </span>

                  <div className="chat-bubble">
                    <div className="chat-meta">
                      <strong>
                        {message.role === "user" ? "You" : "Career Compass AI"}
                      </strong>
                      <small>
                        {message.responseTime || formatTime(message.createdAt)}
                      </small>
                    </div>
                    {message.role === "assistant" && (
                      <button type="button" className="chat-inline-action" onClick={() => copyReply(message)}>
                        <FaCopy /> Copy reply
                      </button>
                    )}

                    <div className="chat-content" dir="auto">
                      {renderMessageContent(message.text)}
                    </div>
                    {(message.replyMode || message.sources?.length > 0) && (
                      <div className="chat-evidence">
                        {replyModeLabels[message.replyMode] && (
                          <p className="chat-evidence-mode">{replyModeLabels[message.replyMode]}</p>
                        )}
                        {message.sourceStatus === "stale" && <p>Some sources are showing their previous check.</p>}
                        {message.sourcesCheckedAt && <p>Sources checked {formatUpdateDate(message.sourcesCheckedAt)}</p>}
                        {message.sourceTopic === "career_recommendations" && message.sources.length > 0 && (
                          <PathwayEvidence items={message.sources} />
                        )}
                        {message.sourceTopic !== "career_recommendations" && !!message.sources?.length && (
                          <ul className="chat-source-list">
                            {message.sources.map((source) => (
                              <li key={`${source.url}-${source.title}`}>
                                <StudentUpdateLink url={source.url}>{source.title}</StudentUpdateLink>
                                <span>{source.source}{source.published_at && ` · ${formatUpdateDate(source.published_at)}`}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
            {copyStatus && <p className="chat-copy-status" role="status">{copyStatus}</p>}
            {failedAttempt && (
              <div className="chat-system-note chat-send-error" role="alert">
                <span>{failedAttempt.error}</span>
                <button type="button" className="chat-inline-action" onClick={() => sendMessage(failedAttempt.text, failedAttempt.id)}>
                  <FaRedo /> Retry message
                </button>
              </div>
            )}

            {sending && (
              <motion.div
                className="chat-message assistant"
                initial={reduceMotion ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <span className="chat-avatar">
                  <FaRobot />
                </span>
                <div className="chat-bubble typing-bubble">
                  <div className="chat-meta">
                    <strong>Career Compass AI</strong>
                    <small>replying</small>
                  </div>
                  <div className="typing-dots" role="status" aria-label="Assistant is preparing a reply">
                    <span></span>
                    <span></span>
                    <span></span>
                  </div>
                </div>
              </motion.div>
            )}
          </div>

          <form
            className="chat-input-row"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
          >
            <div className="chat-prompt-row" role="group" aria-label="Career recommendation prompts">
              {careerPrompts.map((prompt) => (
                <button
                  key={prompt.label}
                  type="button"
                  onClick={() => sendMessage(prompt.text)}
                  disabled={loadingHistory || sending}
                >
                  {prompt.label}
                </button>
              ))}
            </div>
            {pilotAvailable && (
              <label className="chat-pilot-option">
                <input
                  type="checkbox"
                  checked={usePilot}
                  disabled={sending}
                  onChange={(event) => setUsePilot(event.target.checked)}
                />
                Try the conversational pilot
              </label>
            )}
            <textarea
              ref={inputRef}
              dir="auto"
              aria-label="Your message"
              enterKeyHint="send"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask a question or explore your next step…"
              maxLength={usePilot ? 1600 : undefined}
              rows={1}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.nativeEvent.keyCode !== 229
                ) {
                  event.preventDefault();
                  sendMessage();
                }
              }}
            />
            <button type="submit" disabled={loadingHistory || sending || !input.trim()} aria-label="Send message">
              <FaPaperPlane />
            </button>
          </form>
        </section>

        <aside className="chat-suggestions">
          <div className="chat-side-section">
            <h2>More questions</h2>
            <div className="suggestion-list">
              {suggestedQuestions.map((question) => (
                <button
                  key={question.text}
                  type="button"
                  onClick={() => sendMessage(question.text)}
                  disabled={loadingHistory || sending}
                >
                  <span>{question.icon}</span>
                  <div>
                    <strong>{question.label}</strong>
                    <small>{question.text}</small>
                  </div>
                </button>
              ))}
            </div>
          </div>

        </aside>
      </div>
    </StudentLayout>
  );
}
