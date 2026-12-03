"""One house style for the hours and admission lines, whatever source they came from."""
import re

WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MONTH = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"
CURRENCY = {"JPY": "¥", "CNY": "¥", "RMB": "¥", "yuan": "¥", "元": "¥"}
UNITS = {"adult": "adults", "child": "children", "student": "students"}


def _days(a, b):
    i, j = WEEK.index(a), WEEK.index(b)
    return [WEEK[(i + k) % 7] for k in range((j - i) % 7 + 1)]


def _closed_text(days):
    if len(days) == 1:
        return days[0]
    if len(days) == 2:
        return f"{days[0]} and {days[1]}"
    return None


def tidy_hours(s):
    """'Thu–Mon 10:00–17:00, Wed closed' -> '10:00–17:00, closed Wed'; 'Dec 29-Jan 01 closed' -> 'closed Dec 29–Jan 1'."""
    if not s:
        return s
    s = re.sub(rf"\b({MONTH}) ?0?(\d{{1,2}})\b", r"\1 \2", s)
    s = re.sub(rf"(?<=\d)\s*-\s*(?={MONTH}\b|\d)", "–", s)
    s = re.sub(rf"\b({MONTH})\s*-\s*(?={MONTH}\b)", r"\1–", s)
    s = re.sub(r"\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*-\s*(?=Mon|Tue|Wed|Thu|Fri|Sat|Sun)", r"\1–", s)
    s = re.sub(r"\b0(\d):", r"\1:", s)
    s = re.sub(r"\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*days\b", r"\1", s)
    s = re.sub(r"(\d{1,2}:\d{2}–\d{1,2}:\d{2}) (?=\d{1,2}:\d{2}–)", r"\1, ", s)
    # Closing dates and days read best after the hours: "closed Dec 29–Jan 1". The whole range or list moves
    # together, and only from the start of a clause, so "Mon–Wed closed" never becomes "Mon–closed Wed".
    day = r"(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|holidays)"
    item = rf"(?:(?:\d(?:st|nd|rd|th)(?: and \d(?:st|nd|rd|th))* )?{day}(?:–{day})?|{MONTH} ?\d{{1,2}}(?:–(?:{MONTH} ?)?\d{{1,2}})?)"
    s = re.sub(rf"(^|[,;] ?)({item}(?:, ?{item})*) closed\b",
               lambda m: f"{m.group(1)}closed {re.sub(r',(?=\S)', ', ', m.group(2))}", s)
    # One open-day range and the hours: name the closed days instead, which is what a traveler checks.
    m = re.fullmatch(r"(Mon|Tue|Wed|Thu|Fri|Sat|Sun)–(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2}:\d{2}–\d{1,2}:\d{2}(?:, \d{1,2}:\d{2}–\d{1,2}:\d{2})?)"
                     r"((?:,|;) closed (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?: and \w{3})?)?(.*)", s)
    if m and not re.search(r"\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b", m.group(5)):
        closed = _closed_text([d for d in WEEK if d not in _days(m.group(1), m.group(2))])
        if closed:
            s = f"{m.group(3)}, closed {closed}{m.group(5)}"
    m = re.fullmatch(r"closed (Mon|Tue|Wed|Thu|Fri|Sat|Sun), (Mon|Tue|Wed|Thu|Fri|Sat|Sun)–(Mon|Tue|Wed|Thu|Fri|Sat|Sun) "
                     r"(\d{1,2}:\d{2}–\d{1,2}:\d{2})(.*)", s)
    if m and [d for d in WEEK if d not in _days(m.group(2), m.group(3))] == [m.group(1)]:
        s = f"{m.group(4)}, closed {m.group(1)}{m.group(5)}"
    return s


def tidy_fee(s):
    """'500 JPY/adult;250 JPY/child' -> '¥500 adults, ¥250 children'; 'Admission fee is ¥500' -> '¥500'."""
    if not s:
        return s
    cur = "|".join(map(re.escape, CURRENCY))
    s = re.sub(rf"(\d[\d,]*)\s*({cur})\b|(\d[\d,]*)\s*元", lambda m: "¥" + (m.group(1) or m.group(3)), s)
    s = re.sub(r"¥(\d[\d,]*)\s*/\s*(adult|child|student)\b", lambda m: f"¥{m.group(1)} {UNITS[m.group(2)]}", s)
    s = re.sub(r"\s*;\s*(?=¥)", ", ", s)
    s = re.sub(r"^(?:the\s+)?(?:entrance|admission|entry)(?:\s+fee)?(?:\s+is|:)\s+(?=¥|free)", "", s, flags=re.I)
    s = re.sub(r"\s*!", "", s)
    s = re.sub(r"^(?:the\s+)?(?:price|cost|admission|entry|entrance)\s+(?:is\s+)?free\b", "Free", s, flags=re.I)
    s = re.sub(r"¥(\d{4,})\b", lambda m: f"¥{int(m.group(1)):,}", s)
    return s[:1].upper() + s[1:]
