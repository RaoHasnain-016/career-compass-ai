import { useEffect, useRef, useState } from "react";
import { careerIdOf } from "../services/careerEvidence.mjs";
import {
  getSavedCareers, getSavedDiscoveryOptions, removeDiscoveryOption, removeSavedCareer, saveCareer, saveDiscoveryOption,
} from "../services/savedCareerService";

const actionsByKind = {
  career: {
    id: careerIdOf, load: getSavedCareers, save: saveCareer, remove: removeSavedCareer, result: "saved_career",
  },
  discovery: {
    id: (item) => item?.id, load: getSavedDiscoveryOptions, save: saveDiscoveryOption,
    remove: removeDiscoveryOption, result: "saved_option",
  },
};

export default function useCareerShortlist(kind) {
  const actions = actionsByKind[kind];
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(new Set());
  const [notice, setNotice] = useState(null);
  const inFlight = useRef(new Set());

  useEffect(() => {
    let active = true;
    actions.load().then((rows) => { if (active) setItems(rows); })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [actions, attempt]);

  function retry() {
    setLoadError(false);
    setAttempt((previous) => previous + 1);
  }

  function isSaved(id) {
    return Boolean(items?.some((item) => actions.id(item) === id));
  }

  async function change(item, shouldSave) {
    const id = actions.id(item);
    if (!items || !id || inFlight.current.has(id)) return false;
    inFlight.current.add(id);
    setPending(new Set(inFlight.current));
    setNotice(null);
    const title = item.title || item.career?.title || "Option";
    try {
      const response = shouldSave ? await actions.save(id) : await actions.remove(id);
      setItems((previous) => {
        const remaining = previous.filter((entry) => actions.id(entry) !== id);
        return shouldSave ? [response?.[actions.result] || item, ...remaining] : remaining;
      });
      setNotice({ text: shouldSave ? `${title} saved to your shortlist.` : `${title} removed from your shortlist.` });
      return true;
    } catch (failure) {
      setNotice({ error: true, text: failure?.status === 404 && shouldSave
        ? "This option is no longer available to save."
        : "Your shortlist could not be updated. Try again." });
      return false;
    } finally {
      inFlight.current.delete(id);
      setPending(new Set(inFlight.current));
    }
  }

  return { items, loadError, retry, isSaved, pending, notice, change };
}
