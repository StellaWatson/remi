"""Web push notifications: task reminders and birthday notices.

The server decides when something is due (see dispatch.py) and sends it to every
browser the user turned reminders on in (see sender.py). A browser can't schedule
a notification for later on its own, so this is the only path for the web app.
"""
