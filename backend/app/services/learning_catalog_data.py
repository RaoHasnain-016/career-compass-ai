"""Editorial catalog metadata with public publisher references."""


_REVIEWED_AT = "2026-12-03T00:00:00+00:00"
_ALL_LEVELS = ("school", "senior_secondary", "diploma", "undergraduate", "postgraduate")
_UPPER_LEVELS = ("senior_secondary", "diploma", "undergraduate", "postgraduate")
_CS50P = "https://cs50.harvard.edu/python/"
_MDN = "https://developer.mozilla.org/en-US/docs/Learn_web_development/"
_FIRST_SITE = f"{_MDN}Getting_started/Your_first_website"
_POSTGRESQL = "https://www.postgresql.org/docs/current/"
_OPENSTAX = "https://openstax.org/books/"
_ACCESSIBILITY = "https://www.w3.org/WAI/tips/designing/"
_EXCEL = "https://support.microsoft.com/en-us/excel/"
_EXCEL_BUDGETS = "https://excel.cloud.microsoft/create/en/budget-templates/"
_STUDY_SKILLS = "https://learningcenter.unc.edu/tips-and-tools/studying-101-study-smarter-not-harder/"
_CAREER_ADVICE = "https://nationalcareers.service.gov.uk/careers-advice/"
_PYTHON_LECTURE = "https://www.youtube.com/watch?v=JP7ITIXGpHk"
_PYTHON_PLAYLIST = "https://www.youtube.com/playlist?list=PLhQjrBD2T3817j24-GogXmWqO5Q5vYy0V"


def _item(
    slug, title, description, provider, source_url, format, category, skills, steps,
    *, fields=(), foundation=False, levels=_ALL_LEVELS, difficulty="beginner", prerequisites=(), outcomes=(), series=None,
    practical=False,
):
    return {
        "id": slug,
        "title": title,
        "description": description,
        "provider": provider,
        "source_url": source_url,
        "format": format,
        "category": category,
        "series": series,
        "skills": list(skills),
        "career_fields": list(fields),
        "academic_levels": list(levels),
        "foundation": foundation,
        **({"practical_course": True} if practical else {}),
        "difficulty": difficulty,
        "language": "en",
        "is_free": True,
        "prerequisites": list(prerequisites),
        "outcomes": list(outcomes),
        "verification_status": "verified",
        "publication_status": "published",
        "last_verified_at": _REVIEWED_AT,
        "lessons": [
            {"id": step_id, "title": name, "source_url": url, "description": guidance}
            for step_id, name, url, guidance in steps
        ],
    }


_PYTHON_WEEKS = (
    ("Functions and variables", "Write small reusable operations and work with values."),
    ("Conditionals", "Use decisions to handle different inputs."),
    ("Loops", "Repeat actions and process collections."),
    ("Exceptions", "Handle invalid input and runtime errors."),
    ("Libraries", "Reuse library functions in your programs."),
    ("Unit tests", "Check program behavior with test cases."),
    ("File input and output", "Read and write files from Python."),
    ("Regular expressions", "Match and validate text patterns."),
    ("Object-oriented programming", "Represent related data and behavior with classes."),
    ("Additional Python concepts", "Review additional language features and design choices."),
)

_DIGITAL_MARKETING = "https://academy.hubspot.com/courses/digital-marketing"
_SOCIAL_MEDIA = "https://academy.hubspot.com/courses/social-media"
_WORDPRESS = "https://learn.wordpress.org/course/beginner-wordpress-user/"
_EXCEL_FOUNDATIONS = "https://www.learnfree.org/series/excel-foundations"
_DESIGN_FOUNDATIONS = "https://www.learnfree.org/series/beginning-graphic-design"
_DAVINCI = "https://www.blackmagicdesign.com/products/davinciresolve/training"
_CS50_WEB = "https://cs50.harvard.edu/web/"
_CS50_SQL = "https://cs50.harvard.edu/sql/"
_CS50_SCRATCH = "https://cs50.harvard.edu/scratch/"
_ANATOMY = f"{_OPENSTAX}anatomy-and-physiology-2e/pages/"
_COMPETITIVE_ANALYSIS = f"{_OPENSTAX}entrepreneurship/pages/5-3-competitive-analysis"
_WEB_ACCESSIBILITY = f"{_MDN}Core/Accessibility"
_WRITING = f"{_OPENSTAX}writing-guide/pages/1-introduction"
_CIRCUITS = f"{_OPENSTAX}university-physics-volume-2/pages/10-2-resistors-in-series-and-parallel"
_ALGEBRA = f"{_OPENSTAX}college-algebra-2e/pages/2-1-the-rectangular-coordinate-systems-and-graphs"
_PSYCHOLOGY = f"{_OPENSTAX}psychology-2e/pages/1-1-what-is-psychology"

