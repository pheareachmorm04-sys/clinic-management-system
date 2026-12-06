"""Password hashing (PBKDF2-SHA256) and session token helpers."""

import hashlib
import hmac
import secrets

PBKDF2_ITERATIONS = 200_000
SESSION_TTL_HOURS = 12
REMEMBER_SESSION_TTL_DAYS = 30
MIN_PASSWORD_LENGTH = 6

# Initial demo passwords for the seeded accounts (change them in Settings > User).
DEFAULT_PASSWORDS = {
    "admin": "Admin@123",
    "doctor": "Doctor@123",
    "nurse": "Nurse@123",
    "labtech": "LabTech@123",
}


def hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return digest.hex(), salt.hex()


def verify_password(password: str, hash_hex: str | None, salt_hex: str | None) -> bool:
    if not hash_hex or not salt_hex:
        return False
    candidate, _ = hash_password(password, salt_hex)
    return hmac.compare_digest(candidate, hash_hex)


def new_session_token() -> str:
    return secrets.token_urlsafe(32)
