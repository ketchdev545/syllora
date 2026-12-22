"""Prononcia : évaluateur de prononciation open source (fr, en, it, de, nl)."""
from .languages import LANGUAGES, get_language

__version__ = "1.0.0"
__all__ = ["LANGUAGES", "get_language", "PronunciationAssessor", "__version__"]


def __getattr__(name):
    if name == "PronunciationAssessor":
        from .assessor import PronunciationAssessor
        return PronunciationAssessor
    raise AttributeError(name)
