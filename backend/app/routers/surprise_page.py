# ruff: noqa: E501  (the page markup, styles and drawing are kept on long lines)
"""The public surprise page a friend opens from a link: no account needed.

Everything a person wrote (the wish, names, the thank-you) is escaped before it
goes on the page and is never sent to the LLM. The wish is only read aloud.
"""

import json
import logging
from datetime import UTC, datetime
from html import escape
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import FileResponse, HTMLResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import BirthdaySurprise
from app.schemas import ThanksCreate
from app.speech import clips
from app.speech.provider import (
    SURPRISE_OCCASION,
    VOICES,
    TTSError,
    TTSProvider,
    get_tts_provider,
)

logger = logging.getLogger("voicetodo.birthdays")
router = APIRouter(prefix="/s", tags=["Surprise page"])

# Picture Telegram and other apps show when the link is shared (PNG: they don't show SVG).
CARD_IMAGE = Path(__file__).resolve().parent.parent / "static" / "surprise-card.png"
# A silent sound played straight from the tap, so phones allow Remi's voice
# to play after it has loaded.
SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA="

LANGUAGES = ("uz", "ru", "en")

TEXT: dict[str, dict[str, str]] = {
    "uz": {
        "simple_wish": "Tug‘ilgan kuning bilan, {name}!",
        "eyebrow": "SIZGA SYURPRIZ",
        "title": "Tug‘ilgan kuningiz bilan, {name}!",
        "from": "{sender} sizga Remi orqali tabrik yubordi",
        "friend": "Do‘stingiz",
        "play": "Tilakni tinglang",
        "playing": "Remi gapirmoqda…",
        "thanks_title": "Rahmat ayting",
        "chips": "Rahmat!|Juda yoqdi!|Sen eng zo‘risan!",
        "sent": "Yuborildi! Remi buni do‘stingizga aytib beradi.",
        "already": "Rahmat allaqachon yuborilgan.",
        "error": "Yuborib bo‘lmadi. Yana urinib ko‘ring.",
        "cta_title": "Do‘stlaringizning tug‘ilgan kunini hech qachon unutmang",
        "cta_sub": "Remi oldindan eslatadi va syurpriz tayyorlashga yordam beradi. Bepul.",
        "cta": "Remi bilan boshlash",
        "missing": "Bu syurpriz endi mavjud emas.",
        "preview": "Oching va Remi tilakni ovoz chiqarib aytganini tinglang.",
    },
    "ru": {
        "simple_wish": "С днём рождения, {name}!",
        "eyebrow": "СЮРПРИЗ ДЛЯ ВАС",
        "title": "С днём рождения, {name}!",
        "from": "{sender} отправил(а) вам поздравление через Remi",
        "friend": "Ваш друг",
        "play": "Послушать пожелание",
        "playing": "Remi говорит…",
        "thanks_title": "Скажите спасибо",
        "chips": "Спасибо!|Очень понравилось!|Ты лучший!",
        "sent": "Отправлено! Remi передаст это вашему другу.",
        "already": "Спасибо уже отправлено.",
        "error": "Не получилось отправить. Попробуйте ещё раз.",
        "cta_title": "Никогда не забывайте дни рождения друзей",
        "cta_sub": "Remi напомнит заранее и поможет сделать сюрприз. Бесплатно.",
        "cta": "Начать с Remi",
        "missing": "Этого сюрприза больше нет.",
        "preview": "Откройте и послушайте, как Remi произносит пожелание.",
    },
    "en": {
        "simple_wish": "Happy birthday, {name}!",
        "eyebrow": "A SURPRISE FOR YOU",
        "title": "Happy birthday, {name}!",
        "from": "{sender} sent you a birthday surprise with Remi",
        "friend": "Your friend",
        "play": "Hear the wish",
        "playing": "Remi is speaking…",
        "thanks_title": "Say thank you",
        "chips": "Thank you!|I loved it!|You’re the best!",
        "sent": "Sent! Remi will tell your friend.",
        "already": "Your thank-you was already sent.",
        "error": "Could not send. Please try again.",
        "cta_title": "Never forget a friend’s birthday again",
        "cta_sub": "Remi reminds you ahead of time and helps you make a surprise. Free.",
        "cta": "Start with Remi",
        "missing": "This surprise is no longer available.",
        "preview": "Open it and hear Remi say the wish out loud.",
    },
}

