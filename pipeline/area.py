from http_cache import fetch_json

NOMINATIM = "https://nominatim.openstreetmap.org/lookup"


def _in_ring(lat, lon, ring):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def city_area(city):
    """Predicate for 'this point is in the city': the OSM boundary if the city names one, else its box."""
    s, w, n, e = city["bbox"]
    in_box = lambda c: s <= c[0] <= n and w <= c[1] <= e
    if not city.get("osm_boundary"):
        return in_box
    data = fetch_json(NOMINATIM, {"osm_ids": city["osm_boundary"], "polygon_geojson": 1,
                                  "polygon_threshold": 0.0005, "format": "json"})
    # osm_boundary may name several relations ("R1543125,R2679929": Tokyo Metropolis plus Urayasu, for Disney).
    polygons = [poly for d in data for poly in
                (d["geojson"]["coordinates"] if d["geojson"]["type"] == "MultiPolygon" else [d["geojson"]["coordinates"]])]
    return lambda c: in_box(c) and any(
        _in_ring(c[0], c[1], poly[0]) and not any(_in_ring(c[0], c[1], hole) for hole in poly[1:])
        for poly in polygons)
