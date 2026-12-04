"""Original practice questions linked to published starter courses."""

CHECKS = {
    "harvard-cs50p": {
        "version": "python-foundations-1",
        "topics": ("python",),
        "source_url": "https://docs.python.org/3/tutorial/controlflow.html",
        "questions": [
            ("return", "What does return do inside a function?", (
                ("value", "Ends the call and sends a result back"),
                ("display", "Prints the function name"),
                ("repeat", "Calls the function again"),
            ), "value", "A return statement passes the result to the caller. Displaying output is a separate action."),
            ("range", "Which numbers does range(3) produce when iterated?", (
                ("one", "1, 2, 3"), ("zero", "0, 1, 2"), ("four", "0, 1, 2, 3"),
            ), "zero", "The default start is zero, and the stop value is excluded."),
            ("branch", "Which keyword adds a second condition after if?", (
                ("else", "else"), ("redo", "redo"), ("elif", "elif"),
            ), "elif", "Use elif to test another condition when the earlier condition was false."),
        ],
    },
    "postgresql-sql-tutorial": {
        "version": "sql-query-1",
        "topics": ("sql",),
        "source_url": "https://www.postgresql.org/docs/current/tutorial-select.html",
        "questions": [
            ("rows", "Which clause selects only rows that satisfy a condition?", (
                ("from", "FROM"), ("where", "WHERE"), ("order", "ORDER BY"),
            ), "where", "WHERE restricts the rows returned by the query."),
            ("sort", "Which clause orders rows by a column?", (
                ("order", "ORDER BY"), ("where", "WHERE"), ("from", "FROM"),
            ), "order", "ORDER BY specifies the order of the result rows."),
            ("cols", "What does SELECT name FROM students return?", (
                ("all", "Every column from the students table"),
                ("delete", "The names after removing those rows"),
                ("name", "The name column from the students table"),
            ), "name", "The list after SELECT specifies the columns or expressions in the result."),
        ],
    },
    "mdn-web-foundations": {
        "version": "html-foundations-1",
        "topics": ("html",),
        "source_url": "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content",
        "questions": [
            ("link", "Which HTML element creates a link to another page?", (
                ("input", "<input>"), ("a", "<a>"), ("span", "<span>"),
            ), "a", "Use an anchor element with an href to link to another page."),
            ("image", "Which image attribute supplies a text alternative?", (
                ("alt", "alt"), ("src", "src"), ("width", "width"),
            ), "alt", "Alternative text can convey the purpose of an informative image to people who cannot see it."),
            ("main", "Which element identifies the main content of a page?", (
                ("footer", "<footer>"), ("aside", "<aside>"), ("main", "<main>"),
            ), "main", "The main element identifies the primary content of the page."),
        ],
    },
}


def knowledge_check(course_id, latest_result=None):
    check = CHECKS.get(course_id)
    if not check:
        return None
    return {
        "version": check["version"],
        "source_url": check["source_url"],
        "passing_score": 2,
        "questions": [
            {"id": key, "prompt": prompt, "options": [{"id": option, "label": label} for option, label in options]}
            for key, prompt, options, _, _ in check["questions"]
        ],
        "latest_result": latest_result,
    }


def score_knowledge_check(course_id, version, answers):
    check = CHECKS.get(course_id)
    if not check or version != check["version"]:
        raise ValueError("This knowledge check has changed. Reload it before submitting.")
    questions = check["questions"]
    if set(answers) != {question[0] for question in questions} or any(
        answers[key] not in {option for option, _ in options} for key, _, options, _, _ in questions
    ):
        raise ValueError("Select one valid answer for every question.")
    feedback = [
        {
            "question_id": key, "question": prompt, "correct": answers[key] == expected,
            "selected_answer": dict(options)[answers[key]], "correct_answer": dict(options)[expected],
            "explanation": explanation,
            "recommended_revision": explanation if answers[key] != expected else None,
        }
        for key, prompt, options, expected, explanation in questions
    ]
    score = sum(item["correct"] for item in feedback)
    return {"version": version, "score": score, "total": len(questions), "passed": score >= 2, "feedback": feedback}
