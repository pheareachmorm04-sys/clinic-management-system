"""Dynamic Role-Based Access Control (RBAC) & Menu Visibility enforcement."""

import json
from pathlib import Path
from typing import Any, Dict, Set

from .config import DEFAULT_ROLE_MENUS, MENU_DEFINITIONS, ROLE_PERMISSIONS
from .database import DB_PATH, db_session


def get_role_config(role: str, db_path: Path = DB_PATH) -> Dict[str, Any]:
    """Load role permissions and menu visibility from SQLite, falling back to defaults."""
    try:
        with db_session(db_path) as conn:
            row = conn.execute("SELECT * FROM roles WHERE name = ?", (role,)).fetchone()
            if row:
                perms = set(json.loads(row["permissions_json"] or "[]"))
                menus = json.loads(row["menus_json"] or "{}")
                # Ensure every defined menu key exists as bool (with fallback from legacy 'users-roles')
                legacy_ur = bool(menus.get("users-roles", False))
                normalized_menus = {}
                for m in MENU_DEFINITIONS:
                    k = m["key"]
                    if k in menus:
                        normalized_menus[k] = bool(menus[k])
                    elif k in ("users", "roles", "branding", "api_keys", "workflow", "backup"):
                        normalized_menus[k] = legacy_ur or (role == "Admin" and k in ("branding", "api_keys", "workflow", "backup"))
                    elif k == "appointments":
                        normalized_menus[k] = True
                    else:
                        normalized_menus[k] = False
                return {
                    "name": row["name"],
                    "description": row["description"] or "",
                    "permissions": perms,
                    "menus": normalized_menus,
                    "is_system": bool(row["is_system"]),
                }
    except Exception:
        pass

    default_perms = set(ROLE_PERMISSIONS.get(role, set()))
    default_menus = dict(
        DEFAULT_ROLE_MENUS.get(
            role,
            {m["key"]: (m["key"] == "dashboard") for m in MENU_DEFINITIONS},
        )
    )
    return {
        "name": role,
        "description": "",
        "permissions": default_perms,
        "menus": default_menus,
        "is_system": role in ROLE_PERMISSIONS,
    }


def get_role_permissions(role: str, db_path: Path = DB_PATH) -> Set[str]:
    return get_role_config(role, db_path)["permissions"]


def has_permission(role: str, permission: str, db_path: Path = DB_PATH) -> bool:
    perms = get_role_permissions(role, db_path)
    if permission in perms:
        return True
    # Map standard users/roles write/delete keys seamlessly to users:manage
    if permission == "users:manage" and ({"users:write", "users:delete", "roles:write", "roles:delete"} & perms):
        return True
    # Allow api_keys:write / users:manage to configure API keys
    if permission == "api_keys:write" and "users:manage" in perms:
        return True
    if permission == "api_keys:read" and ({"api_keys:write", "users:manage"} & perms):
        return True
    if permission == "workflow:write" and "users:manage" in perms:
        return True
    if permission == "workflow:read" and ({"workflow:write", "users:manage"} & perms):
        return True
    if permission == "backup:write" and "users:manage" in perms:
        return True
    if permission == "backup:read" and ({"backup:write", "users:manage"} & perms):
        return True
    return False


def get_role_capabilities(role: str, db_path: Path = DB_PATH) -> Dict[str, Any]:
    cfg = get_role_config(role, db_path)
    perms = cfg["permissions"]
    return {
        "role": role,
        "menus": cfg["menus"],
        "permissions": sorted(perms),
        "canReadPatients": "patients:read" in perms,
        "canWritePatients": "patients:write" in perms,
        "canDeletePatients": "patients:delete" in perms,
        "canReadAppointments": bool({"appointments:read", "patients:read"} & perms),
        "canWriteAppointments": bool({"appointments:write", "patients:write"} & perms),
        "canDeleteAppointments": bool({"appointments:delete", "patients:delete"} & perms),
        "canReadResults": "results:read" in perms,
        "canWriteResults": "results:write" in perms,
        "canDeleteResults": "results:delete" in perms,
        "canAutoReadResults": "results:auto_read" in perms,
        "canReadReports": "reports:read" in perms,
        "canWriteReports": "reports:write" in perms,
        "canDeleteReports": "reports:delete" in perms,
        "canImportExcel": "import:excel" in perms,
        "canRunOCR": "ocr:extract" in perms,
        "canViewAnalytics": "analytics:read" in perms,
        "canManageUsers": bool({"users:manage", "users:write", "roles:write"} & perms),
        "canWriteBranding": bool({"branding:write", "users:manage"} & perms),
        "canManageApiKeys": bool({"api_keys:write", "users:manage"} & perms),
        "canManageWorkflow": bool({"workflow:read", "workflow:write", "users:manage"} & perms),
        "canManageBackup": bool({"backup:read", "backup:write", "users:manage"} & perms),
    }
