"""Centralized logging setup for VoiceTodo backend."""

import logging
import sys


def configure_logging(level: str = "INFO") -> None:
    """Configure root and app loggers with consistent structured formatting."""
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    logging.basicConfig(
        level=numeric_level,
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%SZ",
        stream=sys.stdout,
        force=True,
    )
    logging.getLogger("uvicorn.access").setLevel(numeric_level)
