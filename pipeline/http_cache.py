import atexit, collections, hashlib, json, os, sys, threading, time, urllib.parse, urllib.request
from pathlib import Path

CACHE = Path(__file__).parent / ".cache"
UA = "city-attractions-pipeline/0.1 (https://github.com/achrysaetos/city-attractions)"
MIN_INTERVAL = {"wikimedia.org": 0.04, "nominatim.openstreetmap.org": 1.0}
DEFAULT_INTERVAL = 0.35
_gap = {}
STATS = collections.Counter()
_last = {}
_lock = threading.Lock()


def _pace(host):
    with _lock:
        gap = _gap.get(host, MIN_INTERVAL.get(host, DEFAULT_INTERVAL))
        wait = _last.get(host, 0) + gap - time.time()
        _last[host] = max(time.time(), _last.get(host, 0) + gap)
    if wait > 0:
        time.sleep(wait)


def _slow(host, factor):
    # Back off the whole host on a 429, not just the throttled request; ease back on success.
    base = MIN_INTERVAL.get(host, DEFAULT_INTERVAL)
    with _lock:
        _gap[host] = min(max(base, _gap.get(host, base) * factor), 5)


def _write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(text)
    os.replace(tmp, path)


def fetch(url, data=None, retries=8, validate=None, key=None):
    # A 404 is cached as a marker: pageviews 404 for every article without traffic.
    key = hashlib.sha1((key or url + (data or "")).encode()).hexdigest()
    path = CACHE / key[:2] / key
    missing = path.with_suffix(".404")
    if path.exists():
        STATS["cached"] += 1
        return path.read_text()
    if missing.exists():
        STATS["cached"] += 1
        return None
    body = data.encode() if data else None
    host = urllib.parse.urlparse(url).netloc
    failures = 0
    while True:
        _pace(host)
        delay = 2 ** failures * 2
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=300) as r:
                text = r.read().decode()
            if validate:
                validate(text)
            _write(path, text)
            STATS["fetched"] += 1
            _slow(host, 0.95)
            return text
        except urllib.error.HTTPError as e:
            err = e
            if e.code == 404:
                _write(missing, "")
                STATS["fetched"] += 1
                return None
            retry_after = e.headers.get("Retry-After", "")
            if e.code == 429:
                # Being throttled is not failing: wait it out rather than abort a long build.
                STATS["throttled"] += 1
                _slow(host, 2)
                time.sleep(int(retry_after) if retry_after.isdigit() else 10)
                continue
            if retry_after.isdigit():
                delay = max(delay, int(retry_after))
        except Exception as e:
            err = e
        failures += 1
        if failures == retries:
            raise err
        time.sleep(min(delay, 120))


def fetch_json(url, params=None, data=None, key=None, retries=8):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    text = fetch(url, data, retries=retries, validate=json.loads, key=key)
    return json.loads(text) if text is not None else None


@atexit.register
def _report():
    if STATS:
        print("http: " + ", ".join(f"{n} {k}" for k, n in sorted(STATS.items())), file=sys.stderr)
