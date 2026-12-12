from importlib.resources import files

from .binding import language_sed, language_sed_ere

HIGHLIGHTS_QUERY_SED: str = (
    files(__package__).joinpath("queries/highlights.scm").read_text("utf-8")
)
HIGHLIGHTS_QUERY_SED_ERE: str = HIGHLIGHTS_QUERY_SED

__all__ = [
    "HIGHLIGHTS_QUERY_SED",
    "HIGHLIGHTS_QUERY_SED_ERE",
    "language_sed",
    "language_sed_ere",
]