_ADDITIONAL_COURSES = (
    _item(
        "hubspot-digital-marketing", "Digital Marketing Fundamentals",
        "Study SEO, content, and email marketing. HubSpot Academy requires a free account for course access.",
        "HubSpot Academy", _DIGITAL_MARKETING, "course", "Digital marketing",
        ("digital marketing", "content strategy", "search engine optimization", "email marketing"),
        [("marketing-plan", "Study the course and sketch a sample campaign", _DIGITAL_MARKETING,
          "Pick a local business and write a brief with one goal, audience, and channel.")],
        fields=("Business", "Marketing"), practical=True,
        outcomes=("Create a one-page marketing brief you can show in a portfolio",),
    ),
    _item(
        "hubspot-social-media-marketing", "Social Media Marketing",
        "Learn how to plan social content and measure results. HubSpot Academy requires a free account for course access.",
        "HubSpot Academy", _SOCIAL_MEDIA, "course", "Digital marketing",
        ("social media marketing", "content creation", "copywriting", "analytics"),
        [("content-calendar", "Plan a week of sample content", _SOCIAL_MEDIA,
          "Draft three posts for a sample brand and choose how you would measure each post.")],
        fields=("Marketing", "Media"), practical=True,
        outcomes=("Build a sample content calendar and explain the metrics you chose",),
    ),
    _item(
        "learn-wordpress-beginner", "Build and Maintain a WordPress Site",
        "Learn the WordPress editor, pages, site navigation, themes, and updates.",
        "Learn WordPress", _WORDPRESS, "course", "Web development",
        ("wordpress", "web development", "content management", "web design"),
        [("build", "Complete the beginner course and build a demo site", _WORDPRESS,
          "Create a home page, services page, and contact page for a fictional client.")],
        fields=("Technology", "Web Development"), practical=True,
        outcomes=("Build a small demonstration site you can use as a work sample",),
    ),
    _item(
        "learnfree-excel-foundations", "Spreadsheet Skills for Everyday Work",
        "Practice spreadsheet basics with an Excel tutorial and a small tracker of your own.",
        "LearnFree", _EXCEL_FOUNDATIONS, "course", "Spreadsheets",
        ("excel", "spreadsheets", "formulas", "data entry", "data visualization"),
        [("tracker", "Build and check a simple tracker", _EXCEL_FOUNDATIONS,
          "Enter sample orders, calculate a total, and sort items by date.")],
        fields=("Business", "Accounting", "Data"), practical=True,
        outcomes=("Build a spreadsheet demo for administrative or reporting work",),
    ),
    _item(
        "learnfree-graphic-design", "Graphic Design Foundations",
        "Practice basic visual design principles with an introductory tutorial and your own design.",
        "LearnFree", _DESIGN_FOUNDATIONS, "course", "Graphic design",
        ("graphic design", "typography", "layout", "color theory", "visual communication"),
        [("poster", "Design a poster for a sample event", _DESIGN_FOUNDATIONS,
          "Make two layouts and explain your hierarchy and typography choices.")],
        fields=("Graphic Design", "Creative Arts"), practical=True,
        outcomes=("Create a poster and document the design choices in a short case study",),
    ),
    _item(
        "blackmagic-davinci-editing", "Video Editing with DaVinci Resolve",
        "Use the publisher's editing videos and practice files to learn cuts, sound, and pacing.",
        "Blackmagic Design", _DAVINCI, "course", "Video production",
        ("video editing", "storytelling", "audio editing", "video production"),
        [("first-edit", "Edit a short sample video", _DAVINCI,
          "Follow the introductory editing videos and export a short clip from practice footage.")],
        fields=("Media", "Video Production"), practical=True,
        outcomes=("Create a short finished clip for a video editing portfolio",),
    ),
    _item(
        "harvard-cs50-sql", "CS50 Introduction to Databases with SQL",
        "Follow open lessons on querying, table relationships, and database design.",
        "Harvard CS50", _CS50_SQL, "course", "Data and analytics",
        ("sql", "databases", "data analysis", "database design"),
        [("sql", "Study querying and relationships", _CS50_SQL,
          "Use public sample data to answer three questions and save your queries.")],
        fields=("Data", "Technology"), levels=_UPPER_LEVELS, practical=True,
        outcomes=("Write and explain a small set of queries for a reporting portfolio",),
    ),
    _item(
        "harvard-cs50-web", "CS50 Web Programming",
        "Build on programming fundamentals with JavaScript, Python, and database-backed web applications.",
        "Harvard CS50", _CS50_WEB, "course", "Web development",
        ("javascript", "python", "web development", "sql", "database design"),
        [("web", "Review the syllabus and build a small app", _CS50_WEB,
          "Start from the earliest topic you need and build a project on a real problem.")],
        fields=("Technology", "Web Development"), levels=_UPPER_LEVELS, difficulty="intermediate",
        prerequisites=("Programming fundamentals such as CS50x",), practical=True,
        outcomes=("Build a database-backed web project you can demonstrate",),
    ),
    _item(
        "harvard-cs50-scratch", "Programming with Scratch",
        "Learn variables, loops, and decisions with block-based programming in Harvard's open course.",
        "Harvard CS50", _CS50_SCRATCH, "course", "Programming",
        ("programming", "computational thinking", "problem solving", "computer science"),
        [("animation", "Build a simple interactive story", _CS50_SCRATCH,
          "Use a loop and a decision in a story you can demonstrate to a classmate.")],
        fields=("Computer Science", "Technology"),
        outcomes=("Build a short Scratch project and explain one decision in it",),
    ),
    _item(
        "harvard-html-css-video", "HTML and CSS Lecture",
        "Watch Harvard's introduction to HTML structure and CSS styling on the official lecture page.",
        "Harvard CS50", f"{_CS50_WEB}weeks/0/", "video", "Web development",
        ("html", "css", "web development", "web design"),
        [("lecture", "Watch the HTML and CSS lecture", f"{_CS50_WEB}weeks/0/",
          "Open the video on the publisher's page and try styling a heading and a link.")],
        fields=("Technology", "Web Development"),
    ),
    _item(
        "mdn-web-accessibility-guide", "Web Accessibility Guide",
        "Read how to make web pages easier to use with keyboard navigation and accessible HTML.",
        "MDN Web Docs", _WEB_ACCESSIBILITY, "article", "Web development",
        ("accessibility", "html", "web development", "user experience"),
        [("review", "Review one page for basic access barriers", _WEB_ACCESSIBILITY,
          "Check keyboard navigation and how images and headings are described.")],
        fields=("Web Development", "Technology"),
    ),
    _item(
        "openstax-anatomy-introduction", "Introduction to Anatomy and Physiology",
        "Read how anatomy and physiology differ and study the levels of organization in the human body.",
        "OpenStax", f"{_ANATOMY}1-1-overview-of-anatomy-and-physiology", "article", "Health sciences",
        ("biology", "human anatomy", "physiology", "life sciences"),
        [
            ("overview", "Compare anatomy and physiology", f"{_ANATOMY}1-1-overview-of-anatomy-and-physiology",
             "Write one example of how a body structure supports its function."),
            ("organization", "Study levels of organization", f"{_ANATOMY}1-2-structural-organization-of-the-human-body",
             "Trace one example from cells to an organ system."),
        ],
        fields=("Health", "Biology"),
    ),
    _item(
        "openstax-competitive-analysis", "How to Compare Competing Businesses",
        "Use the entrepreneurship textbook to study customer alternatives and competing offers.",
        "OpenStax", _COMPETITIVE_ANALYSIS, "article", "Entrepreneurship",
        ("entrepreneurship", "market research", "competitive analysis", "business studies"),
        [("compare", "Compare three competing offers", _COMPETITIVE_ANALYSIS,
          "Record the target customer, pricing, and features for three public examples.")],
        fields=("Business", "Marketing"),
    ),
    _item(
        "openstax-writing-purpose", "Writing for an Audience",
        "Use an introductory writing guide to consider your purpose and what your audience needs.",
        "OpenStax", _WRITING, "article", "Writing and communication",
        ("writing", "english", "communication", "academic writing"),
        [("draft", "Draft and revise a short explanation", _WRITING,
          "Write for two different audiences and compare what you changed.")],
        fields=("Education", "Media"),
    ),
    _item(
        "openstax-dc-circuits", "Series and Parallel Circuits",
        "Work through examples of how resistors affect current, voltage, and total resistance.",
        "OpenStax", _CIRCUITS, "article", "Electrical engineering",
        ("electrical circuits", "electronics", "physics", "ohm's law"),
        [("compare", "Sketch and compare two resistor arrangements", _CIRCUITS,
          "Calculate the total resistance in each arrangement and check against a worked example.")],
        fields=("Engineering", "Electrical Engineering"), levels=_UPPER_LEVELS,
    ),
    _item(
        "openstax-coordinate-graphs", "Coordinate Graphs and Algebra",
        "Practice reading, plotting, and interpreting points on a coordinate graph.",
        "OpenStax", _ALGEBRA, "article", "Mathematics",
        ("mathematics", "algebra", "coordinate geometry", "graphing"),
        [("graphs", "Plot and interpret a set of points", _ALGEBRA, "Try an example, then redraw it with a different scale.")],
        fields=("Mathematics",),
    ),
    _item(
        "openstax-what-is-psychology", "Introduction to Psychology",
        "Read what psychologists study and why scientific methods matter when interpreting behavior.",
        "OpenStax", _PSYCHOLOGY, "article", "Social sciences",
        ("psychology", "critical thinking", "scientific reasoning"),
        [("question", "Turn a broad interest into a research question", _PSYCHOLOGY,
          "Choose a behavior and describe one observable measure a researcher could use.")],
        fields=("Psychology", "Social Sciences"),
    ),
    _item(
        "harvard-sql-querying-video", "Querying Data with SQL",
        "Watch Harvard's first SQL lecture and practice selecting, filtering, and sorting data.",
        "Harvard CS50", f"{_CS50_SQL}weeks/0/", "video", "Data and analytics",
        ("sql", "databases", "data analysis"),
        [("video", "Watch the querying lecture", f"{_CS50_SQL}weeks/0/",
          "Open the lecture video and follow along with one query from the course examples.")],
        fields=("Data", "Technology"), levels=_UPPER_LEVELS,
    ),
)