# Remi (same drawing as the app, simplified); {hat} is the party hat or nothing.
REMI_SVG = """<svg viewBox="0 -30 400 570" width="130" height="185" aria-hidden="true">
<g stroke="#2E2633" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
<g transform="translate(150 120) rotate(-14)"><path d="M-26 10 C-34 -50 -30 -120 0 -128 C30 -120 34 -50 26 10 Z" fill="#FBF9FE"/><path d="M-14 2 C-20 -45 -16 -104 0 -110 C16 -104 20 -45 14 2 Z" fill="#F5B3C4" stroke="none"/></g>
<g transform="translate(250 120) rotate(14)"><path d="M-26 10 C-34 -50 -30 -120 0 -128 C30 -120 34 -50 26 10 Z" fill="#FBF9FE"/><path d="M-14 2 C-20 -45 -16 -104 0 -110 C16 -104 20 -45 14 2 Z" fill="#F5B3C4" stroke="none"/></g>
<path d="M124 284 C86 326 80 428 110 474 C130 504 270 504 290 474 C320 428 314 326 276 284 Z" fill="#FBF9FE"/>
<ellipse cx="152" cy="489" rx="42" ry="22" fill="#FBF9FE"/><ellipse cx="248" cy="489" rx="42" ry="22" fill="#FBF9FE"/>
<path d="M200 92 C275 92 330 140 330 205 C330 270 275 305 200 305 C125 305 70 270 70 205 C70 140 125 92 200 92 Z" fill="#FDFCFF"/>
<ellipse cx="148" cy="205" rx="27" ry="33" fill="#3A241B" stroke-width="3"/><ellipse cx="252" cy="205" rx="27" ry="33" fill="#3A241B" stroke-width="3"/>
<circle cx="158" cy="192" r="10" fill="#fff" stroke="none"/><circle cx="262" cy="192" r="10" fill="#fff" stroke="none"/>
<ellipse cx="112" cy="246" rx="23" ry="13" fill="#F7A1B6" stroke="none" opacity="0.55"/><ellipse cx="288" cy="246" rx="23" ry="13" fill="#F7A1B6" stroke="none" opacity="0.55"/>
<path d="M193 232 C193 227 207 227 207 232 C207 236 202 239 200 239 C198 239 193 236 193 232 Z" fill="#F28AA5" stroke-width="2.5"/>
<path d="M182 246 C184 274 216 274 218 246 C206 251 194 251 182 246 Z" fill="#8C2F45" stroke-width="3"/>
<path d="M134 305 C112 335 116 380 146 400 C168 408 182 392 172 378 C160 360 156 335 160 312 Z" fill="#FBF9FE"/>
<path d="M266 316 C300 304 324 282 338 250 C344 232 368 234 366 254 C360 290 326 326 284 342 Z" fill="#FBF9FE"/>
{hat}</g></svg>"""

PARTY_HAT = """<path d="M162 120 L196 26 L242 116 C216 126 186 128 162 120 Z" fill="#9B8CFF" stroke-width="3.5"/>
<path d="M176 82 L214 80 L222 96 L170 100 Z" fill="#F6C343" stroke="none"/><path d="M186 56 L206 55 L211 66 L182 68 Z" fill="#E0405F" stroke="none"/>
<circle cx="196" cy="24" r="12" fill="#E0405F" stroke-width="3"/>
"""

_OUTLINE = "#2E2633"
_BALLOON = "M0 -34 C20 -34 30 -18 30 0 C30 20 14 36 0 40 C-14 36 -30 20 -30 0 C-30 -18 -20 -34 0 -34 Z"


def _balloons_svg() -> str:
    """Three balloons with knots, shine and strings (same as the app's PartyDecor)."""
    balloons = [(34, 44, "#E0405F"), (86, 36, "#9B8CFF"), (60, 70, "#F6C343")]
    strings = "".join(
        f'<path d="M{x} {y + 44} C{x + 8} {y + 70} 56 132 60 168" fill="none" stroke="#DDE6BE" stroke-width="1.6"/>'
        for x, y, _ in balloons
    )
    bodies = "".join(
        f'<g transform="translate({x} {y})"><path d="{_BALLOON}" fill="{color}" stroke="{_OUTLINE}" stroke-width="3"/>'
        f'<ellipse cx="-11" cy="-14" rx="5" ry="10" fill="#fff" opacity="0.55" transform="rotate(-20 -11 -14)"/>'
        f'<path d="M-5 45 L5 45 L0 39 Z" fill="{color}" stroke="{_OUTLINE}" stroke-width="2"/></g>'
        for x, y, color in balloons
    )
    return f'<svg class="balloons" viewBox="0 0 120 170" width="84" height="119" aria-hidden="true">{strings}{bodies}</svg>'


