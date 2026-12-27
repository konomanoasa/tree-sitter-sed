from importlib.resources import files

from .binding import language_sed, language_sed_ere

_queries = files(__package__).joinpath("queries")
HIGHLIGHTS_QUERY_SED: str = _queries.joinpath("sed/highlights.scm").read_text(
    "utf-8"
)
HIGHLIGHTS_QUERY_SED_ERE: str = _queries.joinpath(
    "sed_ere/highlights.scm"
).read_text("utf-8")

__all__ = [
    "HIGHLIGHTS_QUERY_SED",
    "HIGHLIGHTS_QUERY_SED_ERE",
    "language_sed",
    "language_sed_ere",
]
