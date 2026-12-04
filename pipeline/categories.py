import re

CATEGORIES = ["religious", "museum", "nature", "view", "historic", "architecture", "neighborhood", "entertainment", "food"]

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
    (r"temple|shrine|church|cathedral|mosque|pagoda|synagogue|monastery|religious|worship|jinja|inari|hachiman|tenmang|tatchū|nunnery|kaisan-dō", "religious"),
    (r"museum|gallery|exhibition|memorial hall", "museum"),
    (r"park|garden|nature|forest|mountain|waterfall|valley|gorge|wetland|botanical|lake|beach|remarkable tree|giant tree|chinju no mori|green space", "nature"),
    (r"observation|tower|viewpoint|observatory deck", "view"),
    (r"castle|ruin|tomb|grave|cemetery|mausoleum|monument|memorial|archaeolog|historic|heritage|former residence|kofun|gate|fort|shukuba|ghetto|kominka|shell midden|statue|sculpture", "historic"),
    (r"skyscraper|bridge|building|architecture|pavilion|house|villa|mansion|residence|structure|library|aqueduct", "architecture"),
    (r"street|thoroughfare|market|neighbo|district|quarter|old town|water town|shopping|alley|lane|square|plaza|concession|kagai|monzenmachi|prosperous area|chōchō|ōaza|^town$|shōtengai|yokochō", "neighborhood"),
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
    r"road|river|canal|stream|ward|city|subdistrict|administrative|residential|apartment|tower block|"
    r"office building|commercial building|condominium|dam|reservoir|town of|township|village|municipal|island|"
    r"bay|port|harbor|harbour|human settlement"
)
REJECT = re.compile(INSTITUTION + "|" + PLACE)
HARD_REJECT = re.compile(INSTITUTION)


NAME_RULES = [
    (r"former residence|memorial (hall|house)|故居|纪念馆|旧居|旧址", "historic"),
    (r"ancient town|old town|old street|water town|古镇|老街|cultural street|art district|creative park", "neighborhood"),
]


def from_name(names):
    text = " ".join(n.lower() for n in names if n)
    for pattern, cat in NAME_RULES:
        if re.search(pattern, text):
            return cat
    return None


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


# What a Wikidata class says about whether an item is a place to visit.
# "never": not a place at all, or not one to visit (an event, a company, a ride inside a park, a demolished building).
# "listed": an area that is only a destination when a guide lists it (a ward, a town; Zhujiajiao water town is listed).
# "commercial": usually not worth a visit; kept with a guide listing, a heritage designation or a tourism tag
#   (an office tower, a mall, a hotel). A skyscraper with an observation deck has a listing; Plaza 66 has none.
# "curated": like commercial, but a mention in a guide's prose also counts (a road, a bridge, a stadium, a library).
NEVER = re.compile(
    r"\bride\b|roller coaster|firework|musical work|nighttime spectacular|\bshow\b|attack|murder|incident|battle|"
    r"massacre|exhibition$|diocese|publishing house|company|business$|organi[sz]ation|sports club|team$|"
    r"festival|\bevent\b|demolished|destroyed|street circuit|stock exchange|disambiguation|wikimedia|"
    r"private housing|residential|planned community|^human$|arson|crime|structure fire|animation studio|"
    # Objects and bodies, not places: a museum piece, a train class, an archive, a society, a constituency.
    r"archaeological record|grave good|bronze mirror|rolling stock|tram model|locomotive class|astronomical clock|"
    r"komonjo|house archive|library fund|troupe|professional association|library association|research body|"
    r"district of the house|electoral|fire department|detention house|gravitational-wave|interferometer"
)
ADMINISTRATIVE = re.compile(r"^(?!administrative territorial entity$).*administrative|municipal district|new area|special ward|ward of|prefecture|county|city of japan")
LISTED = re.compile(
    # "administrative territorial entity" alone is Wikidata's catch-all for a named area (Ginza), not a ward.
    r"^(?!administrative territorial entity$).*administrative|municipal district|sub-provincial|new area|township|special ward|ward of|prefecture|county|"
    r"city of japan|town of china|town in japan|hi-tech park|commercial district|business district|human settlement"
)
COMMERCIAL = re.compile(r"stadium|arena|sports|skyscraper|office|building complex|shopping (center|centre|mall|complex)|\bmall\b|department store|hotel|high-rise|commercial|"
                        # Somewhere you go for a ticketed show, or cannot enter at all: the show or the occupant is
                        # the point, not the place, unless a guide lists it or it is a designated building.
                        r"theat(re|er)|cinema|movie|live house|concert hall|music venue|multi-purpose hall|ice rink|"
                        r"amusement center|strip club|official residence|ambassador|public administration|"
                        r"government building|research institute|institute$|cultural center|^library$|special library|bunko|"
                        r"combined facility|retail|flagship store|steakhouse|restaurant|live music")
