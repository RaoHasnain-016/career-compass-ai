const covers = {
  "harvard-cs50p": ["python", "A laptop displaying an abstract code editor on a lavender desk"],
  "mdn-web-foundations": ["web-foundations", "A screen and layout pieces showing a web page structure"],
  "postgresql-sql-tutorial": ["sql", "Connected rows of glass blocks suggesting related data tables"],
  "openstax-statistics": ["statistics", "A set of colored pieces arranged in a statistical distribution"],
  "openstax-biology": ["biology", "A laboratory microscope and slides"],
  "openstax-accounting": ["accounting", "A ledger and calculator on a desk"],
  "openstax-management": ["management", "A team arranging work priorities with notebooks and cards"],
  "microsoft-excel-foundations": ["spreadsheets", "A spreadsheet grid and bar chart displayed on a laptop"],
  "w3c-accessible-web-design": ["accessibility", "High-contrast layout pieces and color samples beside a keyboard"],
  "career-compass-web-project": ["web-project", "A phone and laptop displaying matching page layouts"],
  "career-compass-budget-project": ["budget-project", "Coins, a calculator, and graph paper for a budget"],
  "harvard-cs50p-final-project": ["python-project", "A developer working through a programming project"],
  "harvard-cs50p-functions-lecture": ["python-video", "A compact recording setup for a programming lecture"],
  "harvard-cs50p-lecture-playlist": ["python-playlist", "Layered video panels with abstract programming lines"],
  "unc-study-skills": ["study-skills", "An open notebook with an analog study timer"],
  "national-careers-application-preparation": ["career-preparation", "A sunlit interview space with two chairs"],
  "ftc-online-security": ["online-safety", "A metal lock and security key beside a laptop"],
};

const subjects = [
  [/cyber|security|privacy|safe browsing/, "ftc-online-security"],
  [/biology|health|medical|chemistry|laboratory|life science/, "openstax-biology"],
  [/statistics|mathematics|probability/, "openstax-statistics"],
  [/data|database|\bsql\b|machine learning|artificial intelligence/, "postgresql-sql-tutorial"],
  [/accounting|finance|budget/, "openstax-accounting"],
  [/business|management|leadership|marketing/, "openstax-management"],
  [/spreadsheet|excel|digital skill/, "microsoft-excel-foundations"],
  [/design|accessibility|creative/, "w3c-accessible-web-design"],
  [/web|html|\bcss\b|javascript/, "mdn-web-foundations"],
  [/programming|python|software|coding/, "harvard-cs50p"],
  [/career|interview|résumé|resume|communication/, "national-careers-application-preparation"],
];

export function bundledLearningArtwork(item) {
  const topic = [item.category, item.title, ...(item.skills || [])].filter(Boolean).join(" ").toLowerCase();
  const id = Object.hasOwn(covers, item.id) ? item.id : subjects.find(([pattern]) => pattern.test(topic))?.[1] || "unc-study-skills";
  const [file, alt] = covers[id];
  const base = `${import.meta.env.BASE_URL}learning-artwork/${file}`;
  return { src: `${base}.webp`, srcSet: `${base}-small.webp 384w, ${base}.webp 896w`, alt };
}