CAKE_SVG = """<svg class="cake" viewBox="0 0 120 120" width="92" height="92" aria-hidden="true">
<ellipse cx="60" cy="110" rx="56" ry="7" fill="#E6ECD3" stroke="#2E2633" stroke-width="2.5"/>
<rect x="12" y="66" width="96" height="42" rx="8" fill="#F7F2E8" stroke="#2E2633" stroke-width="3"/>
<path d="M12 76 C12 68 16 66 20 66 L100 66 C104 66 108 68 108 76 C102 76 102 86 96 86 C90 86 90 76 84 76 C78 76 78 88 72 88 C66 88 66 76 60 76 C54 76 54 86 48 86 C42 86 42 76 36 76 C30 76 30 88 24 88 C18 88 18 76 12 76 Z" fill="#E0405F" stroke="#2E2633" stroke-width="2.5" stroke-linejoin="round"/>
<circle cx="30" cy="98" r="2.6" fill="#F6C343"/><circle cx="50" cy="101" r="2.6" fill="#2D6FD1"/><circle cx="70" cy="97" r="2.6" fill="#9B8CFF"/><circle cx="90" cy="101" r="2.6" fill="#1F9E6B"/>
<rect x="28" y="38" width="64" height="30" rx="7" fill="#F6C9D5" stroke="#2E2633" stroke-width="3"/>
<path d="M28 46 C28 40 31 38 35 38 L85 38 C89 38 92 40 92 46 C87 46 87 54 82 54 C77 54 77 46 72 46 C67 46 67 56 62 56 C57 56 57 46 52 46 C47 46 47 54 42 54 C37 54 37 46 28 46 Z" fill="#fff" stroke="#2E2633" stroke-width="2.5" stroke-linejoin="round"/>
<rect x="41" y="20" width="6" height="18" rx="2" fill="#9B8CFF" stroke="#2E2633" stroke-width="2"/><path d="M44 5 C48 11 49 15 44 18 C39 15 40 11 44 5 Z" fill="#F6C343" stroke="#E07A22" stroke-width="1.5"/>
<rect x="57" y="20" width="6" height="18" rx="2" fill="#F6C343" stroke="#2E2633" stroke-width="2"/><path d="M60 5 C64 11 65 15 60 18 C55 15 56 11 60 5 Z" fill="#F6C343" stroke="#E07A22" stroke-width="1.5"/>
<rect x="73" y="20" width="6" height="18" rx="2" fill="#2D6FD1" stroke="#2E2633" stroke-width="2"/><path d="M76 5 C80 11 81 15 76 18 C71 15 72 11 76 5 Z" fill="#F6C343" stroke="#E07A22" stroke-width="1.5"/>
</svg>"""

CONFETTI_SVG = """<svg class="confetti" viewBox="0 0 390 420" preserveAspectRatio="none" aria-hidden="true">
<g><rect x="40" y="90" width="12" height="6" rx="2" fill="#F6C343" transform="rotate(20 46 93)"/>
<rect x="330" y="80" width="12" height="6" rx="2" fill="#E0405F" transform="rotate(-30 336 83)"/>
<rect x="60" y="200" width="12" height="6" rx="2" fill="#9B8CFF" transform="rotate(40 66 203)"/>
<rect x="320" y="190" width="12" height="6" rx="2" fill="#E07A22" transform="rotate(-40 326 193)"/>
<rect x="300" y="130" width="12" height="6" rx="2" fill="#F6C343" transform="rotate(60 306 133)"/>
<rect x="90" y="150" width="12" height="6" rx="2" fill="#1F9E6B" transform="rotate(-60 96 153)"/>
<rect x="200" y="300" width="12" height="6" rx="2" fill="#2D6FD1" transform="rotate(15 206 303)"/>
<circle cx="120" cy="110" r="4" fill="#9B8CFF"/><circle cx="270" cy="220" r="3" fill="#F6C343"/>
<circle cx="210" cy="96" r="3" fill="#E0405F"/><circle cx="40" cy="260" r="3" fill="#F6C343"/></g>
</svg>"""