# The Harvard week pages supply public playback options when a watch page could not be checked independently.
_PYTHON_LECTURE_SOURCES = (
    _PYTHON_LECTURE,
    "https://www.youtube.com/watch?v=_b6NgY_pMdw",
    "https://www.youtube.com/watch?v=-7xg8pGcP6w",
    f"{_CS50P}weeks/3/",
    "https://www.youtube.com/watch?v=MztLZWibctI",
    f"{_CS50P}weeks/5/",
    "https://www.youtube.com/watch?v=KD-Yoel6EVQ",
    f"{_CS50P}weeks/7/",
    f"{_CS50P}weeks/8/",
    f"{_CS50P}weeks/9/",
)


CURATED_COURSES = (
    _item(
        "harvard-cs50p", "CS50’s Introduction to Programming with Python",
        "Follow Harvard’s ten-week open course, from basic Python programs through testing and a final project.",
        "Harvard CS50", _CS50P, "course", "Programming",
        ("python", "programming", "problem solving", "unit testing", "object oriented programming"),
        [
            (f"week-{week}", title, f"{_CS50P}weeks/{week}/", guidance)
            for week, (title, guidance) in enumerate(_PYTHON_WEEKS)
        ] + [("final-project", "Final project", f"{_CS50P}project/", "Build and document your own Python program.")],
        fields=("Technology", "Data"), foundation=True, series="cs50p",
        outcomes=("Write a Python program using functions and files", "Test behavior and finish a small project"),
    ),
    _item(
        "mdn-web-foundations", "Web Development Foundations",
        "Build a first web page and continue through the HTML, CSS, and JavaScript modules in this suggested order.",
        "MDN Web Docs", f"{_MDN}Core", "path", "Web development",
        ("html", "css", "javascript", "web development", "responsive design"),
        [
            ("first-site", "Make your first website", _FIRST_SITE, "Set up a small practice page."),
            ("html", "Structure pages with HTML", f"{_MDN}Core/Structuring_content", "Give the page a clear semantic structure."),
            ("css", "Style pages with CSS", f"{_MDN}Core/Styling_basics", "Use selectors, spacing, and a readable text style."),
            ("javascript", "Add JavaScript behavior", f"{_MDN}Core/Scripting", "Use events to make one part of the page interactive."),
        ],
        fields=("Technology", "Design"), foundation=True,
        prerequisites=("Comfort using files, a web browser, and a text editor",),
        outcomes=("Write the HTML, styles, and basic behavior for a webpage",),
    ),
    _item(
        "postgresql-sql-tutorial", "PostgreSQL SQL Tutorial",
        "Use the PostgreSQL tutorial to practice table creation, SQL queries, joins, and aggregates.",
        "PostgreSQL Global Development Group", f"{_POSTGRESQL}tutorial-sql.html", "path", "Data and analytics",
        ("sql", "databases", "data analysis", "data engineering", "joins"),
        [
            ("tables", "Create a table", f"{_POSTGRESQL}tutorial-table.html", "Define columns for a small practice dataset."),
            ("rows", "Insert sample rows", f"{_POSTGRESQL}tutorial-populate.html", "Use synthetic data to practice inserts."),
            ("queries", "Query rows", f"{_POSTGRESQL}tutorial-select.html", "Select columns and filter results."),
            ("joins", "Join tables", f"{_POSTGRESQL}tutorial-join.html", "Link related rows with a shared key."),
            ("aggregates", "Summarize rows", f"{_POSTGRESQL}tutorial-agg.html", "Count and summarize data by group."),
        ],
        fields=("Data", "Technology", "Business"), levels=_UPPER_LEVELS,
        prerequisites=("Access to a PostgreSQL practice database",),
        outcomes=("Answer a question using a join and a grouped query",),
    ),
    _item(
        "openstax-statistics", "Introductory Statistics Foundations",
        "Work through a suggested reading sequence on sampling, describing data, and basic probability.",
        "OpenStax", f"{_OPENSTAX}introductory-statistics-2e/pages/1-introduction", "path", "Data and analytics",
        ("statistics", "data analysis", "mathematics", "probability", "research"),
        [
            ("sampling", "Sampling and data", f"{_OPENSTAX}introductory-statistics-2e/pages/1-introduction", "Identify a population, sample, and variable."),
            ("description", "Descriptive statistics", f"{_OPENSTAX}introductory-statistics-2e/pages/2-introduction", "Compare charts and measures of a typical value."),
            ("probability", "Probability basics", f"{_OPENSTAX}introductory-statistics-2e/pages/3-introduction", "Reason about the likelihood of simple events."),
        ],
        fields=("Data", "Science", "Business", "Medical", "Education"), foundation=True, levels=_UPPER_LEVELS,
        outcomes=("Summarize a small dataset and describe its limitations",),
    ),
    _item(
        "openstax-biology", "Biology Foundations",
        "Explore how biologists investigate life and learn core ideas about cells and the chemistry of living systems.",
        "OpenStax", f"{_OPENSTAX}biology-2e/pages/1-introduction", "path", "Science and health",
        ("biology", "chemistry", "scientific reasoning", "lab observation", "health science"),
        [
            ("study-of-life", "How biology studies life", f"{_OPENSTAX}biology-2e/pages/1-introduction", "Explore how observations turn into research questions."),
            ("chemistry", "Chemistry of life", f"{_OPENSTAX}biology-2e/pages/2-introduction", "Connect basic chemistry ideas to living systems."),
            ("cells", "Compare cell structures", f"{_OPENSTAX}biology-2e/pages/4-introduction", "Identify broad similarities and differences among cells."),
        ],
        fields=("Medical", "Science", "Education"), foundation=True,
        outcomes=("Explain how a cell structure relates to a function",),
    ),
    _item(
        "openstax-accounting", "Financial Accounting Foundations",
        "Learn how financial statements and recorded transactions help someone understand a small organization.",
        "OpenStax", f"{_OPENSTAX}principles-financial-accounting/pages/1-why-it-matters", "path", "Business and finance",
        ("accounting", "finance", "bookkeeping", "financial analysis", "business"),
        [
            ("purpose", "Why accounting matters", f"{_OPENSTAX}principles-financial-accounting/pages/1-why-it-matters", "Identify who uses financial information and why."),
            ("statements", "Financial statements", f"{_OPENSTAX}principles-financial-accounting/pages/2-why-it-matters", "Distinguish the statements used to report financial activity."),
            ("transactions", "Record transactions", f"{_OPENSTAX}principles-financial-accounting/pages/3-why-it-matters", "Trace a sample transaction into the accounts."),
        ],
        fields=("Business", "Finance"), foundation=True, levels=_UPPER_LEVELS,
        outcomes=("Relate a simple transaction to a financial statement",),
    ),
    _item(
        "openstax-management", "Management Foundations",
        "Use these introductory readings to explore what managers do, how they make decisions, and how management ideas evolved.",
        "OpenStax", f"{_OPENSTAX}principles-management/pages/1-introduction", "path", "Business and finance",
        ("management", "decision making", "leadership", "business", "communication", "teamwork"),
        [
            ("work", "How managers work", f"{_OPENSTAX}principles-management/pages/1-introduction", "Identify tasks involved in running a small team."),
            ("decisions", "Managerial decisions", f"{_OPENSTAX}principles-management/pages/2-introduction", "Compare possible responses to a team problem."),
            ("history", "Management ideas over time", f"{_OPENSTAX}principles-management/pages/3-introduction", "Reflect on how management practice can change."),
        ],
        fields=("Business", "Education"), foundation=True,
        outcomes=("Explain and justify a decision for a small team",),
    ),
    _item(
        "microsoft-excel-foundations", "Excel Learning Center",
        "Explore Microsoft’s reference material for formulas, formatting, tables, and data analysis.",
        "Microsoft Support", _EXCEL, "article", "Digital skills",
        ("excel", "spreadsheets", "data analysis", "digital literacy", "office software"),
        [("learning-center", "Read the Excel learning center", _EXCEL, "Choose a help topic and try it on a practice worksheet.")],
        fields=("Business", "Data", "Finance", "Education"), foundation=True,
        outcomes=("Find a documented formula or spreadsheet feature for a task",),
    ),
    _item(
        "w3c-accessible-web-design", "Designing for Web Accessibility",
        "Read W3C guidance on contrast, clear navigation, interactive controls, and accessible form layouts.",
        "W3C Web Accessibility Initiative", _ACCESSIBILITY, "article", "Design and accessibility",
        ("web accessibility", "design", "responsive design", "user experience", "html"),
        [("design-guidance", "Review accessibility tips", _ACCESSIBILITY, "Choose accessibility checks for a page you designed.")],
        fields=("Design", "Technology"), foundation=True,
        outcomes=("Identify changes that make a webpage easier to use",),
    ),
    _item(
        "career-compass-web-project", "Build an Accessible Project Page",
        "Create a small project page and check its readability and controls on a phone and with a keyboard.",
        "Career Compass AI", _FIRST_SITE, "project", "Web development",
        ("html", "css", "web development", "web accessibility", "responsive design"),
        [
            ("structure", "Create the page", _FIRST_SITE, "Describe a personal project and give the page a clear structure."),
            ("review", "Review access and readability", _ACCESSIBILITY, "Check color contrast, keyboard navigation, and visible focus."),
            ("publish", "Prepare to share the page", f"{_FIRST_SITE}/Publishing_your_website", "Test two screen sizes and write a short summary of your changes."),
        ],
        fields=("Technology", "Design"),
        prerequisites=("Basic HTML and CSS or completion of a first website tutorial",),
        outcomes=("Produce a small webpage and a documented accessibility review",),
    ),
    _item(
        "career-compass-budget-project", "Build a Sample Budget Spreadsheet",
        "Practice data entry, formulas, and chart review on a fictional budget for a student club.",
        "Career Compass AI", _EXCEL_BUDGETS, "project", "Business and finance",
        ("spreadsheets", "excel", "budgeting", "financial analysis", "data visualization"),
        [
            ("dataset", "Enter a fictional budget", _EXCEL_BUDGETS, "List income and expense categories using made-up amounts."),
            ("summary", "Calculate totals", _EXCEL, "Compare total planned spending with available funds."),
            ("chart", "Review and present your budget", _EXCEL, "Show the largest expense types and record how you checked the figures."),
        ],
        fields=("Business", "Finance", "Data"),
        prerequisites=("Access to spreadsheet software",),
        outcomes=("Create a small auditable budget and summarize one result",),
    ),
    _item(
        "harvard-cs50p-final-project", "CS50 Python Final Project",
        "Follow Harvard’s assignment guidance to design, implement, test, and document an original Python program.",
        "Harvard CS50", f"{_CS50P}project/", "project", "Programming",
        ("python", "programming", "unit testing", "problem solving", "documentation"),
        [("project", "Review and complete the assignment", f"{_CS50P}project/", "Use the publisher’s project requirements and choose a small original problem.")],
        fields=("Technology", "Data"), difficulty="intermediate", levels=_UPPER_LEVELS, series="cs50p",
        prerequisites=("Python functions and unit tests",),
        outcomes=("Produce a working program with tests and project documentation",),
    ),
    _item(
        "harvard-cs50p-functions-lecture", "CS50P Lecture 0: Functions and Variables",
        "Watch the first lecture in Harvard’s open Python course to see functions and variables used in short examples.",
        "Harvard CS50", _PYTHON_LECTURE, "video", "Programming",
        ("python", "programming", "problem solving"),
        [("lecture", "Watch functions and variables", _PYTHON_LECTURE, "Try one example as you watch the lecture.")],
        fields=("Technology", "Data"), series="cs50p",
        outcomes=("Describe how a function call and a variable are used in Python",),
    ),
    _item(
        "harvard-cs50p-lecture-playlist", "CS50P Lecture Playlist",
        "Watch all ten weekly lectures in the order published by Harvard CS50, with external playback links for each week.",
        "Harvard CS50", _PYTHON_PLAYLIST, "playlist", "Programming",
        ("python", "programming", "problem solving", "unit testing", "object oriented programming"),
        [
            (f"lecture-{week}", title, source, guidance)
            for week, ((title, guidance), source) in enumerate(zip(_PYTHON_WEEKS, _PYTHON_LECTURE_SOURCES))
        ],
        fields=("Technology", "Data"), series="cs50p",
        outcomes=("Follow the major Python topics in lecture order and practice them in short programs",),
    ),
    _item(
        "unc-study-skills", "Study Skills and Time Management",
        "Find practical ways to schedule short study sessions and recall what you learned without looking at notes.",
        "UNC Learning Center", _STUDY_SKILLS, "article", "Academic skills",
        ("study skills", "time management", "learning strategies", "academic planning"),
        [("study-routine", "Plan and try one study session", _STUDY_SKILLS, "Pick one strategy and reflect on what you remembered afterward.")],
        foundation=True,
        outcomes=("Create a simple study schedule that includes active recall",),
    ),
    _item(
        "national-careers-application-preparation", "CV and Interview Preparation",
        "Use the UK National Careers Service’s public guides to prepare a first CV and practice a short interview answer.",
        "National Careers Service", f"{_CAREER_ADVICE}cv-sections", "path", "Career skills",
        ("cv writing", "interview preparation", "professional communication", "career planning"),
        [
            ("cv", "Draft a CV", f"{_CAREER_ADVICE}cv-sections", "Identify education, skills, and projects that you can describe accurately."),
            ("interview", "Practice an interview response", f"{_CAREER_ADVICE}interview-advice", "Choose a past example and describe your actions and results."),
        ],
        foundation=True, levels=_UPPER_LEVELS,
        outcomes=("Prepare a CV outline and one practice interview response",),
    ),
    _item(
        "ftc-online-security", "Online Safety Basics",
        "Explore consumer guidance on securing your accounts and recognizing common online scams.",
        "Federal Trade Commission", "https://consumer.ftc.gov/online-security", "article", "Digital skills",
        ("digital literacy", "online safety", "account security", "information literacy"),
        [("online-safety", "Review practical online safety guidance", "https://consumer.ftc.gov/online-security", "Write down two actions that help protect a personal account.")],
        foundation=True,
        outcomes=("Recognize a common scam sign and identify a protective step",),
    ),
)

CURATED_COURSES += tuple({**item, "last_verified_at": "2026-12-05T00:00:00+00:00"} for item in _ADDITIONAL_COURSES)
