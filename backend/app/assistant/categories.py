"""Subject categories for tasks ("Math", "Languages", ... or "Other").

Used by the assistant (grouping and planning) and by the tasks API, which
derives a category from the title when the client sends none.
"""

import re

# Russian and Uzbek words for the same subjects (stems, matched at word start).
_LOCAL: dict[str, str] = {
    "Math": r"математик|алгебр|геометри|matematik|algebra|geometriya",
    "Projects": r"проект|программ|код|сайт|диплом|loyiha|dastur|kod|sayt|diplom",
    "Languages": r"английск|русск|немецк|французск|узбекск|язык|грамматик|словар|"
    r"ingliz|rus\s+tili|nemis|fransuz|o'zbek|til\b|tilini|grammatika|lug'at",
    "Reading": r"чита|прочита|книг|глав|kitob|o'qi|bob",
    "Study": r"учи|урок|домашк|домашн|экзамен|тест|контрольн|лекци|курс|физик|хими|биологи|"
    r"истори|сочинени|dars|uy\s+vazifa|imtihon|test|ma'ruza|kurs|fizika|kimyo|biologiya|"
    r"tarix|insho",
    "Email & admin": r"почт|письм|звон|позвон|сообщени|ответ|оплат|счёт|счет|документ|"
    r"xat|pochta|qo'ng'iroq|xabar|javob|to'la|to'lov|hisob|hujjat",
    "Health": r"спорт|зал|трениров|бег|пробежк|йог|врач|стоматолог|зубн|бассейн|прогулк|"
    r"лекарств|таблетк|sport|zal|mashq|yugur|yoga|shifokor|tish|suzish|sayr|dori",
    "Errands": r"купи|куплю|покуп|магазин|рынок|аптек|банк|забра|sotib|do'kon|bozor|"
    r"dorixona|bank|olib\s+kel",
    "Home": r"убор|убра|стир|помы|мыть|готов|посуд|мусор|tozala|kir\s+yuv|yuv|ovqat|"
    r"idish|axlat",
}

# Checked in order: the first match wins ("math homework" is Math, not Study).
_CATEGORIES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Math", re.compile(
        r"\b(?:math\w*|maths|algebra|calculus|geometry|statistics|trigonometry|equations?)\b",
        re.I,
    )),
    ("Projects", re.compile(
        r"\b(?:projects?|ml|machine\s+learning|ai|models?|datasets?|code|coding|"
        r"program\w*|app|website|thesis|research|prototype)\b",
        re.I,
    )),
    ("Languages", re.compile(
        r"\b(?:french|russian|english|spanish|german|italian|chinese|japanese|korean|"
        r"arabic|turkish|uzbek|languages?|vocabulary|grammar|duolingo|speaking)\b",
        re.I,
    )),
    ("Reading", re.compile(r"\b(?:read\w*|books?|novels?|chapters?|articles?)\b", re.I)),
    ("Study", re.compile(
        r"\b(?:stud\w*|learn\w*|homework|exams?|tests?|quiz|essays?|lessons?|lectures?|"
        r"courses?|revis\w*|physics|chemistry|biology|history|assignments?)\b",
        re.I,
    )),
    ("Email & admin", re.compile(
        r"\b(?:e-?mails?|inbox|calls?|phone|messages?|texts?|reply|respond|pay|bills?|"
        r"invoices?|forms?|paperwork|admin|slack|chats?)\b",
        re.I,
    )),
    ("Health", re.compile(
        r"\b(?:gym|workout|work\s+out|exercise|run|running|jog\w*|yoga|walk\w*|"
        r"doctor|dentist|meditat\w*|swim\w*|stretch\w*)\b",
        re.I,
    )),
    ("Errands", re.compile(
        r"\b(?:shop\w*|grocer\w*|buy|store|market|mall|errands?|pick\s+up|drop\s+off|"
        r"post\s+office|bank|pharmacy)\b",
        re.I,
    )),
    ("Home", re.compile(
        r"\b(?:clean\w*|laundry|wash\w*|cook\w*|dishes|tidy|vacuum\w*|chores?)\b", re.I
    )),
)
_DEFAULT_CATEGORY = "Other"


_LOCAL_PATTERNS = {
    name: re.compile(rf"(?<!\w)(?:{stems})", re.I) for name, stems in _LOCAL.items()
}


def subject_category(title: str) -> str:
    """Group a task title into a subject ("Math", "Languages", ... or "Other").

    Category names stay English: they are keys, and the app shows them translated.
    """
    title = re.sub(r"[\u2018\u2019\u02bb\u02bc`]", "'", title)
    for name, pattern in _CATEGORIES:
        if pattern.search(title) or _LOCAL_PATTERNS[name].search(title):
            return name
    return _DEFAULT_CATEGORY
