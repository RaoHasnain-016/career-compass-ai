import { useCallback, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase/firebase";
import { signOutInactiveSession, syncFirebaseUser } from "../services/authService";
import { INACTIVITY_TIMEOUT_MS, isSessionInactive, lastSessionActivity, recordSessionActivity } from "../services/sessionActivity.mjs";
import { PageLoading } from "./AppState";

function isGoogleUser(user) {
  return user?.providerData?.some((provider) => provider.providerId === "google.com");
}

export default function ProtectedRoute({ children }) {
  const location = useLocation();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [user, setUser] = useState(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  const expireSession = useCallback(() => {
    setSessionExpired(true);
    void signOutInactiveSession();
  }, []);

  useEffect(() => {
    let active = true;
    let authenticatedUser = null;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      setCheckingAuth(true);
      if (!currentUser && authenticatedUser && isSessionInactive(authenticatedUser)) {
        setSessionExpired(true);
        return;
      }
      authenticatedUser = currentUser;
      if (currentUser && isSessionInactive(currentUser)) {
        expireSession();
        return;
      }
      if (currentUser && lastSessionActivity(currentUser) === null) {
        recordSessionActivity(currentUser);
      }

      if (currentUser && !isGoogleUser(currentUser)) {
        try {
          await currentUser.reload();
        } catch (error) {
          console.error("Firebase reload failed:", error);
        }
      }

      if (!active) return;
      setUser(currentUser);
      setNeedsVerification(
        Boolean(
          currentUser &&
            !auth.currentUser?.emailVerified &&
            !isGoogleUser(auth.currentUser)
        )
      );

      if (
        currentUser &&
        (auth.currentUser?.emailVerified || isGoogleUser(auth.currentUser))
      ) {
        try {
          await syncFirebaseUser(auth.currentUser);
        } catch (error) {
          console.error("Backend sync failed:", error);
        }
      }

      if (active) setCheckingAuth(false);
    });

    return () => { active = false; unsubscribe(); };
  }, [expireSession]);

  useEffect(() => {
    if (checkingAuth || !user || needsVerification || sessionExpired) return undefined;
    let timer;
    let expired = false;

    function scheduleTimeout() {
      window.clearTimeout(timer);
      if (expired) return;
      const now = Date.now();
      const last = lastSessionActivity(user) ?? now;
      const remaining = INACTIVITY_TIMEOUT_MS - (now - last);
      if (remaining <= 0) {
        expired = true;
        expireSession();
      } else {
        timer = window.setTimeout(scheduleTimeout, remaining);
      }
    }

    function recordActivity() {
      if (expired) return;
      const now = Date.now();
      const last = lastSessionActivity(user);
      if (last === null || (now - last >= 1000 && now - last < INACTIVITY_TIMEOUT_MS)) {
        recordSessionActivity(user, now);
      }
      scheduleTimeout();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") scheduleTimeout();
    };

    const activityEvents = ["pointerdown", "keydown", "touchstart", "scroll"];
    activityEvents.forEach((eventName) =>
      window.addEventListener(eventName, recordActivity, { passive: true })
    );
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", scheduleTimeout);
    scheduleTimeout();

    return () => {
      window.clearTimeout(timer);
      activityEvents.forEach((eventName) =>
        window.removeEventListener(eventName, recordActivity)
      );
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", scheduleTimeout);
    };
  }, [checkingAuth, expireSession, needsVerification, sessionExpired, user]);

  if (sessionExpired) {
    return <Navigate to="/login" replace state={{ sessionExpired: true }} />;
  }

  if (checkingAuth) {
    return <PageLoading label="Checking your session…" />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (needsVerification) {
    return <Navigate to="/verify-email" replace state={{ from: location }} />;
  }

  return children;
}
