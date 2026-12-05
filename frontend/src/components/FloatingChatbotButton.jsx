import { Link, useLocation } from "react-router-dom";
import { FaRobot } from "react-icons/fa";
import "../styles/floating-chatbot.css";

function FloatingChatbotButton() {
  const location = useLocation();

  if (location.pathname === "/" || location.pathname === "/chatbot") {
    return null;
  }

  return (
    <div className="floating-chatbot-wrapper">
      <Link to="/chatbot" className="floating-chatbot-btn" aria-label="Open AI Career Assistant">
        <FaRobot aria-hidden="true" />
      </Link>
    </div>
  );
}

export default FloatingChatbotButton;
