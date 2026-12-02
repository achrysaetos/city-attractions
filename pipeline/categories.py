import re

CATEGORIES = ["religious", "museum", "nature", "view", "historic", "architecture", "neighborhood", "entertainment"]

OSM_RULES = [
    ("amenity", "place_of_worship", "religious"),
    ("tourism", "museum", "museum"),
    ("tourism", "gallery", "museum"),
    ("tourism", "viewpoint", "view"),
    ("tourism", "zoo", "entertainment"),
    ("tourism", "aquarium", "entertainment"),
    ("tourism", "theme_park", "entertainment"),
    ("amenity", "theatre", "entertainment"),
    ("amenity", "marketplace", "neighborhood"),
    ("leisure", "park", "nature"),
    ("leisure", "garden", "nature"),
    ("leisure", "nature_reserve", "nature"),
    ("man_made", "tower", "view"),
    ("man_made", "bridge", "architecture"),
    ("man_made", "lighthouse", "architecture"),
    ("historic", None, "historic"),
    ("building", "temple", "religious"),
    ("building", "shrine", "religious"),
    ("building", "church", "religious"),
    ("building", None, "architecture"),
]

CLASS_KEYWORDS = [
    (r"temple|shrine|church|cathedral|mosque|pagoda|synagogue|monastery|religious|worship|jinja|inari|hachiman|tenmang", "religious"),
    (r"museum|gallery|exhibition|memorial hall", "museum"),
    (r"park|garden|nature|forest|mountain|waterfall|valley|gorge|wetland|botanical|lake|beach", "nature"),
    (r"observation|tower|viewpoint|observatory deck", "view"),
    (r"castle|ruin|tomb|grave|cemetery|mausoleum|monument|memorial|archaeolog|historic|heritage|former residence|kofun|gate|fort", "historic"),
    (r"skyscraper|bridge|building|architecture|pavilion|house|villa|mansion|residence|structure|library", "architecture"),
    (r"street|thoroughfare|market|neighbo|district|quarter|old town|water town|shopping|alley|lane|square|plaza", "neighborhood"),
    (r"zoo|aquarium|amusement|theme park|theatre|theater|stadium|arena|concert|onsen|bath|circus|opera", "entertainment"),
]

INSTITUTION = (
    r"station|stop|school|universit|college|hospital|clinic|police|company|business|organi[sz]ation|publisher|"
    r"institute|office|hotel|junction|interchange|factory|power|airport|tunnel|railway|line|zone|embassy|court|"
    r"government|agency|ministry|prison|bank|headquarters|launch|ship|vessel|sports club|team|event|"
    r"military|cable|pipeline|convention|shopping center|shopping mall|department store|broadcast|transmitter|"
    r"sewage|substation|expressway|highway"
)
PLACE = (
    r"road|river|canal|stream|ward|city|subdistrict|chōchō|administrative|residential|apartment|tower block|"
    r"office building|commercial building|condominium|dam|reservoir|town of|township|village|municipal|island|"
    r"bay|port|harbor|harbour|human settlement"
)
REJECT = re.compile(INSTITUTION + "|" + PLACE)
HARD_REJECT = re.compile(INSTITUTION)


def from_osm(tags):
    for key, value, cat in OSM_RULES:
        if key in tags and (value is None or tags[key] == value):
            return cat
    if tags.get("tourism") == "attraction":
        return None
    return None


def from_classes(labels):
    labels = [l.lower() for l in labels if l]
    for pattern, cat in CLASS_KEYWORDS:
        if any(re.search(pattern, l) and not REJECT.search(l) for l in labels):
            return cat
    return None


def rejected(labels, curated=False):
    labels = [l.lower() for l in labels if l]
    pattern = HARD_REJECT if curated else REJECT
    return bool(labels) and all(pattern.search(l) for l in labels)
