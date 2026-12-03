import hashlib, json, threading, time, urllib.parse, urllib.request
from pathlib import Path

CACHE = Path(__file__).parent / ".cache"
UA = "city-attractions-pipeline/0.1 (https://github.com/achrysaetos/city-attractions)"
MIN_INTERVAL = {"wikimedia.org": 0.34}
DEFAULT_INTERVAL = 0.35
_last = {}
_lock = threading.Lock()


def _pace(host):
    with _lock:
        gap = MIN_INTERVAL.get(host, DEFAULT_INTERVAL)
        wait = _last.get(host, 0) + gap - time.time()
        _last[host] = max(time.time(), _last.get(host, 0) + gap)
    if wait > 0:
        time.sleep(wait)


def fetch(url, data=None, retries=8, validate=None):
    key = hashlib.sha1((url + (data or "")).encode()).hexdigest()
    path = CACHE / key[:2] / key
    missing = path.with_name(key + ".404")
    if path.exists():
        return path.read_text()
    if missing.exists():
        return None
    body = data.encode() if data else None
    host = urllib.parse.urlparse(url).netloc
    for attempt in range(retries):
        _pace(host)
        delay = 2 ** attempt * 2
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=300) as r:
                text = r.read().decode()
            if validate:
                validate(text)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            return text
        except urllib.error.HTTPError as e:
            if e.code == 404:
                missing.parent.mkdir(parents=True, exist_ok=True)
                missing.touch()
                return None
            if e.headers.get("Retry-After", "").isdigit():
                delay = max(delay, int(e.headers["Retry-After"]))
            if attempt == retries - 1:
                raise
        except Exception:
            if attempt == retries - 1:
                raise
        time.sleep(min(delay, 120))


def fetch_json(url, params=None, data=None):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    text = fetch(url, data, validate=json.loads)
    return json.loads(text) if text is not None else None