_STYLE = """
body{margin:0;background:#F7F9EA;color:#1F2A14;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:480px;margin:0 auto;padding-bottom:24px}
.hero{background:#2F3A1C;color:#F7F9EA;padding:12px 16px 26px;text-align:center}
.top{display:flex;justify-content:space-between;align-items:center}
.brand{font-weight:800;font-size:18px}
.langs{display:flex;background:#1F2A14;border-radius:999px;padding:3px}
.langs a{min-height:36px;display:flex;align-items:center;padding:0 12px;border-radius:999px;color:#F7F9EA;text-decoration:none;font-size:13px;font-weight:800}
.langs a[aria-current=true]{background:#F7F9EA;color:#1F2A14}
.eyebrow{margin:18px 0 6px;font-size:12px;font-weight:800;letter-spacing:1px;color:#F6C343}
h1{margin:0;font-size:29px;line-height:34px}
.from{margin:6px 0 0;color:#DDE6BE;font-size:15px}
.hero{position:relative;overflow:hidden}
.confetti{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:0}
.hero>*:not(.confetti){position:relative;z-index:1}
.stage{position:relative;display:flex;justify-content:center;align-items:flex-end;gap:0;margin-top:8px}
.stage .balloons{margin-right:-6px;margin-bottom:40px}
.stage .cake{margin-left:-8px;margin-bottom:4px}
.card{margin:-18px 16px 0;position:relative;background:#fff;border-radius:22px;padding:14px;box-shadow:0 4px 16px rgba(31,42,20,.12)}
.play{display:flex;align-items:center;gap:14px;background:#FFF1E2;border-radius:18px;padding:10px 12px}
.play button{width:64px;height:64px;flex:none;border-radius:32px;border:0;background:#E07A22;color:#1F2A14;font-size:24px;cursor:pointer;box-shadow:0 0 0 6px rgba(224,122,34,.25);animation:pulse 1.6s ease-in-out infinite}
.play button.on{animation:none;box-shadow:0 0 0 6px rgba(224,122,34,.45)}
.play strong{font-size:18px}
@keyframes pulse{0%,100%{box-shadow:0 0 0 6px rgba(224,122,34,.25)}50%{box-shadow:0 0 0 12px rgba(224,122,34,.12)}}
.wish{margin:12px 0 0;font-size:17px;line-height:24px;font-weight:700}
.sender{margin:8px 0 0;font-size:14px;font-weight:800;color:#4A5E17}
.thanks{margin:18px 16px 0;background:#2F3A1C;color:#F7F9EA;border-radius:22px;padding:16px}
.thanks h2{margin:0 0 10px;font-size:18px}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips button{min-height:44px;padding:0 14px;border-radius:999px;border:0;background:#F7F9EA;color:#1F2A14;font-size:15px;font-weight:800;cursor:pointer}
.done{margin:0;font-weight:800;color:#F6C343}
.cta{margin:16px;background:#FCE3CC;border-radius:22px;padding:18px}
.cta h2{margin:0 0 8px;font-size:20px;line-height:25px}
.cta p{margin:0 0 10px;font-size:14px}
.cta a{height:50px;border-radius:14px;background:#1F2A14;color:#F7F9EA;font-weight:800;display:flex;align-items:center;justify-content:center;text-decoration:none}
"""


def _find(db: Session, token: str) -> BirthdaySurprise | None:
    if not token or len(token) > 64:
        return None
    return db.scalars(select(BirthdaySurprise).where(BirthdaySurprise.token == token)).first()


def _language(requested: str | None, fallback: str) -> str:
    return requested if requested in LANGUAGES else fallback


def _missing_page(lang: str) -> HTMLResponse:
    t = TEXT[lang]
    html = (
        f'<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8">'
        f'<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>Remi</title><style>{_STYLE}</style></head><body><main>"
        f'<div class="hero"><p class="brand">Remi</p><h1>{escape(t["missing"])}</h1></div>'
        f"</main></body></html>"
    )
    return HTMLResponse(html, status_code=404)


