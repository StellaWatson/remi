"""The /admin web page (static HTML, CSS and JS). Data comes from /api/v1/admin/*.

The files hold no data: anyone can load them, but every API call checks that the
signed-in account is an admin. A strict Content-Security-Policy allows only these
same-origin files, so injected markup can't run scripts.
"""

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

router = APIRouter(prefix="/admin", tags=["Admin page"], include_in_schema=False)

PAGE_DIR = Path(__file__).resolve().parent.parent / "admin_page"
HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    ),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "no-store",
}


def _file(name: str, media_type: str) -> FileResponse:
    return FileResponse(PAGE_DIR / name, media_type=media_type, headers=HEADERS)


@router.get("")
def admin_page() -> FileResponse:
    return _file("index.html", "text/html; charset=utf-8")


@router.get("/admin.js")
def admin_script() -> FileResponse:
    return _file("admin.js", "text/javascript; charset=utf-8")


@router.get("/admin.css")
def admin_styles() -> FileResponse:
    return _file("admin.css", "text/css; charset=utf-8")
