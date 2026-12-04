import { careerIdOf, careerLabels, matchScoreLabel } from "./careerEvidence.mjs";

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  }[character]));
}

export function downloadCareerReport({ profile, recommendations, selectedCareerId, name }) {
  const selected = selectedCareerId ? recommendations.find((item) => careerIdOf(item) === selectedCareerId) : null;
  const rows = recommendations.map((item, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(item.title)}</td><td>${escapeHtml(item.field)}</td><td>${escapeHtml(matchScoreLabel(item))}</td><td>${escapeHtml(item.improvement_advice || "Unavailable")}</td></tr>`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Career Compass Report</title><style>body{font-family:Arial,sans-serif;color:#172033;max-width:900px;margin:48px auto;line-height:1.55}h1{color:#7057e8}h2{margin-top:34px;color:#171a2b}.badge{display:inline-block;padding:7px 12px;border-radius:10px;background:#f8f9fc;font-weight:bold}table{width:100%;border-collapse:collapse}th,td{padding:12px;border-bottom:1px solid #e9eaf1;text-align:left;vertical-align:top}th{background:#f8f9fc}</style></head><body><h1>Career Compass AI</h1><p>Personalized Career Guidance Report</p><p><strong>Student</strong> ${escapeHtml(name || "Student")}<br><strong>Country</strong> ${escapeHtml(profile?.country || "Not added")}<br><strong>Academic level</strong> ${escapeHtml(profile?.academic_level || "Not added")}<br><strong>Report created</strong> ${new Date().toLocaleDateString()}</p><h2>Active Career</h2><p class="badge">${escapeHtml(selected?.title || (selectedCareerId ? "Active career is absent from these recommendations" : "No career selected"))}</p>${selected?.overview ? `<p>${escapeHtml(selected.overview)}</p>` : ""}<h2>Career Recommendations</h2><table><thead><tr><th>#</th><th>Career</th><th>Field</th><th>Match score</th><th>Next step</th></tr></thead><tbody>${rows}</tbody></table><h2>Skills recorded in your profile</h2><p>${escapeHtml(careerLabels(profile?.skills).join(", ") || "None recorded")}</p></body></html>`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "career-compass-report.html";
  link.click();
  URL.revokeObjectURL(url);
}