@router.get("/card.png", include_in_schema=False)
def card_image() -> FileResponse:
    """The party picture in link previews (Telegram, WhatsApp...). Same for every surprise."""
    return FileResponse(
        CARD_IMAGE, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"}
    )


@router.get("/{token}", response_class=HTMLResponse, include_in_schema=False)
def surprise_page(
    token: str,
    request: Request,
    lang: str | None = None,
    db: Session = Depends(get_db),
    provider: TTSProvider | None = Depends(get_tts_provider),
) -> Response:
    """The birthday page itself, in Uzbek, Russian or English."""
    surprise = _find(db, token)
    if surprise is None:
        return _missing_page(_language(lang, "uz"))
    language = _language(lang, surprise.language)
    t = TEXT[language]
    name = escape(surprise.birthday.name)
    sender = escape(surprise.sender_name or t["friend"])
    langs = "".join(
        f'<a href="?lang={code}" aria-current="{"true" if code == language else "false"}">'
        f"{label}</a>"
        for code, label in (("uz", "O‘zbekcha"), ("ru", "Русский"), ("en", "English"))
    )
    if surprise.thank_text:
        thanks_body = f'<p class="done">{escape(t["already"])}</p>'
    else:
        chips = "".join(
            f'<button type="button" data-text="{escape(chip)}">{escape(chip)}</button>'
            for chip in t["chips"].split("|")
        )
        thanks_body = (
            f'<div class="chips" id="chips">{chips}</div><p class="done" id="thanked" hidden></p>'
        )
    festive = surprise.style in ("party", "cake")
    remi = REMI_SVG.replace("{hat}", PARTY_HAT if festive else "")
    confetti = CONFETTI_SVG if festive else ""
    balloons = _balloons_svg() if surprise.style == "cake" else ""
    cake = CAKE_SVG if surprise.style == "cake" else ""
    settings = get_settings()
    download = settings.APP_DOWNLOAD_URL
    base = (settings.PUBLIC_BASE_URL or str(request.base_url)).rstrip("/")
    preview_title = escape(t["title"].format(name=surprise.birthday.name))
    preview_text = escape(
        f"{t['from'].format(sender=surprise.sender_name or t['friend'])}. {t['preview']}"
    )
    cta_button = f'<a href="{escape(download)}">{escape(t["cta"])}</a>' if download else ""
    # Text the script needs, as JSON (never inserted as HTML).
    script_text = json.dumps(
        {
            "token": token,
            "wish": surprise.wish,
            "lang": language,
            "play": t["play"],
            "playing": t["playing"],
            "sent": t["sent"],
            "error": t["error"],
            # Remi's own voice is on; otherwise the browser's voice reads the wish.
            "voice": provider is not None,
            "silent": SILENT_WAV,
        }
    ).replace("<", "\\u003c")
    html = f"""<!DOCTYPE html>
<html lang="{language}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>{preview_title}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Remi">
<meta property="og:title" content="{preview_title}">
<meta property="og:description" content="{preview_text}">
<meta property="og:image" content="{escape(base)}/s/card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<style>{_STYLE}</style></head>
<body><main>
<div class="hero">{confetti}
  <div class="top"><span class="brand">Remi</span><nav class="langs" aria-label="Language">{langs}</nav></div>
  <p class="eyebrow">{escape(t["eyebrow"])}</p>
  <h1>{escape(t["title"]).format(name=name)}</h1>
  <p class="from">{escape(t["from"]).format(sender=sender)}</p>
  <div class="stage">{balloons}{remi}{cake}</div>
</div>
<section class="card">
  <div class="play"><button type="button" id="play" aria-label="{escape(t["play"])}">&#9654;</button>
  <strong id="playText">{escape(t["play"])}</strong></div>
  <p class="wish">“{escape(surprise.wish)}”</p>
  <p class="sender">— {sender}</p>
</section>
<section class="thanks"><h2>{escape(t["thanks_title"])}</h2>{thanks_body}</section>
<section class="cta"><h2>{escape(t["cta_title"])}</h2><p>{escape(t["cta_sub"])}</p>{cta_button}</section>
</main>
<script>
const S = {script_text};
const playText = document.getElementById('playText');
const speakWish = (done) => {{
  if (!('speechSynthesis' in window)) {{ done(); return; }}
  const u = new SpeechSynthesisUtterance(S.wish);
  u.lang = {{uz: 'uz-UZ', ru: 'ru-RU', en: 'en-US'}}[S.lang];
  u.onend = done;
  speechSynthesis.speak(u);
}};
// One tap plays the wish, the next tap stops it.
const playButton = document.getElementById('play');
let run = 0;
let audio = null;
const stopAll = () => {{
  run += 1;
  if (audio) {{ audio.pause(); audio = null; }}
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  playButton.innerHTML = '&#9654;';
  playButton.classList.remove('on');
  playText.textContent = S.play;
}};
playButton.addEventListener('click', async () => {{
  if (playButton.classList.contains('on')) {{ stopAll(); return; }}
  const mine = ++run;
  playButton.classList.add('on');
  playButton.innerHTML = '&#9632;';
  playText.textContent = S.playing;
  const done = () => {{ if (run === mine) stopAll(); }};
  if (!S.voice) {{
    // No natural voice on the server: speak right away (phones need it from the tap).
    fetch('/s/' + encodeURIComponent(S.token) + '/played', {{method: 'POST'}});
    speakWish(done);
    return;
  }}
  // Start a player from the tap itself, then give it Remi's voice once loaded.
  const player = new Audio(S.silent);
  audio = player;
  player.play().catch(() => {{}});
  try {{
    const res = await fetch('/s/' + encodeURIComponent(S.token) + '/audio');
    if (!res.ok) throw new Error('no audio');
    const blob = await res.blob();
    if (run !== mine) return;
    player.src = URL.createObjectURL(blob);
    player.onended = done;
    await player.play();
  }} catch (e) {{
    if (run === mine) speakWish(done);
  }}
}});
const chips = document.getElementById('chips');
if (chips) chips.addEventListener('click', async (event) => {{
  const button = event.target.closest('button');
  if (!button) return;
  const thanked = document.getElementById('thanked');
  const res = await fetch('/s/' + encodeURIComponent(S.token) + '/thanks', {{
    method: 'POST', headers: {{'Content-Type': 'application/json'}},
    body: JSON.stringify({{text: button.dataset.text}}),
  }});
  thanked.hidden = false;
  if (res.ok || res.status === 409) {{ chips.remove(); thanked.textContent = S.sent; }}
  else {{ thanked.textContent = S.error; }}
}});
</script>
</body></html>"""
    return HTMLResponse(
        html,
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


@router.get(
    "/{token}/audio",
    response_class=Response,
    include_in_schema=False,
)
def surprise_audio(
    token: str,
    db: Session = Depends(get_db),
    provider: TTSProvider | None = Depends(get_tts_provider),
) -> Response:
    """Remi saying the wish. Counts as a play. 503 makes the page use the browser voice."""
    surprise = _find(db, token)
    if surprise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Surprise not found")
    surprise.play_count += 1
    db.commit()
    # A saved recording plays even when new speech can't be made.
    if surprise.audio is not None:
        return Response(content=surprise.audio, media_type="audio/wav")
    if provider is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Natural voice is turned off")
    occasion = SURPRISE_OCCASION.get(surprise.style, "birthday_simple")
    try:
        # The sender's "Hear Remi say it" preview is usually still in memory.
        voice = surprise.voice if surprise.voice in VOICES else "woman_cheerful"
        audio, _ = clips.speak(db, provider, surprise.wish, voice, occasion)
    except TTSError as exc:
        logger.warning("surprise_speech_failed error=%s", exc)
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Natural voice is unavailable right now"
        ) from exc
    # Every later play, by anyone, reuses it.
    surprise.audio = audio
    db.commit()
    return Response(content=audio, media_type="audio/wav")


@router.post("/{token}/played", status_code=status.HTTP_204_NO_CONTENT, include_in_schema=False)
def surprise_played(token: str, db: Session = Depends(get_db)) -> Response:
    """Count a play when the page reads the wish with the browser's own voice."""
    surprise = _find(db, token)
    if surprise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Surprise not found")
    surprise.play_count += 1
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{token}/thanks",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    include_in_schema=False,
)
def send_thanks(token: str, payload: ThanksCreate, db: Session = Depends(get_db)) -> Response:
    """The friend's thank-you. Only one per surprise."""
    surprise = _find(db, token)
    if surprise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Surprise not found")
    if surprise.thank_text is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Thank-you already sent")
    surprise.thank_text = payload.text
    surprise.thanked_at = datetime.now(UTC)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
