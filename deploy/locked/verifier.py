"""Generate a salted Worker verifier. The password is read without echo."""
from base64 import b64encode
from getpass import getpass
from hashlib import pbkdf2_hmac
from secrets import token_bytes


def verifier(password):
    if not password:
        raise ValueError("Empty password")
    salt = token_bytes(16)
    key = pbkdf2_hmac("sha256", password.encode(), salt, 100_000)
    return ".".join(b64encode(value).decode() for value in (salt, key))


if __name__ == "__main__":
    import sys
    if sys.stdout.isatty():
        sys.exit("Pipe the verifier directly into the Worker secret command.")
    print(verifier(getpass("Password (hidden): ")))
