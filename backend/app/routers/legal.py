"""Public pages the app stores require: privacy policy and account deletion.

Served by the API itself so they have a stable HTTPS URL (Railway's domain
until a custom domain exists). Keep the policy in step with what the app does.
"""

from html import escape

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

from app.config import get_settings

router = APIRouter(tags=["Legal"])

POLICY_UPDATED = "December 21, 2026"

_STYLE = """
  body { margin: 0; background: #A5B27D; color: #1F2A14;
         font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 760px; margin: 24px auto; padding: 28px 24px; background: #F7F9EA;
         border-radius: 16px; }
  h1 { font-size: 28px; margin: 0 0 4px; } h2 { font-size: 19px; margin-top: 28px; }
  .muted { color: #6B7752; font-size: 14px; } a { color: #4A5E17; }
  li { margin: 4px 0; }
  label { display: block; margin: 14px 0 4px; font-weight: 600; }
  input[type=email], input[type=password] { width: 100%; box-sizing: border-box; padding: 12px;
         border: 1px solid #C7CFAE; border-radius: 10px; font-size: 16px; background: #fff; }
  button { margin-top: 18px; width: 100%; padding: 14px; border: 0; border-radius: 12px;
         background: #B4532F; color: #fff; font-size: 16px; font-weight: 700; cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
  .check { display: flex; gap: 8px; align-items: flex-start; font-weight: 400; }
  #result { margin-top: 16px; font-weight: 600; }
"""


def _page(title: str, body: str) -> HTMLResponse:
    name = escape(get_settings().APP_DISPLAY_NAME)
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)} · {name}</title><style>{_STYLE}</style></head>
<body><main>{body}</main></body></html>"""
    return HTMLResponse(html, headers={"Cache-Control": "public, max-age=3600"})


def _contact_html() -> str:
    email = get_settings().PRIVACY_CONTACT_EMAIL
    if email:
        safe = escape(email)
        return f'email <a href="mailto:{safe}">{safe}</a>'
    return "use the account settings in the app"


@router.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
def privacy_policy() -> HTMLResponse:
    name = escape(get_settings().APP_DISPLAY_NAME)
    contact = _contact_html()
    body = f"""
<h1>{name} Privacy Policy</h1>
<p class="muted">Last updated: {POLICY_UPDATED}</p>
<p>{name} (VoiceTodo) is a voice-first reminder app: you tell Remi what to do and when, and it
keeps your list and reminds you. This policy explains what data the app uses, why, and how you
can delete it.</p>

<h2>What we collect</h2>
<ul>
  <li><b>Account:</b> your email address, an optional display name and your timezone. Your
  password is stored only as a secure hash (Argon2), never in readable form.</li>
  <li><b>Tasks:</b> what you save: title, notes, due time, repeat rule, category, status, when you
  completed it, the sentence you said to create it and how confident Remi was.</li>
  <li><b>Friends' birthdays:</b> names and birthdays you add (day and month only, never the
  year). When you send a birthday surprise, its wish, your display name, how often it was played
  and the friend's thank-you are stored. Anyone with the surprise link can open that page, so
  share it only with your friend; deleting the birthday makes the link stop working.</li>
  <li><b>Remi's wardrobe:</b> the look you picked for Remi and the items you own.</li>
  <li><b>Purchases:</b> what you bought (a wardrobe item or a birthday surprise), its price, an
  order number and the payment status. You pay on Payme's or CLICK's own page: <b>we never see
  or store your card number</b>. They send us only the order number, the amount and whether
  the payment went through.</li>
  <li><b>Technical logs:</b> request type, time, errors and your account ID, used to keep the
  service working. Logs do not contain what you say or your task text.</li>
</ul>
<p>We do not collect your contacts, location, photos or advertising identifiers.</p>

<h2>Microphone and speech</h2>
<ul>
  <li>The microphone is used <b>only while you are talking to Remi</b>, after you tap it. Remi
  does not listen in the background.</li>
  <li>Speech is turned into text by your device's speech service (for example Google on
  Android or Apple on iPhone), which may process the audio under its own privacy policy.
  <b>We never receive or store recordings of your voice.</b></li>
  <li>The resulting text is sent to our server so Remi can understand it.</li>
</ul>

