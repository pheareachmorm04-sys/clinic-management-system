"""Application configuration, constants, menus, and default RBAC permission matrix."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# Auto-load local .env file if present (gitignored; system/Railway env vars take precedence)
for _env_file in (BASE_DIR / ".env", BASE_DIR / "app" / ".env"):
    if _env_file.exists():
        for _line in _env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            _s = _line.strip()
            if not _s or _s.startswith("#") or "=" not in _s:
                continue
            _k, _v = _s.split("=", 1)
            _k = _k.strip()
            _v = _v.strip().strip('"').strip("'")
            if _k:
                os.environ.setdefault(_k, _v)

_vol = (os.environ.get("RAILWAY_VOLUME_MOUNT_PATH") or "").strip()
DATA_DIR = Path(os.environ.get("DATA_DIR") or (_vol if _vol else str(BASE_DIR / "data")))
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR") or (str(Path(_vol) / "uploads") if _vol else str(BASE_DIR / "uploads")))
STATIC_DIR = BASE_DIR / "static"
DB_PATH = DATA_DIR / "clinic.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_GENDERS = ("Male", "Female", "Other")
ALLOWED_PATIENT_TYPES = ("Home", "Work")
ALLOWED_BLOOD_GROUPS = ("O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-")
ALLOWED_STATUSES = ("Normal", "High", "Low", "Critical")
ALLOWED_REPORT_TYPES = ("X-Ray", "CT Scan", "MRI", "Ultrasound", "ECG", "Endoscopy", "Other", "Blood Test")
ALLOWED_FILE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".pdf"}
MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB

ALLOWED_APPOINTMENT_STAGES = (
    "Register",
    "Meet Doctor",
    "Consultant",
    "Test",
    "Waiting Result",
    "Discuss Result",
    "Give Medicine",
    "Finish",
)

WORKFLOW_FUNCTIONS = [
    {"key": "register", "label": "Register Patient & Point to Doctor", "button": "Edit / Point"},
    {"key": "doctor_checkup", "label": "Doctor Checkup & Consultation", "button": "Checkup"},
    {"key": "order_test", "label": "Doctor Order Test → Lab (+ Print)", "button": "Order Test"},
    {"key": "lab_testing", "label": "Lab & Testing (+ Auto-Read / Scan)", "button": "Lab / Testing"},
    {"key": "waiting_result", "label": "Waiting Result (Patient Sent Home)", "button": "Upload Result"},
    {"key": "discuss_result", "label": "Doctor Discuss Result (Post-Test Review)", "button": "Discuss Result"},
    {"key": "give_medicine", "label": "Doctor Give Medicine / Rx (+ Print)", "button": "Give Medicine"},
    {"key": "finish", "label": "Finish & Follow-up", "button": "Checkup"},
]

ALLOWED_WORKFLOW_FUNCTION_KEYS = {f["key"] for f in WORKFLOW_FUNCTIONS}

DEFAULT_WORKFLOW_STAGES = [
    {
        "stage_key": "register",
        "stage_name": "Register",
        "function_key": "register",
        "badge_tone": "info",
        "allowed_roles": ["Admin", "Receptionist", "Nurse", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "meet_doctor",
        "stage_name": "Meet Doctor",
        "function_key": "doctor_checkup",
        "badge_tone": "info",
        "allowed_roles": ["Admin", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "consultant",
        "stage_name": "Consultant",
        "function_key": "order_test",
        "badge_tone": "info",
        "allowed_roles": ["Admin", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "test",
        "stage_name": "Test",
        "function_key": "lab_testing",
        "badge_tone": "Low",
        "allowed_roles": ["Admin", "Lab Technician", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "waiting_result",
        "stage_name": "Waiting Result",
        "function_key": "waiting_result",
        "badge_tone": "High",
        "allowed_roles": ["Admin", "Lab Technician", "Receptionist", "Nurse", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "discuss_result",
        "stage_name": "Discuss Result",
        "function_key": "discuss_result",
        "badge_tone": "info",
        "allowed_roles": ["Admin", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "give_medicine",
        "stage_name": "Give Medicine",
        "function_key": "give_medicine",
        "badge_tone": "info",
        "allowed_roles": ["Admin", "Doctor", "Nurse"],
        "allowed_users": [],
        "is_active": True,
    },
    {
        "stage_key": "finish",
        "stage_name": "Finish",
        "function_key": "finish",
        "badge_tone": "Normal",
        "allowed_roles": ["Admin", "Doctor"],
        "allowed_users": [],
        "is_active": True,
    },
]

# All sidebar menu items that roles can Hide or Open
MENU_DEFINITIONS = [
    {"key": "dashboard", "label": "Dashboard"},
    {"key": "patients", "label": "Patients"},
    {"key": "appointments", "label": "Appointments"},
    {"key": "results", "label": "Test Results"},
    {"key": "analytics", "label": "Analytics"},
    {"key": "users", "label": "Settings: User"},
    {"key": "roles", "label": "Settings: Role"},
    {"key": "branding", "label": "Settings: Branding"},
    {"key": "api_keys", "label": "Settings: API Keys"},
    {"key": "workflow", "label": "Settings: Workflow"},
    {"key": "backup", "label": "Settings: Backup & Restore"},
]

ALL_PERMISSION_KEYS = [
    # Standard Read / Create-Edit / Delete for every menu
    "dashboard:read", "dashboard:write", "dashboard:delete",
    "patients:read", "patients:write", "patients:delete",
    "appointments:read", "appointments:write", "appointments:delete",
    "results:read", "results:write", "results:delete",
    "reports:read", "reports:write", "reports:delete",
    "analytics:read", "analytics:write", "analytics:delete",
    "users:read", "users:write", "users:delete",
    "roles:read", "roles:write", "roles:delete",
    "branding:read", "branding:write", "branding:delete",
    "api_keys:read", "api_keys:write", "api_keys:delete",
    "workflow:read", "workflow:write", "workflow:delete",
    "backup:read", "backup:write", "backup:delete",
    # Built-in Special Keys
    "visits:read", "visits:write", "visits:delete",
    "import:excel", "ocr:extract", "results:auto_read", "users:manage",
]

# Default Role-Based Access Control (RBAC) Permission Matrix
ROLE_PERMISSIONS = {
    "Admin": set(ALL_PERMISSION_KEYS),
    "Doctor": {
        "dashboard:read",
        "patients:read", "patients:write",
        "appointments:read", "appointments:write",
        "results:read", "results:write", "results:delete", "results:auto_read",
        "reports:read", "reports:write",
        "analytics:read",
        "visits:read", "visits:write",
        "import:excel", "ocr:extract",
    },
    "Nurse": {
        "dashboard:read",
        "patients:read",
        "appointments:read", "appointments:write",
        "results:read",
        "reports:read",
        "visits:read",
        "analytics:read",
    },
    "Lab Technician": {
        "dashboard:read",
        "patients:read",
        "appointments:read", "appointments:write",
        "results:read", "results:write", "results:auto_read",
        "reports:read", "reports:write",
        "visits:read",
        "import:excel", "ocr:extract", "analytics:read",
    },
}

DEFAULT_ROLE_MENUS = {
    "Admin": {
        "dashboard": True, "patients": True, "appointments": True,
        "results": True, "reports": True, "analytics": True,
        "users": True, "roles": True, "branding": True, "api_keys": True, "workflow": True, "backup": True,
    },
    "Doctor": {
        "dashboard": True, "patients": True, "appointments": True,
        "results": True, "reports": True, "analytics": True,
        "users": False, "roles": False, "branding": False, "api_keys": False, "workflow": False, "backup": False,
    },
    "Nurse": {
        "dashboard": True, "patients": True, "appointments": True,
        "results": True, "reports": True, "analytics": True,
        "users": False, "roles": False, "branding": False, "api_keys": False, "workflow": False, "backup": False,
    },
    "Lab Technician": {
        "dashboard": True, "patients": True, "appointments": True,
        "results": True, "reports": True, "analytics": True,
        "users": False, "roles": False, "branding": False, "api_keys": False, "workflow": False, "backup": False,
    },
}

DEFAULT_ROLE_DESCRIPTIONS = {
    "Admin": "Full Control including User & Role Menu Management",
    "Doctor": "Read & Write patients, test results, reports, Excel & OCR",
    "Nurse": "Read Only clinical access",
    "Lab Technician": "Add & Edit test results, upload reports, Excel & OCR",
}

DEFAULT_USERS = [
    {"username": "admin", "full_name": "Dr. Admin Director", "role": "Admin", "email": "admin@clinic.local"},
    {"username": "doctor", "full_name": "Dr. Sokha Chan", "role": "Doctor", "email": "doctor@clinic.local"},
    {"username": "nurse", "full_name": "Nurse Dara Kim", "role": "Nurse", "email": "nurse@clinic.local"},
    {"username": "labtech", "full_name": "Tech Pisey Lim", "role": "Lab Technician", "email": "labtech@clinic.local"},
]