STREETLIKE = re.compile(r"thoroughfare|street|road|avenue|neighbo|quarter|alley|lane")
CURATED = re.compile(
    r"\bhall\b|bridge|thoroughfare|street|road|avenue|neighbo|"
    r"district|town|village|quarter|station|campus|universit|school|hospital|library|built structure|^building$|"
    r"tower block|convention|exhibition (center|centre|hall)"
)


# Names that describe an event or a photo angle rather than a place ("Roppongi Hills Christmas Illumination",
# "View of Tokyo Skytree across Sumida river").
EVENT_NAME = re.compile(r"festival|matsuri|illumination|parade|carnival|bon odori|\bart night\b|awa odori|countdown")
VIEW_NAME = re.compile(r"^view(point)? (of|from|on)\b|photo spot|\b(across|from) the\b|\bviewpoint \d+f\b|& .* viewpoint")


def named_like_event(names):
    return any(EVENT_NAME.search(n.lower()) for n in names if n)


def named_like_view(names):
    return any(VIEW_NAME.search(n.lower()) for n in names if n)


# A named part of a city ("Kagurazaka", "Ichigaya"). Guides name every one in directions, so a mention is weak
# evidence; only the ones people actually read about are destinations.
AREA = re.compile(r"chōchō|ōaza|^town$|residential area")
GONE = re.compile(r"demolished|destroyed")


# Who runs a place or what is on in it, rather than the place: Kabuki-za is also "business" and "kabushiki gaisha",
# teamLab Planets also "art exhibition". Such a label condemns an item only when it has no other class.
OCCUPANT = re.compile(r"company|business|enterprise|kabushiki gaisha|kōkai gaisha|organi[sz]ation|exhibition$|"
                      r"voluntary sector|publishing house|brand$|chain$")


def policy(labels, curated=False):
    """curated: a guide lists it as a sight today, which outweighs Wikidata calling an older building on the site gone."""
    labels = [l.lower() for l in labels if l and not (curated and GONE.search(l.lower()))]
    labels = [l for l in labels if not OCCUPANT.search(l)] or labels
    for rule, pattern in (("never", NEVER), ("listed", LISTED), ("area", AREA)):
        if any(pattern.search(l) for l in labels):
            return rule
    if labels and all(COMMERCIAL.search(l) or CURATED.search(l) for l in labels):
        return "commercial" if any(COMMERCIAL.search(l) for l in labels) else "curated"
    return None


# Infrastructure that is itself the ride when a guide lists it (the Bund Sightseeing Tunnel, the Maglev).
RIDE = re.compile(r"tunnel|cable car|aerial|railway line|\bline\b|ship|vessel|ferry|maglev")


def rejected(labels, curated=False, listed=False):
    """listed: a guide lists it to see or do. Then an island, road or town class no longer rules it out, nor does a
    ridden tunnel, cable car or ferry; a school, station, office or zone still does."""
    # A road bridge is a bridge, which the "curated" policy already asks a guide to name (Nanpu Bridge).
    labels = [re.sub(r"\b(road|railway|rail|highway) bridge", "bridge", l.lower()) for l in labels if l]
    if listed:
        return bool(labels) and all(HARD_REJECT.search(l) and not RIDE.search(l) for l in labels)
    pattern = HARD_REJECT if curated else REJECT
    return bool(labels) and all(pattern.search(l) for l in labels)
