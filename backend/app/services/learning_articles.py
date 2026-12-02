"""Publisher learning articles for topics that may not yet have database resources."""

from app.services.resource_service import normalize_text


ARTICLES = (
    (("programming", "python", "computer science"), "Python basics", "Python Software Foundation",
     "https://docs.python.org/3/tutorial/introduction.html",
     "Try short examples with numbers, strings and lists."),
    (("web development", "html", "css"), "Build your first website", "MDN Web Docs",
     "https://developer.mozilla.org/en-US/docs/Learn_web_development/Getting_started/Your_first_website",
     "Plan and build a small website using HTML, CSS and JavaScript."),
    (("sql", "database", "databases"), "Introduction to the SQL language", "PostgreSQL",
     "https://www.postgresql.org/docs/current/tutorial-sql.html",
     "Follow examples for tables, queries, joins and aggregate functions."),
    (("version control", "git", "github"), "An introduction to version control", "Pro Git",
     "https://git-scm.com/book/en/v2/Getting-Started-About-Version-Control",
     "Learn why project history and collaboration matter before using Git."),
    (("statistics", "probability", "data analysis", "numeracy"), "Getting started with statistics", "OpenStax",
     "https://openstax.org/books/introductory-statistics-2e/pages/1-introduction",
     "Learn how data, sampling and frequency tables support decisions."),
    (("spreadsheets", "spreadsheet modelling", "data recording", "budgeting"), "How to use Google Sheets", "Google",
     "https://support.google.com/docs/answer/6000292",
     "Start a spreadsheet and practise entering data and using formulas."),
    (("biology", "biology knowledge", "scientific research", "scientific reasoning"), "The science of biology", "OpenStax",
     "https://openstax.org/books/biology-2e/pages/1-1-the-science-of-biology",
     "Explore scientific questions, reasoning and the role of evidence in biology."),
    (("chemistry", "lab measurement"), "Starting with chemistry", "OpenStax",
     "https://openstax.org/books/chemistry-2e/pages/1-introduction",
     "Read about matter, units and the basics of measurement."),
    (("physics", "measurement", "applied mathematics"), "Physics, quantities and units", "OpenStax",
     "https://openstax.org/books/college-physics-2e/pages/1-introduction-to-science-and-the-realm-of-physics-physical-quantities-and-units",
     "Learn about physical quantities and how to report measurements."),
    (("accounting", "bookkeeping", "financial reporting"), "What accounting is used for", "OpenStax",
     "https://openstax.org/books/principles-financial-accounting/pages/1-1-explain-the-importance-of-accounting-and-distinguish-between-financial-and-managerial-accounting",
     "Compare the purposes of financial and managerial accounting."),
    (("digital accessibility", "accessibility", "user research", "web accessibility"), "Introduction to web accessibility", "W3C",
     "https://www.w3.org/WAI/fundamentals/accessibility-intro/",
     "Learn how accessible websites support people with different needs."),
)


def suggested_articles(topics, career_field):
    """Return one result per publisher link, using the highest-priority matching topic."""
    ordered = list(dict.fromkeys(normalize_text(topic) for topic in topics if normalize_text(topic)))
    for aliases, title, platform, url, description in ARTICLES:
        skill = next((topic for topic in ordered if topic in aliases), None)
        if skill:
            yield {
                "title": title, "platform": platform, "url": url, "skill": skill,
                "career_field": career_field, "difficulty": "Beginner", "resource_type": "Article",
                "description": description, "is_free": True, "status": True,
            }
