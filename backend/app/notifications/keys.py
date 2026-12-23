"""Make a VAPID key pair for web push: `python -m app.notifications.keys`.

Put both lines in backend/.env (and in Render's Environment). The private key is
a secret: never commit it. Changing the keys signs everyone out of reminders
(their browsers must turn reminders on again).
"""

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid.utils import b64urlencode


def make_keys() -> tuple[str, str]:
    """Return (public, private) as base64url: the public key in uncompressed form,
    the private key as its raw 32 bytes (the format browsers and pywebpush use)."""
    key = ec.generate_private_key(ec.SECP256R1())
    public = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    private = key.private_numbers().private_value.to_bytes(32, "big")
    return b64urlencode(public), b64urlencode(private)


if __name__ == "__main__":
    public_key, private_key = make_keys()
    print(f"VAPID_PUBLIC_KEY={public_key}")
    print(f"VAPID_PRIVATE_KEY={private_key}")
