import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getCurrentBackendUser } from "../services/authService";
import { PageLoading } from "./AppState";

export default function AdminRoute({ children }) {
  const [allowed, setAllowed] = useState(null);

  useEffect(() => {
    let active = true;
    getCurrentBackendUser()
      .then((user) => active && setAllowed(user?.role?.toLowerCase() === "admin" && user?.status?.toLowerCase() === "active"))
      .catch(() => active && setAllowed(false));
    return () => { active = false; };
  }, []);

  if (allowed === null) return <PageLoading label="Checking administrator access…" />;
  return allowed ? children : <Navigate to="/dashboard" replace />;
}