<h2>AI processing by Google Gemini</h2>
<ul>
  <li><b>Understanding requests:</b> most sentences are understood by our own rules. When they
  are unsure, the text of your request, your timezone and the current time are sent to the
  Google Gemini API, which only interprets them. Nothing is saved until you confirm.</li>
  <li><b>Natural voice:</b> if "Natural voice" is on, the text of Remi's reply (which can include
  your task titles) is sent to Google Gemini to create the spoken audio. The audio is kept
  briefly in our server's memory and on your device so repeated phrases play instantly. Turn
  Natural voice off to use your phone's built-in voice instead; then reply text is not sent.</li>
  <li>Google processes this data under the Gemini API terms. During testing the app may use
  Google's free tier, where Google may use the content to improve its products. Before public
  release we switch to the paid tier, where it does not.</li>
</ul>

<h2>Stored on your device</h2>
<p>Your task list is cached so the app works offline, and tasks you add offline wait in a
local queue until you are back online. Sign-in tokens are kept in the device's secure storage.
Voice settings are stored locally. Signing out clears the cached tasks; uninstalling removes
everything.</p>

<h2>How we use and share data</h2>
<ul>
  <li>Only to provide {name}'s features: your list, reminders, planning, voice and progress.</li>
  <li><b>No ads, no selling, no profiling.</b> We never sell or rent your data.</li>
  <li>We share data only with providers that run the service for us: our hosting provider
  (servers and database), Google (speech-to-text on your device, Gemini AI), and Payme or
  CLICK when you buy something (only the order number and amount).</li>
</ul>

<h2>Keeping and deleting your data</h2>
<ul>
  <li>Your data is kept while you have an account.</li>
  <li><b>Delete your account any time:</b> in the app go to <i>Settings → your profile →
  Delete account</i>, or use the <a href="/account/delete">account deletion page</a>.</li>
  <li>Deletion is immediate and permanent: your account, all tasks and all sign-in sessions are
  removed from our database,
  including birthdays, surprises, wardrobe items and orders. Payment records (order number,
  amount, date and status, with nothing linking them to you) are kept as the law requires for
  accounting. Technical logs, which contain no task text, expire within 30 days.</li>
</ul>

<h2>Security</h2>
<p>Data travels over HTTPS. Passwords are hashed, sign-in tokens expire and rotate, and each
account can only read its own tasks.</p>

<h2>Children</h2>
<p>{name} is not directed at children under 13, and we do not knowingly collect their data.</p>

<h2>Your choices</h2>
<p>You can view and edit your profile and tasks in the app, turn Natural voice off, and delete
your account. For any privacy question, {contact}.</p>

<h2>Changes</h2>
<p>If this policy changes, we will update the date above and, for important changes, tell you in
the app.</p>
"""
    return _page("Privacy Policy", body)


@router.get("/account/delete", response_class=HTMLResponse, include_in_schema=False)
def account_deletion_page() -> HTMLResponse:
    name = escape(get_settings().APP_DISPLAY_NAME)
    body = f"""
<h1>Delete your {name} account</h1>
<p>This permanently deletes your account, all your tasks and all sign-in sessions. It cannot
be undone. You can also do this in the app: <i>Settings → your profile → Delete account</i>.</p>
<form id="form">
  <label for="email">Email</label>
  <input id="email" type="email" autocomplete="email" required>
  <label for="password">Password</label>
  <input id="password" type="password" autocomplete="current-password" required>
  <label class="check"><input id="sure" type="checkbox" required>
    I understand my account and tasks will be deleted permanently.</label>
  <button id="submit" type="submit">Delete my account</button>
</form>
<p id="result" role="status"></p>
<p class="muted">See the <a href="/privacy">privacy policy</a> for what is stored.</p>
<script>
const form = document.getElementById('form');
const result = document.getElementById('result');
const button = document.getElementById('submit');
async function post(path, body, token) {{
  const headers = {{ 'Content-Type': 'application/json' }};
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch(path, {{ method: 'POST', headers, body: JSON.stringify(body) }});
}}
form.addEventListener('submit', async (event) => {{
  event.preventDefault();
  button.disabled = true;
  result.textContent = 'Deleting…';
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  try {{
    const login = await post('/api/v1/auth/login', {{ email, password }});
    if (!login.ok) throw new Error('Email or password is incorrect.');
    const session = await login.json();
    const removed = await post('/api/v1/me/delete', {{ password }}, session.tokens.access_token);
    if (removed.status !== 204) throw new Error('Could not delete the account. Try again later.');
    form.remove();
    result.textContent = 'Your account and all its data have been deleted.';
  }} catch (error) {{
    result.textContent = error.message;
    button.disabled = false;
  }}
}});
</script>
"""
    return _page("Delete account", body)
