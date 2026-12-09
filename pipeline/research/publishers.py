"""Which publisher pages count as a recommendation.

A directory lists nearly every venue in a city (GO TOKYO spot pages, SmartShanghai and Time Out Shanghai venue pages,
the government park index), and a search page lists whatever matches; neither is a writer choosing to send a
traveller somewhere. Only editorial pages count toward the three publishers that keep a place.
"""
import re

DIRECTORY = re.compile(r"search|[?&]q=|/listings/|gotokyo\.org/[a-z]{2}/spot/|smartshanghai\.com/venue/|"
                       r"timeoutshanghai\.com/venue/|shanghai\.gov\.cn/en-Parks/index|"
                       r"/points-of-interest/in/china/shanghai$", re.I)


def editorial(publishers):
    return {p["name"] for p in publishers if not DIRECTORY.search(p["url"])}
