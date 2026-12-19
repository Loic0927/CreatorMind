import hmac
import os
import re
import secrets

from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAX_REVIEWER_PASSWORD_LENGTH = 256
_HASH_PATTERN = re.compile(r"scrypt:([0-9a-f]{32}):([0-9a-f]{64})")


def _derive_password_key(password: str, salt: bytes) -> bytes:
    return Scrypt(salt=salt, length=32, n=2**15, r=8, p=3).derive(password.encode("utf-8"))


def generate_reviewer_password_hash(password: str) -> str:
    if not 1 <= len(password) <= MAX_REVIEWER_PASSWORD_LENGTH:
        raise ValueError(f"Password must be between 1 and {MAX_REVIEWER_PASSWORD_LENGTH} characters.")
    salt = secrets.token_bytes(16)
    digest = _derive_password_key(password, salt)
    return f"scrypt:{salt.hex()}:{digest.hex()}"


def reviewer_password_matches(email: str, password: str) -> bool:
    configured_email = os.getenv("REVIEWER_LOGIN_EMAIL", "").strip().lower()
    configured_hash = _HASH_PATTERN.fullmatch(os.getenv("REVIEWER_LOGIN_PASSWORD_HASH", "").strip())
    if not configured_email or configured_hash is None:
        return False

    salt, expected_key = (bytes.fromhex(part) for part in configured_hash.groups())
    # Perform the same password check for every email to avoid exposing the reviewer email through timing.
    email_matches = hmac.compare_digest(email.encode("utf-8"), configured_email.encode("utf-8"))
    password_matches = hmac.compare_digest(_derive_password_key(password, salt), expected_key)
    return email_matches and password_matches


def main() -> None:
    import getpass
    import sys
    import warnings

    if not sys.stdin.isatty():
        raise SystemExit("Run this command in an interactive terminal.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("Reviewer password (hidden): ")
        print(generate_reviewer_password_hash(password))
    except getpass.GetPassWarning:
        raise SystemExit("This terminal does not support hidden input.") from None
    except ValueError as exc:
        raise SystemExit(str(exc)) from None


if __name__ == "__main__":
    main()
