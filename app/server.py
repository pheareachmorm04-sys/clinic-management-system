"""Multi-threaded Python REST API & Static SPA Server (zero external dependencies)."""

import io
import json
import mimetypes
import re
import sqlite3
import tempfile
import time
import uuid
import zipfile
from datetime import date, datetime, timedelta
from email.parser import BytesParser
from email.policy import default as email_default_policy
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from .auth import get_role_capabilities, has_permission
from .r2_storage import (
    get_r2_status,
    is_r2_configured,
    r2_delete,
    r2_get_bytes,
    r2_list_objects,
    r2_put_bytes,
    restore_db_from_r2_if_missing,
    schedule_db_sync_to_r2,
    sync_all_uploads_to_r2,
    sync_db_to_r2,
)
from .security import (
    MIN_PASSWORD_LENGTH,
    REMEMBER_SESSION_TTL_DAYS,
    SESSION_TTL_HOURS,
    hash_password,
    new_session_token,
    verify_password,
)

SESSION_COOKIE = "clinic_session"
PUBLIC_API_PATHS = {"/health", "/api/login", "/api/logout", "/api/branding", "/api/branding/logo", "/api/branding/header-logo"}
REPORT_LOGO_TYPES = ("ordonnance", "prescription_demandee", "permission_letter", "lab_order", "visit_report")
DEFAULT_BRANDING = {
    "brand_name": "ClinicLab",
    "brand_subtitle": "Test Results System",
    "logo_text": "+",
    "primary_color": "#0078D4",
    "logo_file": "",
    "report_print_name": "",
    "print_header_logo_file": "",
    "print_header_logo_reports": "ordonnance,prescription_demandee,permission_letter,lab_order,visit_report",
    "report_logos": {},
}
ALLOWED_LOGO_EXTENSIONS = {".png", ".jpg", ".jpeg", ".svg", ".webp"}
MAX_FAILED_LOGINS = 5
LOCKOUT_SECONDS = 300
_FAILED_LOGINS: Dict[str, List[float]] = {}
USER_PUBLIC_COLUMNS = "id, username, full_name, email, role, is_active"
from .config import (
    ALL_PERMISSION_KEYS,
    ALLOWED_APPOINTMENT_STAGES,
    ALLOWED_BLOOD_GROUPS,
    ALLOWED_FILE_EXTENSIONS,
    ALLOWED_GENDERS,
    ALLOWED_PATIENT_TYPES,
    ALLOWED_REPORT_TYPES,
    ALLOWED_WORKFLOW_FUNCTION_KEYS,
    DEFAULT_WORKFLOW_STAGES,
    MAX_UPLOAD_BYTES,
    MENU_DEFINITIONS,
    STATIC_DIR,
    UPLOAD_DIR,
    WORKFLOW_FUNCTIONS,
)
from .database import DB_PATH, db_session, init_db, seed_sample_patients_if_empty
from .excel_importer import import_excel_file
from .ocr_service import preview_ocr_report, run_ocr_flow, save_batch_results
from .status_engine import calculate_status


def _parse_multipart(content_type: str, body: bytes) -> Tuple[Dict[str, str], Dict[str, Tuple[str, bytes, str]]]:
    """Parse multipart/form-data using Python stdlib email.parser (Python 3.13+ compatible)."""
    raw_msg = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
    msg = BytesParser(policy=email_default_policy).parsebytes(raw_msg)
    fields: Dict[str, str] = {}
    files: Dict[str, Tuple[str, bytes, str]] = {}

    if msg.is_multipart():
        for part in msg.iter_parts():
            disp = part.get_content_disposition()
            if disp != "form-data":
                continue
            name = part.get_param("name", header="content-disposition")
            filename = part.get_filename()
            payload = part.get_payload(decode=True) or b""
            if filename:
                files[name] = (filename, payload, part.get_content_type())
            elif name:
                fields[name] = payload.decode("utf-8", errors="replace").strip()
    return fields, files


class ClinicRequestHandler(BaseHTTPRequestHandler):
    db_path: Path = DB_PATH

    def log_message(self, format: str, *args: Any) -> None:
        # Concise server log
        print(f"[{datetime.now().strftime('%H:%M:%S')}] {self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")

    # ------------------------------------------------------------------
    # AUTHENTICATION (cookie session)
    # ------------------------------------------------------------------
    def _session_token(self) -> Optional[str]:
        raw = self.headers.get("Cookie", "")
        for part in raw.split(";"):
            k, _, v = part.strip().partition("=")
            if k == SESSION_COOKIE and v:
                return v
        return None

    def _current_user(self) -> Optional[Dict[str, Any]]:
        token = self._session_token()
        if not token:
            return None
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            row = conn.execute(
                """
                SELECT u.id, u.username, u.full_name, u.email, u.role, u.is_active
                FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token = ? AND s.expires_at > ?
                """,
                (token, now),
            ).fetchone()
        if not row or not row["is_active"]:
            return None
        return dict(row)

    def _current_role(self) -> str:
        user = self._current_user()
        return user["role"] if user else ""

    def _require(self, permission: str) -> bool:
        user = self._current_user()
        if not user:
            self._send_json({"error": "Authentication required."}, HTTPStatus.UNAUTHORIZED)
            return False
        role = user["role"]
        if not has_permission(role, permission, self.db_path):
            self._send_json(
                {"error": f"Access Denied: Role '{role}' lacks '{permission}' permission."},
                HTTPStatus.FORBIDDEN,
            )
            return False
        return True

    def _gate(self, path: str) -> bool:
        """Return True if request may proceed; otherwise a 401 has been sent."""
        if path in PUBLIC_API_PATHS or not path.startswith("/api/"):
            return True
        if self._current_user() is None:
            self._send_json({"error": "Authentication required."}, HTTPStatus.UNAUTHORIZED)
            return False
        return True

    def _handle_login(self) -> None:
        body = self._read_json()
        username = (body.get("username") or "").strip().lower()
        password = body.get("password") or ""
        remember = bool(body.get("remember"))
        if not username or not password:
            raise ValueError("Username and password are required.")

        now_ts = time.time()
        attempts = [t for t in _FAILED_LOGINS.get(username, []) if now_ts - t < LOCKOUT_SECONDS]
        if len(attempts) >= MAX_FAILED_LOGINS:
            self._send_json(
                {"error": "Too many failed attempts. Try again in a few minutes."},
                HTTPStatus.TOO_MANY_REQUESTS,
            )
            return

        with db_session(self.db_path) as conn:
            user = conn.execute(
                "SELECT * FROM users WHERE lower(username) = ?", (username,)
            ).fetchone()
            ok = bool(
                user
                and user["is_active"]
                and verify_password(password, user["password_hash"], user["password_salt"])
            )
            if not ok:
                attempts.append(now_ts)
                _FAILED_LOGINS[username] = attempts
                self._send_json({"error": "Invalid username or password."}, HTTPStatus.UNAUTHORIZED)
                return

            _FAILED_LOGINS.pop(username, None)
            token = new_session_token()
            created = datetime.now()
            ttl = timedelta(days=REMEMBER_SESSION_TTL_DAYS) if remember else timedelta(hours=SESSION_TTL_HOURS)
            expires = created + ttl
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (created.strftime("%Y-%m-%d %H:%M:%S"),))
            conn.execute(
                "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (token, user["id"], created.strftime("%Y-%m-%d %H:%M:%S"), expires.strftime("%Y-%m-%d %H:%M:%S")),
            )
            payload = {
                "username": user["username"],
                "full_name": user["full_name"],
                "email": user["email"],
                "role": user["role"],
                "remember": remember,
            }

        cookie_parts = [f"{SESSION_COOKIE}={token}", "Path=/", "HttpOnly", "SameSite=Strict"]
        if remember:
            cookie_parts.append(f"Max-Age={REMEMBER_SESSION_TTL_DAYS * 86400}")
        self._send_json(
            payload,
            HTTPStatus.OK,
            extra_headers=[("Set-Cookie", "; ".join(cookie_parts))],
        )

    def _handle_logout(self) -> None:
        token = self._session_token()
        if token:
            with db_session(self.db_path) as conn:
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        self._send_json(
            {"ok": True},
            extra_headers=[("Set-Cookie", f"{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")],
        )

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _send_json(self, data: Any, status: int = HTTPStatus.OK, extra_headers: Optional[List[Tuple[str, str]]] = None) -> None:
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        for k, v in extra_headers or []:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(payload)
        if (
            is_r2_configured()
            and getattr(self, "command", "") in ("POST", "PUT", "DELETE")
            and 200 <= int(status) < 300
        ):
            req_path = urlparse(getattr(self, "path", "")).path
            if req_path.startswith("/api/") and req_path not in ("/api/login", "/api/logout", "/api/flows/ocr-preview", "/api/backup/r2-sync"):
                schedule_db_sync_to_r2(self.db_path)

    def _send_bytes(self, data: bytes, mime: str = "application/octet-stream", download_name: Optional[str] = None) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        if download_name:
            self.send_header("Content-Disposition", f'attachment; filename="{download_name}"')
        self.end_headers()
        self.wfile.write(data)

    def _send_file(self, path: Path, download_name: Optional[str] = None) -> None:
        if not path.exists() or not path.is_file():
            self._send_json({"error": "File not found"}, HTTPStatus.NOT_FOUND)
            return
        mime, _ = mimetypes.guess_type(str(path))
        self._send_bytes(path.read_bytes(), mime or "application/octet-stream", download_name=download_name)

    # =========================================================================
    # ROUTING
    # =========================================================================
    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = {k: v[0] for k, v in parse_qs(parsed.query).items()}
        if not self._gate(path):
            return

        try:
            if path == "/health":
                self._send_json({"status": "ok"})
            elif path == "/api/branding":
                self._send_json(self._get_branding())
            elif path == "/api/branding/logo":
                self._handle_get_branding_logo("logo_file")
            elif path == "/api/branding/header-logo":
                self._handle_get_branding_logo("print_header_logo_file", qs.get("report", "").strip())
            elif path == "/api/me":
                user = self._current_user()
                caps = get_role_capabilities(user["role"], self.db_path)
                caps["menuDefinitions"] = MENU_DEFINITIONS
                caps["allPermissions"] = ALL_PERMISSION_KEYS
                caps["user"] = {k: user[k] for k in ("username", "full_name", "email", "role")}
                caps["columnPrefs"] = self._get_user_column_prefs(user["id"])
                self._send_json(caps)
            elif path == "/api/preferences/columns":
                user = self._current_user()
                self._send_json(self._get_user_column_prefs(user["id"]))
            elif path == "/api/settings/ai-ocr":
                if not self._require("api_keys:read"):
                    return
                self._handle_get_ai_ocr_settings()
            elif path == "/api/ai-providers":
                if not self._require("api_keys:read"):
                    return
                self._handle_list_ai_providers()
            elif path == "/api/users":
                with db_session(self.db_path) as conn:
                    rows = [dict(r) for r in conn.execute(f"SELECT {USER_PUBLIC_COLUMNS} FROM users ORDER BY id").fetchall()]
                self._send_json(rows)
            elif path == "/api/roles":
                self._handle_list_roles()
            elif path == "/api/catalog":
                with db_session(self.db_path) as conn:
                    rows = [dict(r) for r in conn.execute("SELECT * FROM test_catalog ORDER BY category, test_name").fetchall()]
                self._send_json(rows)
            elif path == "/api/dashboard":
                self._handle_dashboard()
            elif path == "/api/patients":
                self._handle_list_patients(qs)
            elif re.fullmatch(r"/api/patients/[^/]+", path):
                pid = unquote(path.split("/")[-1])
                self._handle_get_patient_detail(pid)
            elif path == "/api/appointments":
                self._handle_list_appointments(qs)
            elif path == "/api/workflow/appointments":
                self._handle_get_appointment_workflow()
            elif path == "/api/backup/info":
                if not self._require("backup:read"):
                    return
                self._handle_backup_info()
            elif path == "/api/backup/download":
                if not self._require("backup:read"):
                    return
                self._handle_backup_download(qs)
            elif path == "/api/backup/r2-unused":
                if not self._require("backup:read"):
                    return
                self._handle_r2_unused_images()
            elif path == "/api/doctors":
                self._handle_list_doctors()
            elif path == "/api/results":
                self._handle_list_results(qs)
            elif re.fullmatch(r"/api/results/[^/]+/image", path):
                rid = unquote(path.split("/")[-2])
                self._handle_result_image(rid)
            elif path == "/api/reports":
                self._handle_list_reports(qs)
            elif re.fullmatch(r"/api/reports/[^/]+/(view|download)", path):
                parts = path.split("/")
                rid = unquote(parts[-2])
                mode = parts[-1]
                self._handle_report_file(rid, download=(mode == "download"))
            elif path == "/api/analytics":
                self._handle_analytics(qs)
            elif path.startswith("/api/"):
                self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
            else:
                self._serve_static(path)
        except Exception as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not self._gate(path):
            return
        try:
            if path == "/api/login":
                self._handle_login()
            elif path == "/api/logout":
                self._handle_logout()
            elif path == "/api/patients":
                if not self._require("patients:write"):
                    return
                self._handle_create_patient()
            elif path == "/api/appointments":
                if not (self._require("appointments:write")):
                    return
                self._handle_create_appointment()
            elif path == "/api/results":
                if not self._require("results:write"):
                    return
                self._handle_create_result()
            elif path == "/api/results/batch":
                if not self._require("results:write"):
                    return
                self._handle_batch_results()
            elif path == "/api/results/upload-image":
                if not self._require("results:write"):
                    return
                self._handle_upload_result_image()
            elif path == "/api/reports":
                if not self._require("reports:write"):
                    return
                self._handle_upload_report()
            elif path == "/api/flows/excel-import":
                if not self._require("import:excel"):
                    return
                self._handle_excel_import()
            elif path == "/api/flows/ocr-extract":
                if not self._require("ocr:extract"):
                    return
                self._handle_ocr_extract()
            elif path == "/api/flows/ocr-preview":
                if not self._require("results:auto_read"):
                    return
                self._handle_ocr_preview()
            elif path == "/api/users":
                if not self._require("users:manage"):
                    return
                self._handle_create_user()
            elif path == "/api/roles":
                if not self._require("users:manage"):
                    return
                self._handle_create_role()
            elif path == "/api/branding/logo":
                self._handle_upload_branding_logo("logo_file", "brand_logo_")
            elif path == "/api/branding/header-logo":
                qs_post = {k: v[0] for k, v in parse_qs(parsed.query).items()}
                self._handle_upload_branding_logo("print_header_logo_file", "print_header_", qs_post.get("report", "").strip())
            elif path == "/api/ai-providers":
                if not self._require("api_keys:write"):
                    return
                self._handle_create_ai_provider()
            elif re.fullmatch(r"/api/ai-providers/\d+/default", path):
                if not self._require("api_keys:write"):
                    return
                aid = int(path.split("/")[-2])
                self._handle_set_default_ai_provider(aid)
            elif path == "/api/workflow/appointments/reset":
                if not self._require("workflow:write"):
                    return
                self._handle_reset_appointment_workflow()
            elif path == "/api/backup/restore":
                if not self._require("backup:write"):
                    return
                self._handle_backup_restore()
            elif path == "/api/backup/r2-sync":
                if not self._require("backup:write"):
                    return
                self._handle_r2_sync_now()
            elif path == "/api/backup/r2-cleanup":
                if not self._require("backup:write"):
                    return
                self._handle_r2_cleanup_unused()
            else:
                self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
        except ValueError as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except Exception as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not self._gate(path):
            return
        try:
            if re.fullmatch(r"/api/patients/[^/]+", path):
                if not self._require("patients:write"):
                    return
                pid = unquote(path.split("/")[-1])
                self._handle_update_patient(pid)
            elif re.fullmatch(r"/api/appointments/[^/]+", path):
                if not self._require("appointments:write"):
                    return
                aid = unquote(path.split("/")[-1])
                self._handle_update_appointment(aid)
            elif re.fullmatch(r"/api/results/[^/]+", path):
                if not self._require("results:write"):
                    return
                rid = unquote(path.split("/")[-1])
                self._handle_update_result(rid)
            elif re.fullmatch(r"/api/users/\d+", path):
                if not self._require("users:manage"):
                    return
                uid = int(path.split("/")[-1])
                self._handle_update_user(uid)
            elif re.fullmatch(r"/api/roles/[^/]+", path):
                if not self._require("users:manage"):
                    return
                rname = unquote(path.split("/")[-1])
                self._handle_update_role(rname)
            elif re.fullmatch(r"/api/preferences/columns/[A-Za-z0-9_-]+", path):
                tkey = path.split("/")[-1]
                self._handle_save_column_prefs(tkey)
            elif path == "/api/branding":
                self._handle_save_branding()
            elif path == "/api/settings/ai-ocr":
                if not self._require("api_keys:write"):
                    return
                self._handle_save_ai_ocr_key()
            elif re.fullmatch(r"/api/ai-providers/\d+", path):
                if not self._require("api_keys:write"):
                    return
                aid = int(path.split("/")[-1])
                self._handle_update_ai_provider(aid)
            elif path == "/api/workflow/appointments":
                if not self._require("workflow:write"):
                    return
                self._handle_save_appointment_workflow()
            else:
                self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
        except ValueError as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except Exception as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not self._gate(path):
            return
        try:
            if re.fullmatch(r"/api/patients/[^/]+", path):
                if not self._require("patients:delete"):
                    return
                pid = unquote(path.split("/")[-1])
                self._handle_delete_patient(pid)
            elif re.fullmatch(r"/api/appointments/[^/]+", path):
                if not self._require("appointments:delete"):
                    return
                aid = unquote(path.split("/")[-1])
                self._handle_delete_appointment(aid)
            elif re.fullmatch(r"/api/results/[^/]+", path):
                if not self._require("results:delete"):
                    return
                rid = unquote(path.split("/")[-1])
                self._handle_delete_result(rid)
            elif re.fullmatch(r"/api/reports/[^/]+", path):
                if not self._require("reports:delete"):
                    return
                rid = unquote(path.split("/")[-1])
                self._handle_delete_report(rid)
            elif re.fullmatch(r"/api/users/\d+", path):
                if not self._require("users:manage"):
                    return
                uid = int(path.split("/")[-1])
                self._handle_delete_user(uid)
            elif re.fullmatch(r"/api/roles/[^/]+", path):
                if not self._require("users:manage"):
                    return
                rname = unquote(path.split("/")[-1])
                self._handle_delete_role(rname)
            elif re.fullmatch(r"/api/ai-providers/\d+", path):
                if not self._require("api_keys:write"):
                    return
                aid = int(path.split("/")[-1])
                self._handle_delete_ai_provider(aid)
            else:
                self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    # =========================================================================
    # SCREEN 1: DASHBOARD
    # =========================================================================
    def _handle_dashboard(self) -> None:
        with db_session(self.db_path) as conn:
            total_patients = conn.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
            total_results = conn.execute("SELECT COUNT(*) FROM test_results").fetchone()[0]
            total_reports = conn.execute("SELECT COUNT(*) FROM medical_reports").fetchone()[0]

            status_counts = {"Normal": 0, "High": 0, "Low": 0, "Critical": 0}
            for row in conn.execute("SELECT status, COUNT(*) AS cnt FROM test_results GROUP BY status"):
                status_counts[row["status"]] = row["cnt"]
            abnormal_count = status_counts["High"] + status_counts["Low"] + status_counts["Critical"]

            recent_reports = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT mr.*, p.full_name AS patient_name
                    FROM medical_reports mr
                    LEFT JOIN patients p ON p.patient_id = mr.patient_id
                    ORDER BY mr.upload_date DESC, mr.id DESC
                    LIMIT 8
                    """
                ).fetchall()
            ]

            by_month = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT substr(test_date, 1, 7) AS month,
                           COUNT(*) AS total,
                           SUM(CASE WHEN status != 'Normal' THEN 1 ELSE 0 END) AS abnormal
                    FROM test_results
                    GROUP BY substr(test_date, 1, 7)
                    ORDER BY month ASC
                    LIMIT 12
                    """
                ).fetchall()
            ]

            top_tests = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT test_name, COUNT(*) AS count
                    FROM test_results
                    GROUP BY test_name
                    ORDER BY count DESC
                    LIMIT 8
                    """
                ).fetchall()
            ]

            pending_appointments = [
                self._serialize_appointment(r)
                for r in conn.execute(
                    """
                    SELECT a.*, p.full_name AS patient_name, p.gender, p.phone,
                           p.patient_type, p.chronic_condition
                    FROM appointments a
                    LEFT JOIN patients p ON p.patient_id = a.patient_id
                    WHERE a.stage != 'Finish'
                    ORDER BY a.appointment_date ASC, a.appointment_time ASC, a.id ASC
                    """
                ).fetchall()
            ]

        self._send_json(
            {
                "metrics": {
                    "totalPatients": total_patients,
                    "totalTestResults": total_results,
                    "totalMedicalReports": total_reports,
                    "abnormalResultsCount": abnormal_count,
                    "normalResultsCount": status_counts["Normal"],
                    "highResultsCount": status_counts["High"],
                    "lowResultsCount": status_counts["Low"],
                    "criticalResultsCount": status_counts["Critical"],
                    "pendingAppointmentsCount": len(pending_appointments),
                },
                "recentReports": recent_reports,
                "pendingAppointments": pending_appointments,
                "charts": {
                    "resultsByMonth": by_month,
                    "topTestTypes": top_tests,
                    "abnormalTrend": [{"month": m["month"], "abnormal": m["abnormal"]} for m in by_month],
                },
            }
        )

    # =========================================================================
    # SCREEN 2, 3, 4: PATIENTS
    # =========================================================================
    def _handle_list_patients(self, qs: Dict[str, str]) -> None:
        search = qs.get("search", "").strip()
        patient_type = qs.get("patient_type", "").strip()
        chronic = qs.get("chronic", "").strip().lower()
        sort_by = qs.get("sort", "full_name")
        sort_dir = "DESC" if qs.get("dir", "asc").lower() == "desc" else "ASC"
        allowed_sort = {
            "patient_id": "p.patient_id",
            "full_name": "p.full_name",
            "gender": "p.gender",
            "patient_type": "p.patient_type",
            "chronic_condition": "p.chronic_condition",
            "created_date": "p.created_date",
        }
        order_col = allowed_sort.get(sort_by, "p.full_name")

        sql = f"""
            SELECT p.*,
                   (SELECT COUNT(*) FROM test_results tr WHERE tr.patient_id = p.patient_id) AS test_count,
                   (SELECT COUNT(*) FROM test_results tr WHERE tr.patient_id = p.patient_id AND tr.status != 'Normal') AS abnormal_count,
                   (SELECT COUNT(*) FROM medical_reports mr WHERE mr.patient_id = p.patient_id) AS report_count
            FROM patients p
            WHERE (? = '' OR lower(p.full_name) LIKE '%' || lower(?) || '%' OR lower(p.patient_id) LIKE '%' || lower(?) || '%')
              AND (? = '' OR p.patient_type = ?)
              AND (? = ''
                   OR (? = 'yes' AND trim(COALESCE(p.chronic_condition, '')) != '')
                   OR (? = 'no' AND trim(COALESCE(p.chronic_condition, '')) = ''))
            ORDER BY {order_col} {sort_dir}
        """
        with db_session(self.db_path) as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    sql, (search, search, search, patient_type, patient_type, chronic, chronic, chronic)
                ).fetchall()
            ]
        self._send_json(rows)

    def _handle_get_patient_detail(self, pid: str) -> None:
        with db_session(self.db_path) as conn:
            patient = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (pid,)).fetchone()
            if not patient:
                self._send_json({"error": f"Patient '{pid}' not found."}, HTTPStatus.NOT_FOUND)
                return
            results = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM test_results WHERE patient_id = ? ORDER BY test_date DESC, id DESC",
                    (pid,),
                ).fetchall()
            ]
            reports = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM medical_reports WHERE patient_id = ? ORDER BY upload_date DESC, id DESC",
                    (pid,),
                ).fetchall()
            ]
            visits = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM clinical_visits WHERE patient_id = ? ORDER BY visit_date DESC, id DESC",
                    (pid,),
                ).fetchall()
            ]
            appointments = [
                self._serialize_appointment(r)
                for r in conn.execute(
                    "SELECT * FROM appointments WHERE patient_id = ? ORDER BY appointment_date DESC, appointment_time DESC, id DESC",
                    (pid,),
                ).fetchall()
            ]
        self._send_json(
            {
                "patient": dict(patient),
                "testResults": results,
                "medicalReports": reports,
                "clinicalVisits": visits,
                "appointments": appointments,
            }
        )

    def _next_patient_id(self, conn: Any) -> str:
        rows = conn.execute("SELECT patient_id FROM patients WHERE patient_id LIKE 'PT-%'").fetchall()
        max_num = 1000
        for r in rows:
            m = re.fullmatch(r"PT-(\d+)", (r["patient_id"] or "").strip())
            if m:
                num = int(m.group(1))
                if num > max_num:
                    max_num = num
        candidate = f"PT-{max_num + 1}"
        while conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (candidate,)).fetchone():
            max_num += 1
            candidate = f"PT-{max_num + 1}"
        return candidate

    def _validate_patient_fields(self, body: Dict[str, Any]) -> Tuple[str, str, Optional[str], Optional[str]]:
        """Validate core patient fields and return (full_name, gender, blood_group, patient_type)."""
        full_name = (body.get("full_name") or "").strip()
        gender = (body.get("gender") or "Male").strip()
        blood_group = (body.get("blood_group") or "").strip()
        patient_type = (body.get("patient_type") or "Home").strip()

        if not full_name:
            raise ValueError("FullName is required.")
        if gender not in ALLOWED_GENDERS:
            raise ValueError(f"Gender must be one of {ALLOWED_GENDERS}.")
        if blood_group and blood_group not in ALLOWED_BLOOD_GROUPS:
            raise ValueError(f"BloodGroup must be one of {ALLOWED_BLOOD_GROUPS}.")
        if patient_type not in ALLOWED_PATIENT_TYPES:
            raise ValueError(f"PatientType must be one of {ALLOWED_PATIENT_TYPES}.")
        return full_name, gender, blood_group or None, patient_type

    def _handle_create_patient(self) -> None:
        body = self._read_json()
        pid = (body.get("patient_id") or "").strip()
        full_name, gender, blood_group, patient_type = self._validate_patient_fields(body)

        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            if not pid:
                pid = self._next_patient_id(conn)
            dup = conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (pid,)).fetchone()
            if dup:
                raise ValueError(f"PatientID '{pid}' already exists.")
            conn.execute(
                """
                INSERT INTO patients
                    (patient_id, full_name, gender, dob, phone, address, blood_group, patient_type,
                     height_cm, weight_kg, temperature_c, chronic_condition, medical_history, created_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pid,
                    full_name,
                    gender,
                    body.get("dob") or None,
                    body.get("phone") or None,
                    body.get("address") or None,
                    blood_group,
                    patient_type,
                    body.get("height_cm"),
                    body.get("weight_kg"),
                    body.get("temperature_c"),
                    (body.get("chronic_condition") or "").strip() or None,
                    body.get("medical_history") or None,
                    now,
                ),
            )
            created = dict(conn.execute("SELECT * FROM patients WHERE patient_id = ?", (pid,)).fetchone())
        self._send_json(created, HTTPStatus.CREATED)

    def _handle_update_patient(self, pid: str) -> None:
        body = self._read_json()
        full_name, gender, blood_group, patient_type = self._validate_patient_fields(body)

        with db_session(self.db_path) as conn:
            cur = conn.execute(
                """
                UPDATE patients
                SET full_name = ?, gender = ?, dob = ?, phone = ?, address = ?,
                    blood_group = ?, patient_type = ?, height_cm = ?, weight_kg = ?, temperature_c = ?,
                    chronic_condition = ?, medical_history = ?
                WHERE patient_id = ?
                """,
                (
                    full_name,
                    gender,
                    body.get("dob") or None,
                    body.get("phone") or None,
                    body.get("address") or None,
                    blood_group,
                    patient_type,
                    body.get("height_cm"),
                    body.get("weight_kg"),
                    body.get("temperature_c"),
                    (body.get("chronic_condition") or "").strip() or None,
                    body.get("medical_history") or None,
                    pid,
                ),
            )
            if cur.rowcount == 0:
                self._send_json({"error": f"Patient '{pid}' not found."}, HTTPStatus.NOT_FOUND)
                return
            updated = dict(conn.execute("SELECT * FROM patients WHERE patient_id = ?", (pid,)).fetchone())
        self._send_json(updated)

    def _handle_delete_patient(self, pid: str) -> None:
        with db_session(self.db_path) as conn:
            cur = conn.execute("DELETE FROM patients WHERE patient_id = ?", (pid,))
            if cur.rowcount == 0:
                self._send_json({"error": f"Patient '{pid}' not found."}, HTTPStatus.NOT_FOUND)
                return
        self._send_json({"deleted": pid})

    # =========================================================================
    # APPOINTMENT WORKFLOW BUILDER (DRAG-AND-DROP STAGES + FUNCTION + USER/ROLE PERMISSIONS)
    # =========================================================================
    def _load_workflow_stages(self, conn: Any) -> List[Dict[str, Any]]:
        rows = conn.execute(
            "SELECT * FROM appointment_workflow_stages ORDER BY sort_order ASC, id ASC"
        ).fetchall()
        stages: List[Dict[str, Any]] = []
        for r in rows:
            try:
                roles = json.loads(r["allowed_roles_json"] or "[]")
            except Exception:
                roles = []
            try:
                users = json.loads(r["allowed_users_json"] or "[]")
            except Exception:
                users = []
            stages.append({
                "id": r["id"],
                "stage_key": r["stage_key"],
                "stage_name": r["stage_name"],
                "sort_order": r["sort_order"],
                "function_key": r["function_key"],
                "badge_tone": r["badge_tone"],
                "allowed_roles": roles if isinstance(roles, list) else [],
                "allowed_users": users if isinstance(users, list) else [],
                "is_active": bool(r["is_active"]),
            })
        return stages

    def _user_can_act_on_stage(self, stage_cfg: Optional[Dict[str, Any]], user: Optional[Dict[str, Any]]) -> bool:
        if not user or not stage_cfg:
            return True
        if user.get("role") == "Admin":
            return True
        allowed_roles = stage_cfg.get("allowed_roles") or []
        allowed_users = stage_cfg.get("allowed_users") or []
        if not allowed_roles and not allowed_users:
            return True
        return (user.get("role") in allowed_roles) or (user.get("username") in allowed_users)

    def _handle_get_appointment_workflow(self) -> None:
        with db_session(self.db_path) as conn:
            stages = self._load_workflow_stages(conn)
        self._send_json({"stages": stages, "functions": WORKFLOW_FUNCTIONS})

    def _handle_save_appointment_workflow(self) -> None:
        body = self._read_json()
        raw_stages = body.get("stages")
        if not isinstance(raw_stages, list) or not raw_stages:
            raise ValueError("Workflow must contain at least one stage.")

        cleaned: List[Dict[str, Any]] = []
        seen_names = set()
        seen_keys = set()
        for idx, item in enumerate(raw_stages):
            if not isinstance(item, dict):
                continue
            name = str(item.get("stage_name") or "").strip()
            if not name:
                raise ValueError(f"Stage #{idx + 1} is missing a stage_name.")
            if name.lower() in seen_names:
                raise ValueError(f"Duplicate stage name '{name}'.")
            seen_names.add(name.lower())

            raw_key = str(item.get("stage_key") or "").strip().lower()
            skey = re.sub(r"[^a-z0-9_]+", "_", raw_key or name.lower()).strip("_") or f"stage_{idx + 1}"
            base_key = skey
            n = 2
            while skey in seen_keys:
                skey = f"{base_key}_{n}"
                n += 1
            seen_keys.add(skey)

            fkey = str(item.get("function_key") or "doctor_checkup").strip()
            if fkey not in ALLOWED_WORKFLOW_FUNCTION_KEYS:
                fkey = "doctor_checkup"
            tone = str(item.get("badge_tone") or "info").strip()
            if tone not in ("info", "Low", "Normal", "High", "Critical"):
                tone = "info"

            roles = [str(r).strip() for r in (item.get("allowed_roles") or []) if str(r).strip()]
            users = [str(u).strip() for u in (item.get("allowed_users") or []) if str(u).strip()]
            cleaned.append({
                "stage_key": skey,
                "stage_name": name,
                "sort_order": idx,
                "function_key": fkey,
                "badge_tone": tone,
                "allowed_roles": sorted(set(roles)),
                "allowed_users": sorted(set(users)),
                "is_active": bool(item.get("is_active", True)),
            })

        if not any(s["is_active"] for s in cleaned):
            raise ValueError("At least one workflow stage must be active.")

        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            conn.execute("DELETE FROM appointment_workflow_stages")
            for st in cleaned:
                conn.execute(
                    """
                    INSERT INTO appointment_workflow_stages
                        (stage_key, stage_name, sort_order, function_key, badge_tone,
                         allowed_roles_json, allowed_users_json, is_active, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        st["stage_key"],
                        st["stage_name"],
                        st["sort_order"],
                        st["function_key"],
                        st["badge_tone"],
                        json.dumps(st["allowed_roles"]),
                        json.dumps(st["allowed_users"]),
                        1 if st["is_active"] else 0,
                        now,
                    ),
                )
            saved = self._load_workflow_stages(conn)
        self._send_json({"stages": saved, "functions": WORKFLOW_FUNCTIONS})

    def _handle_reset_appointment_workflow(self) -> None:
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            conn.execute("DELETE FROM appointment_workflow_stages")
            for idx, st in enumerate(DEFAULT_WORKFLOW_STAGES):
                conn.execute(
                    """
                    INSERT INTO appointment_workflow_stages
                        (stage_key, stage_name, sort_order, function_key, badge_tone,
                         allowed_roles_json, allowed_users_json, is_active, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        st["stage_key"],
                        st["stage_name"],
                        idx,
                        st["function_key"],
                        st["badge_tone"],
                        json.dumps(st["allowed_roles"]),
                        json.dumps(st["allowed_users"]),
                        1 if st.get("is_active", True) else 0,
                        now,
                    ),
                )
            saved = self._load_workflow_stages(conn)
        self._send_json({"stages": saved, "functions": WORKFLOW_FUNCTIONS})

    # =========================================================================
    # APPOINTMENTS WORKFLOW (Dynamic Stages from appointment_workflow_stages)
    # =========================================================================
    def _normalize_test_orders(self, raw_orders: Any) -> List[Dict[str, str]]:
        if not isinstance(raw_orders, list):
            return []
        cleaned: List[Dict[str, str]] = []
        seen = set()
        for item in raw_orders:
            if isinstance(item, str):
                name = item.strip()
                if name and name.lower() not in seen:
                    seen.add(name.lower())
                    cleaned.append({"name": name, "type": "Blood Test", "status": "Pending", "notes": ""})
            elif isinstance(item, dict):
                name = str(item.get("name") or "").strip()
                if not name or name.lower() in seen:
                    continue
                seen.add(name.lower())
                otype = str(item.get("type") or "Blood Test").strip() or "Blood Test"
                ostatus = str(item.get("status") or "Pending").strip()
                if ostatus not in ("Pending", "Done"):
                    ostatus = "Pending"
                cleaned.append({
                    "name": name,
                    "type": otype,
                    "status": ostatus,
                    "notes": str(item.get("notes") or "").strip(),
                })
        return cleaned

    def _normalize_medications(self, raw_meds: Any) -> List[Dict[str, Any]]:
        if not isinstance(raw_meds, list):
            return []
        cleaned: List[Dict[str, Any]] = []
        for item in raw_meds:
            if isinstance(item, dict):
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                cleaned.append({
                    "name": name,
                    "dosage": str(item.get("dosage") or "").strip(),
                    "frequency": str(item.get("frequency") or "").strip(),
                    "days": str(item.get("days") or "").strip(),
                    "qty": str(item.get("qty") or "").strip(),
                    "notes": str(item.get("notes") or "").strip(),
                    "dispensed": bool(item.get("dispensed")),
                })
        return cleaned

    def _format_prescription_summary(self, meds: List[Dict[str, Any]]) -> str:
        parts: List[str] = []
        for idx, m in enumerate(meds, 1):
            detail = " ".join(x for x in [m["dosage"], m["frequency"]] if x).strip()
            dur = f"({m['days']}d)" if m["days"] else ""
            qty = f"x{m['qty']}" if m["qty"] else ""
            line = f"{idx}. {m['name']}"
            extra = " ".join(x for x in [detail, dur, qty] if x).strip()
            if extra:
                line += f" — {extra}"
            parts.append(line)
        return "; ".join(parts)

    def _opt_float(self, val: Any) -> Optional[float]:
        if val in (None, ""):
            return None
        try:
            return float(val)
        except Exception:
            return None

    def _format_vitals_summary(
        self,
        bp: str = "",
        hr: Optional[float] = None,
        wt: Optional[float] = None,
        o2: Optional[float] = None,
        temp: Optional[float] = None,
        bg: Optional[float] = None,
    ) -> str:
        parts: List[str] = []
        if bp:
            parts.append(f"BP {bp}")
        if hr is not None:
            parts.append(f"HR {hr:g} bpm")
        if wt is not None:
            parts.append(f"Weight {wt:g} kg")
        if o2 is not None:
            parts.append(f"SpO2 {o2:g}%")
        if temp is not None:
            parts.append(f"Temp {temp:g}°C")
        if bg is not None:
            parts.append(f"Blood Glucose {bg:g} mg/dL")
        return ", ".join(parts)

    def _sync_finished_appointment_to_visit(self, conn: Any, appt_row: Any) -> None:
        """Automatically record/update a finished appointment in clinical_visits so it appears in Patient Detail."""
        aid = appt_row["appointment_id"]
        visit_id = f"VIS-{aid}"
        keys = set(appt_row.keys())
        vitals = str(appt_row["vitals"] or "")
        m_bp = re.search(r"(\d{2,3}\s*/\s*\d{2,3})", vitals)
        m_hr = re.search(r"(?:hr|pulse|heart\s*rate)\s*[:=]?\s*(\d{2,3})", vitals, re.IGNORECASE)
        m_wt = re.search(r"(\d+(?:\.\d+)?)\s*kg", vitals, re.IGNORECASE)
        m_o2 = re.search(r"(?:sao2|spo2)\s*[:=]?\s*(\d+(?:\.\d+)?)", vitals, re.IGNORECASE)
        m_tp = re.search(r"(?:temp|temperature)\s*[:=]?\s*(\d+(?:\.\d+)?)", vitals, re.IGNORECASE)
        m_bg = re.search(r"(?:blood\s*glucose|blood\s*sugar|glucose|bg)\s*[:=]?\s*(\d+(?:\.\d+)?)", vitals, re.IGNORECASE)

        bp = (appt_row["bp"] if "bp" in keys and appt_row["bp"] else None) or (m_bp.group(1).replace(" ", "") if m_bp else None)
        hr = (appt_row["heart_rate"] if "heart_rate" in keys and appt_row["heart_rate"] is not None else None)
        if hr is None and m_hr:
            hr = float(m_hr.group(1))
        wt = (appt_row["weight_kg"] if "weight_kg" in keys and appt_row["weight_kg"] is not None else None)
        if wt is None and m_wt:
            wt = float(m_wt.group(1))
        o2 = (appt_row["sao2"] if "sao2" in keys and appt_row["sao2"] is not None else None)
        if o2 is None and m_o2:
            o2 = float(m_o2.group(1))
        tp = (appt_row["temperature_c"] if "temperature_c" in keys and appt_row["temperature_c"] is not None else None)
        if tp is None and m_tp:
            tp = float(m_tp.group(1))
        bg = (appt_row["blood_glucose"] if "blood_glucose" in keys and appt_row["blood_glucose"] is not None else None)
        if bg is None and m_bg:
            bg = float(m_bg.group(1))

        plan_parts: List[str] = []
        if (appt_row["prescription"] or "").strip():
            plan_parts.append(f"Rx: {appt_row['prescription'].strip()}")
        if (appt_row["ordered_tests"] or "").strip():
            plan_parts.append(f"Tests: {appt_row['ordered_tests'].strip()}")
        if (appt_row["consultation_notes"] or "").strip():
            plan_parts.append(f"Notes: {appt_row['consultation_notes'].strip()}")
        if (appt_row["next_appointment_date"] or "").strip():
            plan_parts.append(f"Follow-up: {appt_row['next_appointment_date'].strip()}")
        management_plan = " | ".join(plan_parts) or f"Completed appointment ({appt_row['doctor_name'] or 'Doctor'})"

        cc = (appt_row["chief_complaint"] or "").strip() or f"Clinic visit ({appt_row['doctor_name'] or 'Doctor'})"
        diag = (appt_row["diagnosis"] or "").strip() or None

        conn.execute(
            """
            INSERT INTO clinical_visits
                (visit_id, patient_id, visit_date, chief_complaint, weight_kg,
                 blood_pressure, heart_rate, sao2, temperature_c, blood_glucose, diagnosis, management_plan)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(visit_id) DO UPDATE SET
                visit_date = excluded.visit_date,
                chief_complaint = excluded.chief_complaint,
                weight_kg = COALESCE(excluded.weight_kg, clinical_visits.weight_kg),
                blood_pressure = COALESCE(excluded.blood_pressure, clinical_visits.blood_pressure),
                heart_rate = COALESCE(excluded.heart_rate, clinical_visits.heart_rate),
                sao2 = COALESCE(excluded.sao2, clinical_visits.sao2),
                temperature_c = COALESCE(excluded.temperature_c, clinical_visits.temperature_c),
                blood_glucose = COALESCE(excluded.blood_glucose, clinical_visits.blood_glucose),
                diagnosis = COALESCE(excluded.diagnosis, clinical_visits.diagnosis),
                management_plan = excluded.management_plan
            """,
            (visit_id, appt_row["patient_id"], appt_row["appointment_date"], cc, wt, bp, hr, o2, tp, bg, diag, management_plan),
        )

    def _remember_doctor_name(self, conn: Any, doctor_name: str) -> None:
        name = (doctor_name or "").strip()
        if not name:
            return
        row = conn.execute("SELECT value FROM app_settings WHERE key = 'saved_doctors'").fetchone()
        saved: List[str] = []
        if row and row["value"]:
            try:
                parsed = json.loads(row["value"])
                if isinstance(parsed, list):
                    saved = [str(x).strip() for x in parsed if str(x).strip()]
            except Exception:
                saved = []
        if any(x.lower() == name.lower() for x in saved):
            return
        saved.append(name)
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES ('saved_doctors', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(saved), now),
        )

    def _handle_list_doctors(self) -> None:
        with db_session(self.db_path) as conn:
            user_rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT id, username, full_name, email, role
                    FROM users
                    WHERE is_active = 1 AND (lower(role) = 'doctor' OR full_name LIKE 'Dr.%')
                    ORDER BY CASE WHEN lower(role) = 'doctor' THEN 0 ELSE 1 END, full_name
                    """
                ).fetchall()
            ]
            seen = {str(r["full_name"]).strip().lower() for r in user_rows if r.get("full_name")}

            extra_names: List[str] = []
            s_row = conn.execute("SELECT value FROM app_settings WHERE key = 'saved_doctors'").fetchone()
            if s_row and s_row["value"]:
                try:
                    parsed = json.loads(s_row["value"])
                    if isinstance(parsed, list):
                        extra_names.extend(str(x).strip() for x in parsed if str(x).strip())
                except Exception:
                    pass
            appt_rows = conn.execute(
                "SELECT DISTINCT doctor_name FROM appointments WHERE doctor_name IS NOT NULL AND trim(doctor_name) != ''"
            ).fetchall()
            extra_names.extend(str(r["doctor_name"]).strip() for r in appt_rows if str(r["doctor_name"]).strip())

            external_rows: List[Dict[str, Any]] = []
            for ename in sorted(extra_names, key=lambda s: s.lower()):
                key = ename.lower()
                if key in seen:
                    continue
                seen.add(key)
                external_rows.append(
                    {
                        "id": None,
                        "username": "",
                        "full_name": ename,
                        "email": "",
                        "role": "External",
                        "is_external": True,
                    }
                )
        self._send_json(user_rows + external_rows)

    def _serialize_appointment(self, row: Any) -> Dict[str, Any]:
        d = dict(row)
        try:
            orders = json.loads(d.get("test_orders_json") or "[]")
            if not isinstance(orders, list):
                orders = []
        except Exception:
            orders = []
        try:
            meds = json.loads(d.get("medications_json") or "[]")
            if not isinstance(meds, list):
                meds = []
        except Exception:
            meds = []
        try:
            perm = json.loads(d.get("permission_letter_json") or "{}")
            if not isinstance(perm, dict):
                perm = {}
        except Exception:
            perm = {}
        d["test_orders"] = orders
        d["medications"] = meds
        d["permission_letter"] = perm
        return d

    def _handle_list_appointments(self, qs: Dict[str, str]) -> None:
        stage = qs.get("stage", "").strip()
        patient_id = qs.get("patient_id", "").strip()
        clauses = ["1=1"]
        params: List[Any] = []
        if stage:
            clauses.append("a.stage = ?")
            params.append(stage)
        if patient_id:
            clauses.append("a.patient_id = ?")
            params.append(patient_id)

        sql = f"""
            SELECT a.*, p.full_name AS patient_name, p.gender, p.phone, p.patient_type, p.chronic_condition
            FROM appointments a
            LEFT JOIN patients p ON p.patient_id = a.patient_id
            WHERE {' AND '.join(clauses)}
            ORDER BY a.appointment_date DESC, a.appointment_time DESC, a.id DESC
        """
        with db_session(self.db_path) as conn:
            rows = [self._serialize_appointment(r) for r in conn.execute(sql, params).fetchall()]
        self._send_json(rows)

    def _handle_create_appointment(self) -> None:
        body = self._read_json()
        pid = (body.get("patient_id") or "").strip()
        new_patient = body.get("new_patient")
        appt_date = (body.get("appointment_date") or date.today().isoformat()).strip()
        appt_time = (body.get("appointment_time") or "").strip()
        doctor_name = (body.get("doctor_name") or "").strip()
        stage = (body.get("stage") or "").strip()
        appt_id = f"APT-{uuid.uuid4().hex[:8].upper()}"
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            wf_stages = [s for s in self._load_workflow_stages(conn) if s["is_active"]]
            valid_stage_names = [s["stage_name"] for s in wf_stages] or list(ALLOWED_APPOINTMENT_STAGES)
            if not stage:
                stage = valid_stage_names[0]
            if stage not in valid_stage_names:
                raise ValueError(f"Stage must be one of {tuple(valid_stage_names)}.")
            vitals_text = (body.get("vitals") or "").strip()
            bp_val = (body.get("bp") or "").strip()
            hr_val = self._opt_float(body.get("heart_rate"))
            wt_val = self._opt_float(body.get("weight_kg"))
            o2_val = self._opt_float(body.get("sao2"))
            temp_val = self._opt_float(body.get("temperature_c"))
            bg_val = self._opt_float(body.get("blood_glucose"))
            if isinstance(new_patient, dict) and (new_patient.get("full_name") or "").strip():
                full_name = (new_patient.get("full_name") or "").strip()
                gender = (new_patient.get("gender") or "Other").strip()
                if gender not in ALLOWED_GENDERS:
                    gender = "Other"
                blood = (new_patient.get("blood_group") or "").strip() or None
                if blood and blood not in ALLOWED_BLOOD_GROUPS:
                    blood = None
                patient_type = (new_patient.get("patient_type") or "Home").strip()
                if patient_type not in ALLOWED_PATIENT_TYPES:
                    raise ValueError(f"PatientType must be one of {ALLOWED_PATIENT_TYPES}.")
                pid = (new_patient.get("patient_id") or "").strip() or self._next_patient_id(conn)
                h_val = float(new_patient["height_cm"]) if new_patient.get("height_cm") not in (None, "") else None
                w_val = float(new_patient["weight_kg"]) if new_patient.get("weight_kg") not in (None, "") else None
                t_val = float(new_patient["temperature_c"]) if new_patient.get("temperature_c") not in (None, "") else None
                conn.execute(
                    """
                    INSERT INTO patients
                        (patient_id, full_name, gender, dob, phone, address, blood_group, patient_type,
                         height_cm, weight_kg, temperature_c, chronic_condition, medical_history, created_date)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        pid,
                        full_name,
                        gender,
                        (new_patient.get("dob") or new_patient.get("date_of_birth") or "").strip() or None,
                        (new_patient.get("phone") or "").strip() or None,
                        (new_patient.get("address") or "").strip() or None,
                        blood,
                        patient_type,
                        h_val,
                        w_val,
                        t_val,
                        (new_patient.get("chronic_condition") or "").strip() or None,
                        (new_patient.get("medical_history") or "").strip() or None,
                        now,
                    ),
                )
                if w_val is not None and wt_val is None:
                    wt_val = w_val
                if t_val is not None and temp_val is None:
                    temp_val = t_val
            structured_vitals = self._format_vitals_summary(bp_val, hr_val, wt_val, o2_val, temp_val, bg_val)
            if structured_vitals:
                vitals_text = structured_vitals
            if not pid:
                raise ValueError("Please select a patient or enter new patient details.")
            if not conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (pid,)).fetchone():
                raise ValueError(f"Patient '{pid}' does not exist.")
            test_orders = self._normalize_test_orders(body.get("test_orders"))
            ordered_tests_text = (body.get("ordered_tests") or "").strip()
            if test_orders and not ordered_tests_text:
                ordered_tests_text = ", ".join(o["name"] for o in test_orders)

            medications = self._normalize_medications(body.get("medications"))
            prescription_text = (body.get("prescription") or "").strip()
            if medications and not prescription_text:
                prescription_text = self._format_prescription_summary(medications)

            if doctor_name:
                self._remember_doctor_name(conn, doctor_name)
            perm_json = (
                json.dumps(body.get("permission_letter"))
                if isinstance(body.get("permission_letter"), dict)
                else "{}"
            )
            conn.execute(
                """
                INSERT INTO appointments
                    (appointment_id, patient_id, doctor_name, appointment_date, appointment_time, stage,
                     chief_complaint, vitals, bp, heart_rate, weight_kg, sao2, temperature_c, blood_glucose,
                     consultation_notes, diagnosis, ordered_tests, test_orders_json,
                     prescription, medications_json, requested_rx_title, requested_rx_body, permission_letter_json,
                     next_appointment_date, next_notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    appt_id, pid, doctor_name, appt_date, appt_time, stage,
                    (body.get("chief_complaint") or "").strip(),
                    vitals_text,
                    bp_val, hr_val, wt_val, o2_val, temp_val, bg_val,
                    (body.get("consultation_notes") or "").strip(),
                    (body.get("diagnosis") or "").strip(),
                    ordered_tests_text,
                    json.dumps(test_orders),
                    prescription_text,
                    json.dumps(medications),
                    (body.get("requested_rx_title") or "").strip(),
                    (body.get("requested_rx_body") or "").strip(),
                    perm_json,
                    (body.get("next_appointment_date") or "").strip(),
                    (body.get("next_notes") or "").strip(),
                    now, now,
                ),
            )
            created_row = conn.execute(
                """
                SELECT a.*, p.full_name AS patient_name, p.gender, p.phone
                FROM appointments a LEFT JOIN patients p ON p.patient_id = a.patient_id
                WHERE a.appointment_id = ?
                """,
                (appt_id,),
            ).fetchone()
            if stage.lower() == "finish":
                self._sync_finished_appointment_to_visit(conn, created_row)
            created = self._serialize_appointment(created_row)
        self._send_json(created, HTTPStatus.CREATED)

    def _handle_update_appointment(self, aid: str) -> None:
        body = self._read_json()
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            existing = conn.execute("SELECT * FROM appointments WHERE appointment_id = ?", (aid,)).fetchone()
            if not existing:
                self._send_json({"error": f"Appointment '{aid}' not found."}, HTTPStatus.NOT_FOUND)
                return

            wf_stages = [s for s in self._load_workflow_stages(conn) if s["is_active"]]
            valid_stage_names = [s["stage_name"] for s in wf_stages] or list(ALLOWED_APPOINTMENT_STAGES)
            stage_map = {s["stage_name"]: s for s in wf_stages}

            cur_user = self._current_user()
            cur_stage_cfg = stage_map.get(existing["stage"])
            if not self._user_can_act_on_stage(cur_stage_cfg, cur_user):
                self._send_json(
                    {"error": f"Your role/user is not permitted to act on workflow stage '{existing['stage']}'."},
                    HTTPStatus.FORBIDDEN,
                )
                return

            stage = (body.get("stage", existing["stage"]) or existing["stage"]).strip()
            if stage not in valid_stage_names:
                raise ValueError(f"Stage must be one of {tuple(valid_stage_names)}.")

            next_date = (body.get("next_appointment_date", existing["next_appointment_date"]) or "").strip()
            next_notes = (body.get("next_notes", existing["next_notes"]) or "").strip()
            doctor_name = (body.get("doctor_name", existing["doctor_name"]) or "").strip()

            if "test_orders" in body:
                test_orders = self._normalize_test_orders(body.get("test_orders"))
                test_orders_json = json.dumps(test_orders)
                ordered_tests_text = (body.get("ordered_tests") or "").strip() or ", ".join(o["name"] for o in test_orders)
            else:
                test_orders_json = existing["test_orders_json"] if "test_orders_json" in existing.keys() else "[]"
                ordered_tests_text = (body.get("ordered_tests", existing["ordered_tests"]) or "").strip()

            if "medications" in body:
                cur_role = (cur_user or {}).get("role", "")
                if cur_role not in ("Doctor", "Admin"):
                    # Nurse / non-Doctor can ONLY accept/dispense existing Doctor-approved medicines
                    try:
                        existing_meds = json.loads(existing["medications_json"] or "[]")
                        if not isinstance(existing_meds, list):
                            existing_meds = []
                    except Exception:
                        existing_meds = []
                    if not existing_meds:
                        raise ValueError("Doctor must add/approve medicine before Nurse can dispense.")
                    incoming_meds = body.get("medications") or []
                    for i, em in enumerate(existing_meds):
                        if i < len(incoming_meds) and isinstance(incoming_meds[i], dict):
                            em["dispensed"] = bool(incoming_meds[i].get("dispensed"))
                    medications = existing_meds
                else:
                    medications = self._normalize_medications(body.get("medications"))
                medications_json = json.dumps(medications)
                prescription_text = (body.get("prescription") or "").strip() or self._format_prescription_summary(medications)
            else:
                medications_json = existing["medications_json"] if "medications_json" in existing.keys() else "[]"
                prescription_text = (body.get("prescription", existing["prescription"]) or "").strip()

            ex_keys = set(existing.keys())
            bp_val = (body.get("bp", existing["bp"] if "bp" in ex_keys else "") or "").strip()
            hr_val = self._opt_float(body["heart_rate"]) if "heart_rate" in body else (existing["heart_rate"] if "heart_rate" in ex_keys else None)
            wt_val = self._opt_float(body["weight_kg"]) if "weight_kg" in body else (existing["weight_kg"] if "weight_kg" in ex_keys else None)
            o2_val = self._opt_float(body["sao2"]) if "sao2" in body else (existing["sao2"] if "sao2" in ex_keys else None)
            temp_val = self._opt_float(body["temperature_c"]) if "temperature_c" in body else (existing["temperature_c"] if "temperature_c" in ex_keys else None)
            bg_val = self._opt_float(body["blood_glucose"]) if "blood_glucose" in body else (existing["blood_glucose"] if "blood_glucose" in ex_keys else None)

            if any(k in body for k in ("bp", "heart_rate", "weight_kg", "sao2", "temperature_c", "blood_glucose")):
                vitals_text = self._format_vitals_summary(bp_val, hr_val, wt_val, o2_val, temp_val, bg_val)
            else:
                vitals_text = (body.get("vitals", existing["vitals"]) or "").strip()

            req_rx_title = (
                body.get("requested_rx_title", existing["requested_rx_title"] if "requested_rx_title" in ex_keys else "") or ""
            ).strip()
            req_rx_body = (
                body.get("requested_rx_body", existing["requested_rx_body"] if "requested_rx_body" in ex_keys else "") or ""
            ).strip()
            if "permission_letter" in body and isinstance(body.get("permission_letter"), dict):
                perm_json = json.dumps(body.get("permission_letter"))
            else:
                perm_json = existing["permission_letter_json"] if "permission_letter_json" in ex_keys else "{}"

            if doctor_name:
                self._remember_doctor_name(conn, doctor_name)
            conn.execute(
                """
                UPDATE appointments
                SET doctor_name = ?, appointment_date = ?, appointment_time = ?, stage = ?,
                    chief_complaint = ?, vitals = ?, bp = ?, heart_rate = ?, weight_kg = ?,
                    sao2 = ?, temperature_c = ?, blood_glucose = ?,
                    consultation_notes = ?, diagnosis = ?,
                    ordered_tests = ?, test_orders_json = ?, prescription = ?, medications_json = ?,
                    requested_rx_title = ?, requested_rx_body = ?, permission_letter_json = ?,
                    next_appointment_date = ?, next_notes = ?, updated_at = ?
                WHERE appointment_id = ?
                """,
                (
                    doctor_name,
                    (body.get("appointment_date", existing["appointment_date"]) or existing["appointment_date"]).strip(),
                    (body.get("appointment_time", existing["appointment_time"]) or "").strip(),
                    stage,
                    (body.get("chief_complaint", existing["chief_complaint"]) or "").strip(),
                    vitals_text,
                    bp_val, hr_val, wt_val, o2_val, temp_val, bg_val,
                    (body.get("consultation_notes", existing["consultation_notes"]) or "").strip(),
                    (body.get("diagnosis", existing["diagnosis"]) or "").strip(),
                    ordered_tests_text,
                    test_orders_json,
                    prescription_text,
                    medications_json,
                    req_rx_title,
                    req_rx_body,
                    perm_json,
                    next_date,
                    next_notes,
                    now,
                    aid,
                ),
            )

            # Optional: auto-create follow-up appointment when scheduling Next visit
            followup_id = None
            if body.get("create_followup") and next_date:
                followup_id = f"APT-{uuid.uuid4().hex[:8].upper()}"
                conn.execute(
                    """
                    INSERT INTO appointments
                        (appointment_id, patient_id, doctor_name, appointment_date, appointment_time, stage,
                         chief_complaint, next_notes, created_at, updated_at)
                    VALUES (?, ?, ?, ?, '09:00', 'Register', ?, ?, ?, ?)
                    """,
                    (
                        followup_id,
                        existing["patient_id"],
                        doctor_name,
                        next_date,
                        next_notes or f"Follow-up for {aid}",
                        "",
                        now,
                        now,
                    ),
                )

            updated_row = conn.execute(
                """
                SELECT a.*, p.full_name AS patient_name, p.gender, p.phone
                FROM appointments a LEFT JOIN patients p ON p.patient_id = a.patient_id
                WHERE a.appointment_id = ?
                """,
                (aid,),
            ).fetchone()
            target_cfg = stage_map.get(stage)
            if stage.lower() == "finish" or (target_cfg and target_cfg.get("function_key") == "finish"):
                self._sync_finished_appointment_to_visit(conn, updated_row)
            updated = self._serialize_appointment(updated_row)
            if followup_id:
                updated["followup_created"] = followup_id
        self._send_json(updated)

    def _handle_delete_appointment(self, aid: str) -> None:
        with db_session(self.db_path) as conn:
            cur = conn.execute("DELETE FROM appointments WHERE appointment_id = ?", (aid,))
            if cur.rowcount == 0:
                self._send_json({"error": f"Appointment '{aid}' not found."}, HTTPStatus.NOT_FOUND)
                return
        self._send_json({"deleted": aid})

    # =========================================================================
    # SCREEN 5: TEST RESULTS
    # =========================================================================
    def _handle_list_results(self, qs: Dict[str, str]) -> None:
        patient_id = qs.get("patient_id", "").strip()
        appointment_id = qs.get("appointment_id", "").strip()
        test_name = qs.get("test_name", "").strip()
        status = qs.get("status", "").strip()
        date_from = qs.get("date_from", "").strip()
        date_to = qs.get("date_to", "").strip()

        clauses = ["1=1"]
        params: List[Any] = []
        if patient_id:
            clauses.append("tr.patient_id = ?")
            params.append(patient_id)
        if appointment_id:
            clauses.append("tr.appointment_id = ?")
            params.append(appointment_id)
        if test_name:
            clauses.append("lower(tr.test_name) LIKE '%' || lower(?) || '%'")
            params.append(test_name)
        if status:
            clauses.append("tr.status = ?")
            params.append(status)
        if date_from:
            clauses.append("tr.test_date >= ?")
            params.append(date_from)
        if date_to:
            clauses.append("tr.test_date <= ?")
            params.append(date_to)

        sql = f"""
            SELECT tr.*, p.full_name AS patient_name
            FROM test_results tr
            LEFT JOIN patients p ON p.patient_id = tr.patient_id
            WHERE {' AND '.join(clauses)}
            ORDER BY tr.test_date DESC, tr.id DESC
            LIMIT 500
        """
        with db_session(self.db_path) as conn:
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
        self._send_json(rows)

    def _handle_create_result(self) -> None:
        body = self._read_json()
        pid = (body.get("patient_id") or "").strip()
        appt_id = (body.get("appointment_id") or "").strip()
        test_name = (body.get("test_name") or "").strip()
        if not pid or not test_name:
            raise ValueError("PatientID and TestName are required.")

        val = float(body["result_value"]) if body.get("result_value") not in (None, "") else None
        nmin = float(body["normal_min"]) if body.get("normal_min") not in (None, "") else None
        nmax = float(body["normal_max"]) if body.get("normal_max") not in (None, "") else None
        qual = (body.get("qualitative_value") or "").strip() or None
        unit = (body.get("unit") or "").strip()
        test_date = (body.get("test_date") or date.today().isoformat()).strip()

        with db_session(self.db_path) as conn:
            if not conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (pid,)).fetchone():
                raise ValueError(f"Patient '{pid}' does not exist.")
            cat = conn.execute("SELECT * FROM test_catalog WHERE lower(test_name) = lower(?)", (test_name,)).fetchone()
            crit_low = cat["critical_low"] if cat else None
            crit_high = cat["critical_high"] if cat else None
            category = body.get("test_category") or (cat["category"] if cat else "Other")

            status = calculate_status(val, nmin, nmax, crit_low, crit_high, qual)
            result_id = (body.get("result_id") or f"RES-{uuid.uuid4().hex[:8].upper()}").strip()
            image_path = (body.get("image_path") or "").strip()
            now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            conn.execute(
                """
                INSERT INTO test_results
                    (result_id, patient_id, appointment_id, test_name, test_category, result_value, qualitative_value,
                     unit, normal_min, normal_max, test_date, status, source, image_path, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Manual', ?, ?)
                """,
                (result_id, pid, appt_id, test_name, category, val, qual, unit, nmin, nmax, test_date, status, image_path, now),
            )
            created = dict(conn.execute("SELECT * FROM test_results WHERE result_id = ?", (result_id,)).fetchone())
        self._send_json(created, HTTPStatus.CREATED)

    def _handle_update_result(self, rid: str) -> None:
        body = self._read_json()
        test_name = (body.get("test_name") or "").strip()
        if not test_name:
            raise ValueError("TestName is required.")
        val = float(body["result_value"]) if body.get("result_value") not in (None, "") else None
        nmin = float(body["normal_min"]) if body.get("normal_min") not in (None, "") else None
        nmax = float(body["normal_max"]) if body.get("normal_max") not in (None, "") else None
        qual = (body.get("qualitative_value") or "").strip() or None
        unit = (body.get("unit") or "").strip()
        test_date = (body.get("test_date") or date.today().isoformat()).strip()

        with db_session(self.db_path) as conn:
            cat = conn.execute("SELECT * FROM test_catalog WHERE lower(test_name) = lower(?)", (test_name,)).fetchone()
            status = calculate_status(
                val, nmin, nmax,
                cat["critical_low"] if cat else None,
                cat["critical_high"] if cat else None,
                qual,
            )
            image_path_in = body.get("image_path")
            if image_path_in is not None:
                cur = conn.execute(
                    """
                    UPDATE test_results
                    SET test_name = ?, result_value = ?, qualitative_value = ?, unit = ?,
                        normal_min = ?, normal_max = ?, test_date = ?, status = ?, image_path = ?
                    WHERE result_id = ?
                    """,
                    (test_name, val, qual, unit, nmin, nmax, test_date, status, str(image_path_in).strip(), rid),
                )
            else:
                cur = conn.execute(
                    """
                    UPDATE test_results
                    SET test_name = ?, result_value = ?, qualitative_value = ?, unit = ?,
                        normal_min = ?, normal_max = ?, test_date = ?, status = ?
                    WHERE result_id = ?
                    """,
                    (test_name, val, qual, unit, nmin, nmax, test_date, status, rid),
                )
            if cur.rowcount == 0:
                self._send_json({"error": f"Test result '{rid}' not found."}, HTTPStatus.NOT_FOUND)
                return
            updated = dict(conn.execute("SELECT * FROM test_results WHERE result_id = ?", (rid,)).fetchone())
        self._send_json(updated)

    def _handle_upload_result_image(self) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            raise ValueError("No image file uploaded.")
        if length > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds 15 MB limit.")
        body = self.rfile.read(length)
        _, files = _parse_multipart(ct, body)
        if "file" not in files:
            raise ValueError("No image file uploaded.")
        orig_name, file_bytes, mime = files["file"]
        ext = Path(orig_name).suffix.lower()
        if ext not in ALLOWED_FILE_EXTENSIONS:
            raise ValueError("Only JPG, PNG, and PDF files are supported.")
        safe_name = f"res_{uuid.uuid4().hex[:10]}_{re.sub(r'[^A-Za-z0-9._-]', '_', orig_name)}"
        if is_r2_configured():
            r2_key = f"uploads/{safe_name}"
            r2_put_bytes(r2_key, file_bytes, content_type=mime or "application/octet-stream")
            saved_path = r2_key
        else:
            (UPLOAD_DIR / safe_name).write_bytes(file_bytes)
            saved_path = safe_name
        self._send_json({"image_path": saved_path, "file_name": orig_name}, HTTPStatus.CREATED)

    def _handle_result_image(self, rid: str) -> None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT image_path FROM test_results WHERE result_id = ?", (rid,)).fetchone()
        if not row or not (row["image_path"] or "").strip():
            self._send_json({"error": "No image attached to this test result."}, HTTPStatus.NOT_FOUND)
            return
        rel = str(row["image_path"]).lstrip("/")
        r2_key = rel if rel.startswith("uploads/") else f"uploads/{rel}"
        if is_r2_configured():
            r2_data = r2_get_bytes(r2_key)
            if r2_data is not None:
                mime = mimetypes.guess_type(rel)[0] or "application/octet-stream"
                self._send_bytes(r2_data, mime)
                return
        local_name = rel[len("uploads/"):] if rel.startswith("uploads/") else rel
        self._send_file(UPLOAD_DIR / local_name)

    def _handle_delete_result(self, rid: str) -> None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT image_path FROM test_results WHERE result_id = ?", (rid,)).fetchone()
            if not row:
                self._send_json({"error": f"Test result '{rid}' not found."}, HTTPStatus.NOT_FOUND)
                return
            img_path = (row["image_path"] or "").strip()
            conn.execute("DELETE FROM test_results WHERE result_id = ?", (rid,))
            if img_path:
                still_used = conn.execute("SELECT 1 FROM test_results WHERE image_path = ? LIMIT 1", (img_path,)).fetchone()
                if not still_used:
                    rel = img_path.lstrip("/")
                    r2_key = rel if rel.startswith("uploads/") else f"uploads/{rel}"
                    local_name = rel[len("uploads/"):] if rel.startswith("uploads/") else rel
                    if is_r2_configured():
                        try:
                            r2_delete(r2_key)
                        except Exception:
                            pass
                    p = UPLOAD_DIR / local_name
                    if p.exists():
                        p.unlink()
        self._send_json({"deleted": rid})

    # =========================================================================
    # SCREEN 6: MEDICAL REPORTS (JPG / PNG / PDF)
    # =========================================================================
    def _handle_list_reports(self, qs: Dict[str, str]) -> None:
        patient_id = qs.get("patient_id", "").strip()
        appointment_id = qs.get("appointment_id", "").strip()
        report_type = qs.get("report_type", "").strip()
        clauses = ["1=1"]
        params: List[Any] = []
        if patient_id:
            clauses.append("mr.patient_id = ?")
            params.append(patient_id)
        if appointment_id:
            clauses.append("mr.appointment_id = ?")
            params.append(appointment_id)
        if report_type:
            clauses.append("mr.report_type = ?")
            params.append(report_type)

        sql = f"""
            SELECT mr.*, p.full_name AS patient_name
            FROM medical_reports mr
            LEFT JOIN patients p ON p.patient_id = mr.patient_id
            WHERE {' AND '.join(clauses)}
            ORDER BY mr.upload_date DESC, mr.id DESC
        """
        with db_session(self.db_path) as conn:
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
        self._send_json(rows)

    def _handle_upload_report(self) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        if length > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds 15 MB limit.")
        body = self.rfile.read(length)

        if "multipart/form-data" in ct:
            fields, files = _parse_multipart(ct, body)
        else:
            fields = json.loads(body.decode("utf-8"))
            files = {}

        pid = fields.get("patient_id", "").strip()
        appt_id = fields.get("appointment_id", "").strip()
        report_type = fields.get("report_type", "Blood Test").strip()
        upload_date = fields.get("upload_date") or date.today().isoformat()
        notes = fields.get("notes", "").strip()

        if not pid:
            raise ValueError("PatientID is required.")
        if report_type not in ALLOWED_REPORT_TYPES:
            raise ValueError(f"ReportType must be one of {ALLOWED_REPORT_TYPES}.")

        file_name = None
        saved_rel = None
        mime_type = None
        file_size = 0

        if "file" in files:
            orig_name, file_bytes, mime = files["file"]
            ext = Path(orig_name).suffix.lower()
            if ext not in ALLOWED_FILE_EXTENSIONS:
                raise ValueError("Only JPG, PNG, and PDF files are supported.")
            safe_name = f"{uuid.uuid4().hex[:10]}_{re.sub(r'[^A-Za-z0-9._-]', '_', orig_name)}"
            if is_r2_configured():
                r2_key = f"uploads/{safe_name}"
                r2_put_bytes(r2_key, file_bytes, content_type=mime or "application/octet-stream")
                saved_rel = r2_key
            else:
                dest = UPLOAD_DIR / safe_name
                dest.write_bytes(file_bytes)
                saved_rel = safe_name
            file_name = orig_name
            mime_type = mime
            file_size = len(file_bytes)

        report_id = f"REP-{uuid.uuid4().hex[:8].upper()}"
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        with db_session(self.db_path) as conn:
            if not conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (pid,)).fetchone():
                raise ValueError(f"Patient '{pid}' does not exist.")
            conn.execute(
                """
                INSERT INTO medical_reports
                    (report_id, patient_id, appointment_id, report_type, upload_date, notes, file_name, file_path, mime_type, file_size, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (report_id, pid, appt_id, report_type, upload_date, notes, file_name, saved_rel, mime_type, file_size, now),
            )
            created = dict(conn.execute("SELECT * FROM medical_reports WHERE report_id = ?", (report_id,)).fetchone())
        self._send_json(created, HTTPStatus.CREATED)

    def _handle_report_file(self, rid: str, download: bool) -> None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT * FROM medical_reports WHERE report_id = ?", (rid,)).fetchone()
        if not row or not row["file_path"]:
            self._send_json({"error": "Attachment not found."}, HTTPStatus.NOT_FOUND)
            return
        rel = str(row["file_path"]).lstrip("/")
        r2_key = rel if rel.startswith("uploads/") else f"uploads/{rel}"
        dl_name = row["file_name"] if download else None
        if is_r2_configured():
            r2_data = r2_get_bytes(r2_key)
            if r2_data is not None:
                mime = row["mime_type"] or mimetypes.guess_type(row["file_name"] or rel)[0] or "application/octet-stream"
                self._send_bytes(r2_data, mime, download_name=dl_name)
                return
        local_name = rel[len("uploads/"):] if rel.startswith("uploads/") else rel
        self._send_file(UPLOAD_DIR / local_name, download_name=dl_name)

    def _handle_delete_report(self, rid: str) -> None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT file_path FROM medical_reports WHERE report_id = ?", (rid,)).fetchone()
            if not row:
                self._send_json({"error": f"Report '{rid}' not found."}, HTTPStatus.NOT_FOUND)
                return
            conn.execute("DELETE FROM medical_reports WHERE report_id = ?", (rid,))
            if row["file_path"]:
                rel = str(row["file_path"]).lstrip("/")
                r2_key = rel if rel.startswith("uploads/") else f"uploads/{rel}"
                local_name = rel[len("uploads/"):] if rel.startswith("uploads/") else rel
                if is_r2_configured():
                    try:
                        r2_delete(r2_key)
                    except Exception:
                        pass
                p = UPLOAD_DIR / local_name
                if p.exists():
                    p.unlink()
        self._send_json({"deleted": rid})

    # =========================================================================
    # SCREEN 7: ANALYTICS
    # =========================================================================
    def _handle_analytics(self, qs: Dict[str, str]) -> None:
        date_from = qs.get("date_from", "").strip()
        date_to = qs.get("date_to", "").strip()
        gender = qs.get("gender", "").strip()
        test_name = qs.get("test_name", "").strip()

        clauses = ["1=1"]
        params: List[Any] = []
        if date_from:
            clauses.append("tr.test_date >= ?")
            params.append(date_from)
        if date_to:
            clauses.append("tr.test_date <= ?")
            params.append(date_to)
        if gender:
            clauses.append("p.gender = ?")
            params.append(gender)
        if test_name:
            clauses.append("tr.test_name = ?")
            params.append(test_name)

        where_sql = " AND ".join(clauses)

        with db_session(self.db_path) as conn:
            total_patients = conn.execute(
                "SELECT COUNT(*) FROM patients WHERE (? = '' OR gender = ?)",
                (gender, gender),
            ).fetchone()[0]

            agg = conn.execute(
                f"""
                SELECT COUNT(*) AS total_tests,
                       SUM(CASE WHEN tr.status != 'Normal' THEN 1 ELSE 0 END) AS abnormal_results,
                       AVG(CASE WHEN lower(tr.test_name) = 'glucose' THEN tr.result_value END) AS avg_glucose,
                       AVG(CASE WHEN lower(tr.test_name) IN ('hemoglobin', 'hb') THEN tr.result_value END) AS avg_hemoglobin
                FROM test_results tr
                JOIN patients p ON p.patient_id = tr.patient_id
                WHERE {where_sql}
                """,
                params,
            ).fetchone()

            high_risk_patients = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT p.patient_id, p.full_name, p.gender,
                           SUM(CASE WHEN tr.status = 'Critical' THEN 1 ELSE 0 END) AS critical_count,
                           SUM(CASE WHEN tr.status != 'Normal' THEN 1 ELSE 0 END) AS abnormal_count
                    FROM test_results tr
                    JOIN patients p ON p.patient_id = tr.patient_id
                    WHERE {where_sql} AND tr.status != 'Normal'
                    GROUP BY p.patient_id, p.full_name, p.gender
                    HAVING critical_count >= 1 OR abnormal_count >= 2
                    ORDER BY critical_count DESC, abnormal_count DESC
                    """,
                    params,
                ).fetchall()
            ]

            monthly = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT substr(tr.test_date, 1, 7) AS month,
                           COUNT(*) AS total,
                           SUM(CASE WHEN tr.status != 'Normal' THEN 1 ELSE 0 END) AS abnormal
                    FROM test_results tr
                    JOIN patients p ON p.patient_id = tr.patient_id
                    WHERE {where_sql}
                    GROUP BY substr(tr.test_date, 1, 7)
                    ORDER BY month ASC
                    """,
                    params,
                ).fetchall()
            ]

            test_names = [
                r[0]
                for r in conn.execute("SELECT DISTINCT test_name FROM test_results ORDER BY test_name").fetchall()
            ]

        self._send_json(
            {
                "summary": {
                    "totalPatients": total_patients,
                    "monthlyTests": agg["total_tests"] or 0,
                    "avgGlucose": round(agg["avg_glucose"], 1) if agg["avg_glucose"] is not None else None,
                    "avgHemoglobin": round(agg["avg_hemoglobin"], 1) if agg["avg_hemoglobin"] is not None else None,
                    "highRiskPatientsCount": len(high_risk_patients),
                    "abnormalResults": agg["abnormal_results"] or 0,
                },
                "highRiskPatients": high_risk_patients,
                "monthlyBreakdown": monthly,
                "availableTestNames": test_names,
            }
        )

    # =========================================================================
    # AUTOMATION FLOWS (FLOW 1: EXCEL IMPORT, FLOW 2: OCR MEDICAL REPORT)
    # =========================================================================
    def _handle_excel_import(self) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        if length > MAX_UPLOAD_BYTES:
            raise ValueError("Excel file exceeds 15 MB limit.")
        body = self.rfile.read(length)
        _, files = _parse_multipart(ct, body)
        if "file" not in files:
            raise ValueError("No Excel/CSV file uploaded.")
        orig_name, file_bytes, _ = files["file"]
        result = import_excel_file(file_bytes, orig_name, self.db_path)
        self._send_json(result, HTTPStatus.CREATED)

    def _handle_ocr_extract(self) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        if "multipart/form-data" in ct:
            fields, files = _parse_multipart(ct, body)
            file_bytes, filename = (None, None)
            if "file" in files:
                filename, file_bytes, _ = files["file"]
            result = run_ocr_flow(
                patient_id=fields.get("patient_id", "").strip(),
                test_date=fields.get("test_date") or None,
                raw_text=fields.get("ocr_text") or None,
                file_bytes=file_bytes,
                filename=filename,
                db_path=self.db_path,
            )
        else:
            data = json.loads(body.decode("utf-8"))
            result = run_ocr_flow(
                patient_id=(data.get("patient_id") or "").strip(),
                test_date=data.get("test_date") or None,
                raw_text=data.get("ocr_text") or "",
                db_path=self.db_path,
            )
        self._send_json(result, HTTPStatus.CREATED)

    def _handle_ocr_preview(self) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        if length > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds 15 MB limit.")
        body = self.rfile.read(length)
        if "multipart/form-data" in ct:
            fields, files = _parse_multipart(ct, body)
            file_bytes, filename = (None, None)
            if "file" in files:
                filename, file_bytes, _ = files["file"]
            res = preview_ocr_report(
                raw_text=fields.get("ocr_text") or None,
                file_bytes=file_bytes,
                filename=filename,
                db_path=self.db_path,
            )
        else:
            data = json.loads(body.decode("utf-8"))
            res = preview_ocr_report(raw_text=data.get("ocr_text") or "", db_path=self.db_path)
        self._send_json(res)

    def _handle_batch_results(self) -> None:
        body = self._read_json()
        pid = (body.get("patient_id") or "").strip()
        test_date = (body.get("test_date") or date.today().isoformat()).strip()
        items = body.get("items")
        if not pid:
            raise ValueError("PatientID is required.")
        if not isinstance(items, list) or not items:
            raise ValueError("At least one test result row is required.")
        res = save_batch_results(
            patient_id=pid,
            test_date=test_date,
            items=items,
            source=body.get("source") or "Auto Lab Scan",
            db_path=self.db_path,
            appointment_id=(body.get("appointment_id") or "").strip(),
            image_path=(body.get("image_path") or "").strip(),
        )
        self._send_json(res, HTTPStatus.CREATED)

    def _handle_get_ai_ocr_settings(self) -> None:
        from .ocr_service import _get_ai_config

        cfg = _get_ai_config(self.db_path)
        key = cfg["api_key"]
        masked = f"{key[:6]}...{key[-4:]}" if len(key) > 12 else ("••••••" if key else "")
        self._send_json(
            {
                "configured": bool(key),
                "provider": cfg["provider"] or "auto",
                "maskedKey": masked,
                "model": cfg["model"],
            }
        )

    def _handle_save_ai_ocr_key(self) -> None:
        body = self._read_json()
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            if "api_key" in body:
                key = (body.get("api_key") or "").strip()
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES ('ai_ocr_key', ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, now),
                )
            if "provider" in body:
                prov = (body.get("provider") or "").strip().lower()
                if prov not in ("", "auto", "groq", "gemini"):
                    prov = ""
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES ('ai_ocr_provider', ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    ("" if prov == "auto" else prov, now),
                )
            if "model" in body:
                model = (body.get("model") or "").strip()
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES ('ai_ocr_model', ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (model, now),
                )
        self._handle_get_ai_ocr_settings()

    # =========================================================================
    # USER & ROLE MANAGEMENT (CREATE USER + HIDE / OPEN MENUS PER ROLE)
    # =========================================================================
    def _handle_list_roles(self) -> None:
        with db_session(self.db_path) as conn:
            rows = conn.execute("SELECT * FROM roles ORDER BY is_system DESC, name ASC").fetchall()
            out = []
            for r in rows:
                menus_raw = json.loads(r["menus_json"] or "{}")
                legacy_ur = bool(menus_raw.get("users-roles", False))
                norm_menus = {
                    m["key"]: bool(menus_raw[m["key"]]) if m["key"] in menus_raw else (legacy_ur if m["key"] in ("users", "roles") else False)
                    for m in MENU_DEFINITIONS
                }
                out.append(
                    {
                        "id": r["id"],
                        "name": r["name"],
                        "description": r["description"] or "",
                        "permissions": json.loads(r["permissions_json"] or "[]"),
                        "menus": norm_menus,
                        "is_system": bool(r["is_system"]),
                    }
                )
        self._send_json(out)

    def _handle_create_user(self) -> None:
        body = self._read_json()
        username = (body.get("username") or "").strip().lower()
        full_name = (body.get("full_name") or "").strip()
        email = (body.get("email") or "").strip().lower()
        role = (body.get("role") or "").strip()
        is_active = 1 if body.get("is_active", True) else 0

        if not username:
            raise ValueError("Username is required.")
        if not full_name:
            raise ValueError("Full Name is required.")
        if not email:
            raise ValueError("Email is required.")
        if not role:
            raise ValueError("Role is required.")
        password = body.get("password") or ""
        if len(password) < MIN_PASSWORD_LENGTH:
            raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")

        with db_session(self.db_path) as conn:
            if not conn.execute("SELECT 1 FROM roles WHERE name = ?", (role,)).fetchone():
                raise ValueError(f"Role '{role}' does not exist.")
            if conn.execute("SELECT 1 FROM users WHERE lower(username) = ?", (username,)).fetchone():
                raise ValueError(f"Username '{username}' already exists.")
            if conn.execute("SELECT 1 FROM users WHERE lower(email) = ?", (email,)).fetchone():
                raise ValueError(f"Email '{email}' already exists.")
            ph, ps = hash_password(password)
            cur = conn.execute(
                """
                INSERT INTO users (username, full_name, email, role, is_active, password_hash, password_salt)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (username, full_name, email, role, is_active, ph, ps),
            )
            created = dict(conn.execute(f"SELECT {USER_PUBLIC_COLUMNS} FROM users WHERE id = ?", (cur.lastrowid,)).fetchone())
        self._send_json(created, HTTPStatus.CREATED)

    def _handle_update_user(self, uid: int) -> None:
        body = self._read_json()
        full_name = (body.get("full_name") or "").strip()
        email = (body.get("email") or "").strip().lower()
        role = (body.get("role") or "").strip()
        is_active = 1 if body.get("is_active", True) else 0

        if not full_name or not email or not role:
            raise ValueError("Full Name, Email, and Role are required.")
        new_password = body.get("password") or ""
        if new_password and len(new_password) < MIN_PASSWORD_LENGTH:
            raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")

        with db_session(self.db_path) as conn:
            if not conn.execute("SELECT 1 FROM roles WHERE name = ?", (role,)).fetchone():
                raise ValueError(f"Role '{role}' does not exist.")
            target = conn.execute("SELECT username FROM users WHERE id = ?", (uid,)).fetchone()
            if target and target["username"] == "admin" and (not is_active or role != "Admin"):
                raise ValueError("The primary 'admin' account must stay active with the Admin role.")
            cur = conn.execute(
                """
                UPDATE users
                SET full_name = ?, email = ?, role = ?, is_active = ?
                WHERE id = ?
                """,
                (full_name, email, role, is_active, uid),
            )
            if cur.rowcount == 0:
                self._send_json({"error": f"User ID {uid} not found."}, HTTPStatus.NOT_FOUND)
                return
            if new_password:
                ph, ps = hash_password(new_password)
                conn.execute("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?", (ph, ps, uid))
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
            if not is_active:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
            updated = dict(conn.execute(f"SELECT {USER_PUBLIC_COLUMNS} FROM users WHERE id = ?", (uid,)).fetchone())
        self._send_json(updated)

    def _handle_delete_user(self, uid: int) -> None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT username FROM users WHERE id = ?", (uid,)).fetchone()
            if not row:
                self._send_json({"error": f"User ID {uid} not found."}, HTTPStatus.NOT_FOUND)
                return
            if row["username"] == "admin":
                raise ValueError("Cannot delete the primary system 'admin' account.")
            conn.execute("DELETE FROM users WHERE id = ?", (uid,))
        self._send_json({"deleted": uid})

    def _handle_create_role(self) -> None:
        body = self._read_json()
        name = (body.get("name") or "").strip()
        description = (body.get("description") or "").strip()
        raw_menus = body.get("menus") or {}
        raw_perms = body.get("permissions") or ["patients:read", "results:read", "reports:read", "visits:read", "analytics:read"]

        if not name:
            raise ValueError("Role name is required.")

        menus = {m["key"]: bool(raw_menus.get(m["key"], m["key"] == "dashboard")) for m in MENU_DEFINITIONS}
        perms = sorted(
            {
                str(p).strip().lower()
                for p in raw_perms
                if re.fullmatch(r"[a-z0-9_-]+:[a-z0-9_-]+", str(p).strip().lower())
            }
        )

        with db_session(self.db_path) as conn:
            if conn.execute("SELECT 1 FROM roles WHERE lower(name) = lower(?)", (name,)).fetchone():
                raise ValueError(f"Role '{name}' already exists.")
            conn.execute(
                """
                INSERT INTO roles (name, description, permissions_json, menus_json, is_system)
                VALUES (?, ?, ?, ?, 0)
                """,
                (name, description, json.dumps(perms), json.dumps(menus)),
            )
        self._send_json(
            {"name": name, "description": description, "permissions": perms, "menus": menus, "is_system": False},
            HTTPStatus.CREATED,
        )

    def _handle_update_role(self, role_name: str) -> None:
        body = self._read_json()
        with db_session(self.db_path) as conn:
            existing = conn.execute("SELECT * FROM roles WHERE name = ?", (role_name,)).fetchone()
            if not existing:
                self._send_json({"error": f"Role '{role_name}' not found."}, HTTPStatus.NOT_FOUND)
                return

            description = body.get("description", existing["description"] or "").strip()
            existing_menus = json.loads(existing["menus_json"] or "{}")
            incoming_menus = body.get("menus")
            if isinstance(incoming_menus, dict):
                menus = {m["key"]: bool(incoming_menus.get(m["key"], existing_menus.get(m["key"], False))) for m in MENU_DEFINITIONS}
            else:
                menus = {m["key"]: bool(existing_menus.get(m["key"], False)) for m in MENU_DEFINITIONS}

            # Safety guard: Admin always keeps 'roles' menu open so Admin cannot lock themselves out
            if role_name == "Admin":
                menus["roles"] = True

            existing_perms = json.loads(existing["permissions_json"] or "[]")
            incoming_perms = body.get("permissions")
            if isinstance(incoming_perms, list):
                perms = sorted(
                    {
                        str(p).strip().lower()
                        for p in incoming_perms
                        if re.fullmatch(r"[a-z0-9_-]+:[a-z0-9_-]+", str(p).strip().lower())
                    }
                )
            else:
                perms = existing_perms

            if role_name == "Admin" and "users:manage" not in perms:
                perms = sorted(set(perms) | {"users:manage"})

            conn.execute(
                """
                UPDATE roles
                SET description = ?, permissions_json = ?, menus_json = ?
                WHERE name = ?
                """,
                (description, json.dumps(perms), json.dumps(menus), role_name),
            )
        self._send_json(
            {"name": role_name, "description": description, "permissions": perms, "menus": menus, "is_system": bool(existing["is_system"])}
        )

    def _handle_delete_role(self, role_name: str) -> None:
        with db_session(self.db_path) as conn:
            existing = conn.execute("SELECT is_system FROM roles WHERE name = ?", (role_name,)).fetchone()
            if not existing:
                self._send_json({"error": f"Role '{role_name}' not found."}, HTTPStatus.NOT_FOUND)
                return
            if existing["is_system"]:
                raise ValueError(f"Built-in system role '{role_name}' cannot be deleted.")
            in_use = conn.execute("SELECT COUNT(*) FROM users WHERE role = ?", (role_name,)).fetchone()[0]
            if in_use > 0:
                raise ValueError(f"Cannot delete role '{role_name}' while {in_use} user(s) are assigned to it.")
            conn.execute("DELETE FROM roles WHERE name = ?", (role_name,))
        self._send_json({"deleted": role_name})

    # =========================================================================
    # PER-USER TABLE COLUMN VISIBILITY & ORDER PREFERENCES
    # =========================================================================
    def _get_user_column_prefs(self, user_id: int) -> Dict[str, Dict[str, List[str]]]:
        with db_session(self.db_path) as conn:
            rows = conn.execute(
                "SELECT table_key, hidden_cols_json, col_order_json FROM user_column_prefs WHERE user_id = ?",
                (user_id,),
            ).fetchall()
        out: Dict[str, Dict[str, List[str]]] = {}
        for r in rows:
            try:
                hidden = json.loads(r["hidden_cols_json"] or "[]")
                order = json.loads(r["col_order_json"] or "[]")
                out[r["table_key"]] = {
                    "hidden": [str(c) for c in hidden] if isinstance(hidden, list) else [],
                    "order": [str(c) for c in order] if isinstance(order, list) else [],
                }
            except Exception:
                out[r["table_key"]] = {"hidden": [], "order": []}
        return out

    def _handle_save_column_prefs(self, table_key: str) -> None:
        user = self._current_user()
        body = self._read_json()

        with db_session(self.db_path) as conn:
            existing = conn.execute(
                "SELECT hidden_cols_json, col_order_json FROM user_column_prefs WHERE user_id = ? AND table_key = ?",
                (user["id"], table_key),
            ).fetchone()
            prev_hidden = json.loads(existing["hidden_cols_json"]) if existing and existing["hidden_cols_json"] else []
            prev_order = json.loads(existing["col_order_json"]) if existing and existing["col_order_json"] else []

            if "hidden" in body:
                if not isinstance(body["hidden"], list):
                    raise ValueError("'hidden' must be a list of column keys.")
                clean_hidden = sorted({str(c).strip() for c in body["hidden"] if str(c).strip()})
            else:
                clean_hidden = prev_hidden

            if "order" in body:
                if not isinstance(body["order"], list):
                    raise ValueError("'order' must be a list of column keys.")
                seen = set()
                clean_order = []
                for c in body["order"]:
                    k = str(c).strip()
                    if k and k not in seen:
                        seen.add(k)
                        clean_order.append(k)
            else:
                clean_order = prev_order

            now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            conn.execute(
                """
                INSERT INTO user_column_prefs (user_id, table_key, hidden_cols_json, col_order_json, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id, table_key)
                DO UPDATE SET hidden_cols_json = excluded.hidden_cols_json,
                              col_order_json = excluded.col_order_json,
                              updated_at = excluded.updated_at
                """,
                (user["id"], table_key, json.dumps(clean_hidden), json.dumps(clean_order), now),
            )
        self._send_json({"table": table_key, "hidden": clean_hidden, "order": clean_order})

    # =========================================================================
    # MULTIPLE AI PROVIDERS MANAGEMENT (CRUD + SET DEFAULT)
    # =========================================================================
    def _mask_key(self, key: str) -> str:
        if not key:
            return ""
        return f"{key[:6]}...{key[-4:]}" if len(key) > 12 else "••••••"

    def _serialize_ai_provider(self, row: Any) -> Dict[str, Any]:
        return {
            "id": row["id"],
            "name": row["name"],
            "provider": row["provider"],
            "masked_key": self._mask_key(row["api_key"] or ""),
            "model": row["model"] or "",
            "base_url": row["base_url"] or "",
            "is_default": bool(row["is_default"]),
            "is_active": bool(row["is_active"]),
            "created_at": row["created_at"],
        }

    def _handle_list_ai_providers(self) -> None:
        with db_session(self.db_path) as conn:
            rows = conn.execute("SELECT * FROM ai_providers ORDER BY is_default DESC, id ASC").fetchall()
        self._send_json([self._serialize_ai_provider(r) for r in rows])

    def _handle_create_ai_provider(self) -> None:
        body = self._read_json()
        name = (body.get("name") or "").strip()
        provider = (body.get("provider") or "groq").strip().lower()
        api_key = (body.get("api_key") or "").strip()
        model = (body.get("model") or "").strip()
        base_url = (body.get("base_url") or "").strip()
        is_default = 1 if body.get("is_default") else 0
        is_active = 1 if body.get("is_active", True) else 0

        if not name:
            raise ValueError("AI Name is required.")
        if provider not in ("groq", "gemini", "openai", "openrouter", "custom"):
            raise ValueError("Provider must be groq, gemini, openai, openrouter, or custom.")
        if not api_key:
            raise ValueError("API Key is required.")

        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            if conn.execute("SELECT 1 FROM ai_providers WHERE lower(name) = lower(?)", (name,)).fetchone():
                raise ValueError(f"AI provider '{name}' already exists.")
            count = conn.execute("SELECT COUNT(*) FROM ai_providers").fetchone()[0]
            if count == 0:
                is_default = 1
            if is_default:
                conn.execute("UPDATE ai_providers SET is_default = 0")
            cur = conn.execute(
                """
                INSERT INTO ai_providers (name, provider, api_key, model, base_url, is_default, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (name, provider, api_key, model, base_url, is_default, is_active, now),
            )
            created = conn.execute("SELECT * FROM ai_providers WHERE id = ?", (cur.lastrowid,)).fetchone()
        self._send_json(self._serialize_ai_provider(created), HTTPStatus.CREATED)

    def _handle_update_ai_provider(self, aid: int) -> None:
        body = self._read_json()
        name = (body.get("name") or "").strip()
        provider = (body.get("provider") or "groq").strip().lower()
        new_key = (body.get("api_key") or "").strip()
        model = (body.get("model") or "").strip()
        base_url = (body.get("base_url") or "").strip()
        is_default = 1 if body.get("is_default") else 0
        is_active = 1 if body.get("is_active", True) else 0

        if not name:
            raise ValueError("AI Name is required.")
        if provider not in ("groq", "gemini", "openai", "openrouter", "custom"):
            raise ValueError("Provider must be groq, gemini, openai, openrouter, or custom.")

        with db_session(self.db_path) as conn:
            existing = conn.execute("SELECT * FROM ai_providers WHERE id = ?", (aid,)).fetchone()
            if not existing:
                self._send_json({"error": f"AI provider ID {aid} not found."}, HTTPStatus.NOT_FOUND)
                return
            if is_default:
                conn.execute("UPDATE ai_providers SET is_default = 0")
            final_key = new_key if new_key else existing["api_key"]
            conn.execute(
                """
                UPDATE ai_providers
                SET name = ?, provider = ?, api_key = ?, model = ?, base_url = ?, is_default = ?, is_active = ?
                WHERE id = ?
                """,
                (name, provider, final_key, model, base_url, is_default, is_active, aid),
            )
            updated = conn.execute("SELECT * FROM ai_providers WHERE id = ?", (aid,)).fetchone()
        self._send_json(self._serialize_ai_provider(updated))

    def _handle_set_default_ai_provider(self, aid: int) -> None:
        with db_session(self.db_path) as conn:
            existing = conn.execute("SELECT * FROM ai_providers WHERE id = ?", (aid,)).fetchone()
            if not existing:
                self._send_json({"error": f"AI provider ID {aid} not found."}, HTTPStatus.NOT_FOUND)
                return
            conn.execute("UPDATE ai_providers SET is_default = 0")
            conn.execute("UPDATE ai_providers SET is_default = 1, is_active = 1 WHERE id = ?", (aid,))
            updated = conn.execute("SELECT * FROM ai_providers WHERE id = ?", (aid,)).fetchone()
        self._send_json(self._serialize_ai_provider(updated))

    def _handle_delete_ai_provider(self, aid: int) -> None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT is_default FROM ai_providers WHERE id = ?", (aid,)).fetchone()
            if not row:
                self._send_json({"error": f"AI provider ID {aid} not found."}, HTTPStatus.NOT_FOUND)
                return
            conn.execute("DELETE FROM ai_providers WHERE id = ?", (aid,))
            if row["is_default"]:
                nxt = conn.execute("SELECT id FROM ai_providers WHERE is_active = 1 ORDER BY id ASC LIMIT 1").fetchone()
                if nxt:
                    conn.execute("UPDATE ai_providers SET is_default = 1 WHERE id = ?", (nxt["id"],))
        self._send_json({"deleted": aid})

    # =========================================================================
    # CLINIC BRANDING CUSTOMIZATION (LOGO, NAME, SUBTITLE, COLOR)
    # =========================================================================
    def _with_branding_urls(self, cfg: Dict[str, Any]) -> Dict[str, Any]:
        cfg["logo_url"] = f"/api/branding/logo?v={cfg['logo_file']}" if cfg.get("logo_file") else ""
        cfg["print_header_logo_url"] = (
            f"/api/branding/header-logo?v={cfg['print_header_logo_file']}"
            if cfg.get("print_header_logo_file")
            else ""
        )
        raw_map = cfg.get("report_logos") if isinstance(cfg.get("report_logos"), dict) else {}
        clean_map = {
            k: str(v).strip()
            for k, v in raw_map.items()
            if k in REPORT_LOGO_TYPES and str(v or "").strip()
        }
        cfg["report_logos"] = clean_map
        cfg["report_logo_urls"] = {
            k: f"/api/branding/header-logo?report={k}&v={v}"
            for k, v in clean_map.items()
        }
        return cfg

    def _get_branding(self) -> Dict[str, Any]:
        cfg: Dict[str, Any] = {
            k: (dict(v) if isinstance(v, dict) else v)
            for k, v in DEFAULT_BRANDING.items()
        }
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT value FROM app_settings WHERE key = 'branding'").fetchone()
            if row:
                try:
                    saved = json.loads(row["value"] or "{}")
                    if isinstance(saved, dict):
                        for k in DEFAULT_BRANDING:
                            if k in saved and saved[k] is not None:
                                if k == "report_logos" and isinstance(saved[k], dict):
                                    cfg[k] = dict(saved[k])
                                else:
                                    cfg[k] = str(saved[k])
                except Exception:
                    pass
        return self._with_branding_urls(cfg)

    def _save_branding_dict(self, cfg: Dict[str, Any]) -> Dict[str, Any]:
        clean: Dict[str, Any] = {}
        for k, default_val in DEFAULT_BRANDING.items():
            if k == "report_logos":
                raw = cfg.get(k) if isinstance(cfg.get(k), dict) else {}
                clean[k] = {rk: str(rv).strip() for rk, rv in raw.items() if rk in REPORT_LOGO_TYPES and str(rv or "").strip()}
            else:
                clean[k] = str(cfg.get(k, default_val))
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with db_session(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO app_settings (key, value, updated_at)
                VALUES ('branding', ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (json.dumps(clean), now),
            )
        return self._with_branding_urls(clean)

    def _delete_branding_upload(self, file_ref: str) -> None:
        if not file_ref:
            return
        rel = str(file_ref).lstrip("/")
        r2_key = rel if rel.startswith("uploads/") else f"uploads/{rel}"
        local_name = rel[len("uploads/"):] if rel.startswith("uploads/") else rel
        if is_r2_configured():
            try:
                r2_delete(r2_key)
            except Exception:
                pass
        old = UPLOAD_DIR / local_name
        if old.exists():
            old.unlink()

    def _handle_save_branding(self) -> None:
        body = self._read_json()
        cur = self._get_branding()
        brand_name = (body.get("brand_name", cur["brand_name"]) or "").strip()
        brand_subtitle = (body.get("brand_subtitle", cur["brand_subtitle"]) or "").strip()
        logo_text = (body.get("logo_text", cur["logo_text"]) or "+").strip()[:4]
        primary_color = (body.get("primary_color", cur["primary_color"]) or "#0078D4").strip()
        report_print_name = (body.get("report_print_name", cur.get("report_print_name", "")) or "").strip()
        allowed_report_keys = REPORT_LOGO_TYPES
        raw_reports = body.get(
            "print_header_logo_reports",
            cur.get("print_header_logo_reports", ",".join(REPORT_LOGO_TYPES)),
        )
        if isinstance(raw_reports, list):
            report_list = [str(x).strip() for x in raw_reports if str(x).strip() in allowed_report_keys]
        else:
            report_list = [x.strip() for x in str(raw_reports or "").split(",") if x.strip() in allowed_report_keys]
        print_header_logo_reports = ",".join(dict.fromkeys(report_list))

        if not brand_name:
            raise ValueError("Brand name is required.")
        if not re.fullmatch(r"#[0-9A-Fa-f]{6}", primary_color):
            raise ValueError("Primary color must be a valid hex color (e.g. #0078D4).")

        logo_file = cur.get("logo_file", "")
        if body.get("clear_logo"):
            self._delete_branding_upload(logo_file)
            logo_file = ""

        print_header_logo_file = cur.get("print_header_logo_file", "")
        if body.get("clear_print_header_logo"):
            self._delete_branding_upload(print_header_logo_file)
            print_header_logo_file = ""

        report_logos = dict(cur.get("report_logos") or {})
        if body.get("clear_all_report_logos"):
            for rk, rf in list(report_logos.items()):
                self._delete_branding_upload(rf)
            report_logos = {}
        clear_rpt = (body.get("clear_report_logo") or "").strip()
        if clear_rpt and clear_rpt in report_logos:
            self._delete_branding_upload(report_logos[clear_rpt])
            del report_logos[clear_rpt]

        updated = self._save_branding_dict(
            {
                "brand_name": brand_name[:60],
                "brand_subtitle": brand_subtitle[:80],
                "logo_text": logo_text or "+",
                "primary_color": primary_color,
                "logo_file": logo_file,
                "report_print_name": report_print_name[:120],
                "print_header_logo_file": print_header_logo_file,
                "print_header_logo_reports": print_header_logo_reports,
                "report_logos": report_logos,
            }
        )
        self._send_json(updated)

    def _handle_upload_branding_logo(
        self, field_key: str = "logo_file", prefix: str = "brand_logo_", report_type: str = ""
    ) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        if length > 5 * 1024 * 1024:
            raise ValueError("Logo image exceeds 5 MB limit.")
        body = self.rfile.read(length)
        fields, files = _parse_multipart(ct, body)
        if "file" not in files:
            raise ValueError("No logo image uploaded.")
        orig_name, file_bytes, _ = files["file"]
        ext = Path(orig_name).suffix.lower()
        if ext not in ALLOWED_LOGO_EXTENSIONS:
            raise ValueError("Logo must be PNG, JPG, SVG, or WEBP.")

        rpt_key = (report_type or fields.get("report_type") or "").strip()
        if rpt_key and rpt_key not in REPORT_LOGO_TYPES:
            raise ValueError(f"Unsupported report type '{rpt_key}'.")

        cur = self._get_branding()
        if rpt_key:
            r_map = dict(cur.get("report_logos") or {})
            self._delete_branding_upload(r_map.get(rpt_key, ""))
            new_name = f"rpt_logo_{rpt_key}_{uuid.uuid4().hex[:8]}{ext}"
        else:
            self._delete_branding_upload(cur.get(field_key, ""))
            new_name = f"{prefix}{uuid.uuid4().hex[:8]}{ext}"

        mime_logo = mimetypes.guess_type(new_name)[0] or "image/png"
        if is_r2_configured():
            saved_ref = f"uploads/{new_name}"
            r2_put_bytes(saved_ref, file_bytes, content_type=mime_logo)
        else:
            (UPLOAD_DIR / new_name).write_bytes(file_bytes)
            saved_ref = new_name

        if rpt_key:
            r_map = dict(cur.get("report_logos") or {})
            r_map[rpt_key] = saved_ref
            cur["report_logos"] = r_map
        else:
            cur[field_key] = saved_ref
        updated = self._save_branding_dict(cur)
        self._send_json(updated, HTTPStatus.CREATED)

    def _handle_get_branding_logo(self, field_key: str = "logo_file", report_type: str = "") -> None:
        cfg = self._get_branding()
        logo_file = ""
        if report_type and report_type in REPORT_LOGO_TYPES:
            logo_file = (cfg.get("report_logos") or {}).get(report_type, "")
        if not logo_file:
            logo_file = cfg.get(field_key, "")
        if not logo_file:
            self._send_json({"error": "No custom logo set"}, HTTPStatus.NOT_FOUND)
            return
        rel = str(logo_file).lstrip("/")
        r2_key = rel if rel.startswith("uploads/") else f"uploads/{rel}"
        if is_r2_configured():
            r2_data = r2_get_bytes(r2_key)
            if r2_data is not None:
                mime = mimetypes.guess_type(rel)[0] or "image/png"
                self._send_bytes(r2_data, mime)
                return
        local_name = rel[len("uploads/"):] if rel.startswith("uploads/") else rel
        self._send_file(UPLOAD_DIR / local_name)

    # =========================================================================
    # DATABASE BACKUP & RESTORE (HOT SQLITE SNAPSHOT + UPLOADS ZIP)
    # =========================================================================
    def _collect_db_counts(self) -> Dict[str, int]:
        tables = (
            "patients", "appointments", "test_results", "medical_reports",
            "clinical_visits", "users", "roles", "learned_test_aliases",
        )
        counts: Dict[str, int] = {}
        with db_session(self.db_path) as conn:
            for tbl in tables:
                try:
                    counts[tbl] = int(conn.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0])
                except Exception:
                    counts[tbl] = 0
        return counts

    def _handle_backup_info(self) -> None:
        db_size = self.db_path.stat().st_size if self.db_path.exists() else 0
        upload_files = [p for p in UPLOAD_DIR.rglob("*") if p.is_file() and p.name != ".gitkeep"] if UPLOAD_DIR.exists() else []
        upload_bytes = sum(p.stat().st_size for p in upload_files)
        safety_dir = self.db_path.parent / "backups"
        safety_files: List[Dict[str, Any]] = []
        if safety_dir.exists():
            for p in sorted(safety_dir.glob("*.db"), key=lambda x: x.stat().st_mtime, reverse=True)[:10]:
                safety_files.append({
                    "name": p.name,
                    "size_bytes": p.stat().st_size,
                    "created_at": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
                })
        self._send_json({
            "db_path": str(self.db_path),
            "db_size_bytes": db_size,
            "upload_files_count": len(upload_files),
            "upload_total_bytes": upload_bytes,
            "counts": self._collect_db_counts(),
            "safety_backups": safety_files,
            "r2": get_r2_status(),
        })

    def _collect_referenced_upload_keys(self) -> set:
        """Return normalized 'uploads/...' keys currently referenced in clinic.db."""
        used = set()
        with db_session(self.db_path) as conn:
            for row in conn.execute("SELECT file_path FROM medical_reports WHERE file_path IS NOT NULL AND file_path != ''").fetchall():
                rel = str(row["file_path"]).lstrip("/")
                used.add(rel if rel.startswith("uploads/") else f"uploads/{rel}")
            for row in conn.execute("SELECT image_path FROM test_results WHERE image_path IS NOT NULL AND image_path != ''").fetchall():
                rel = str(row["image_path"]).lstrip("/")
                used.add(rel if rel.startswith("uploads/") else f"uploads/{rel}")
        branding = self._get_branding()
        for key in ("logo_file", "print_header_logo_file"):
            logo = (branding.get(key) or "").strip().lstrip("/")
            if logo:
                used.add(logo if logo.startswith("uploads/") else f"uploads/{logo}")
        for rlogo in (branding.get("report_logos") or {}).values():
            rel_rl = str(rlogo or "").strip().lstrip("/")
            if rel_rl:
                used.add(rel_rl if rel_rl.startswith("uploads/") else f"uploads/{rel_rl}")
        return used

    def _handle_r2_unused_images(self) -> None:
        if not is_r2_configured():
            raise ValueError("Cloudflare R2 is not configured.")
        all_objs = r2_list_objects("uploads/")
        used_keys = self._collect_referenced_upload_keys()
        unused = [o for o in all_objs if o["key"] not in used_keys]
        self._send_json({
            "total_r2_images": len(all_objs),
            "used_images": len(all_objs) - len(unused),
            "unused_count": len(unused),
            "unused_bytes": sum(o["size"] for o in unused),
            "unused_files": unused,
        })

    def _handle_r2_cleanup_unused(self) -> None:
        if not is_r2_configured():
            raise ValueError("Cloudflare R2 is not configured.")
        all_objs = r2_list_objects("uploads/")
        used_keys = self._collect_referenced_upload_keys()
        unused = [o for o in all_objs if o["key"] not in used_keys]
        deleted: List[str] = []
        freed_bytes = 0
        for obj in unused:
            if r2_delete(obj["key"]):
                deleted.append(obj["key"])
                freed_bytes += obj["size"]
        self._send_json({
            "deleted_count": len(deleted),
            "freed_bytes": freed_bytes,
            "deleted_keys": deleted,
        })

    def _handle_r2_sync_now(self) -> None:
        if not is_r2_configured():
            raise ValueError("Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.")
        res = sync_db_to_r2(self.db_path)
        if not res.get("synced"):
            raise ValueError(res.get("error") or "Failed to sync database to Cloudflare R2.")
        self._send_json(res)

    def _snapshot_sqlite_bytes(self) -> bytes:
        """Create a consistent hot backup of SQLite using sqlite3.Connection.backup()."""
        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
            tmp_path = Path(tf.name)
        try:
            src = sqlite3.connect(self.db_path)
            dst = sqlite3.connect(tmp_path)
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()
            return tmp_path.read_bytes()
        finally:
            if tmp_path.exists():
                tmp_path.unlink()

    def _handle_backup_download(self, qs: Dict[str, str]) -> None:
        fmt = (qs.get("format") or "zip").strip().lower()
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        db_bytes = self._snapshot_sqlite_bytes()

        if fmt == "db":
            fname = f"clinic_backup_{stamp}.db"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(db_bytes)))
            self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
            self.end_headers()
            self.wfile.write(db_bytes)
            return

        buf = io.BytesIO()
        manifest = {
            "app": "ClinicLab",
            "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "counts": self._collect_db_counts(),
        }
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("clinic.db", db_bytes)
            zf.writestr("manifest.json", json.dumps(manifest, indent=2))
            if UPLOAD_DIR.exists():
                for p in UPLOAD_DIR.rglob("*"):
                    if p.is_file() and p.name != ".gitkeep":
                        rel = p.relative_to(UPLOAD_DIR).as_posix()
                        zf.write(p, arcname=f"uploads/{rel}")

        zip_bytes = buf.getvalue()
        fname = f"clinic_backup_{stamp}.zip"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/zip")
        self.send_header("Content-Length", str(len(zip_bytes)))
        self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
        self.end_headers()
        self.wfile.write(zip_bytes)

    def _handle_backup_restore(self) -> None:
        ct = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            raise ValueError("No backup file uploaded.")
        if length > 100 * 1024 * 1024:
            raise ValueError("Backup file exceeds 100 MB limit.")
        body = self.rfile.read(length)
        _, files = _parse_multipart(ct, body)
        if "file" not in files:
            raise ValueError("Please choose a .zip or .db backup file.")

        orig_name, file_bytes, _ = files["file"]
        ext = Path(orig_name).suffix.lower()
        if ext not in (".zip", ".db", ".sqlite", ".sqlite3"):
            raise ValueError("Backup file must be a .zip full backup or .db SQLite database.")

        db_bytes: Optional[bytes] = None
        upload_entries: List[Tuple[str, bytes]] = []

        if ext == ".zip":
            try:
                with zipfile.ZipFile(io.BytesIO(file_bytes), "r") as zf:
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        norm = info.filename.replace("\\", "/").lstrip("/")
                        if norm == "clinic.db" or (db_bytes is None and norm.endswith(".db")):
                            db_bytes = zf.read(info)
                        elif norm.startswith("uploads/"):
                            rel = norm[len("uploads/"):]
                            if rel and ".." not in Path(rel).parts and Path(rel).name != ".gitkeep":
                                upload_entries.append((rel, zf.read(info)))
            except zipfile.BadZipFile:
                raise ValueError("Uploaded file is not a valid ZIP archive.")
            if not db_bytes:
                raise ValueError("ZIP backup does not contain clinic.db.")
        else:
            db_bytes = file_bytes

        if not db_bytes.startswith(b"SQLite format 3\x00"):
            raise ValueError("Uploaded database is not a valid SQLite 3 file.")

        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
            tmp_restore = Path(tf.name)
        try:
            tmp_restore.write_bytes(db_bytes)
            # Validate integrity and required clinic tables before touching live DB
            chk = sqlite3.connect(tmp_restore)
            try:
                ic = chk.execute("PRAGMA integrity_check").fetchone()
                if not ic or str(ic[0]).lower() != "ok":
                    raise ValueError("Backup database failed SQLite integrity check.")
                tbls = {r[0] for r in chk.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
                if not {"patients", "users"}.issubset(tbls):
                    raise ValueError("Backup database is missing required clinic tables (patients, users).")
            finally:
                chk.close()

            # Automatically save a pre-restore safety snapshot
            safety_dir = self.db_path.parent / "backups"
            safety_dir.mkdir(parents=True, exist_ok=True)
            safety_name = f"pre_restore_{datetime.now().strftime('%Y%m%d_%H%M%S')}.db"
            (safety_dir / safety_name).write_bytes(self._snapshot_sqlite_bytes())

            # Restore validated DB into live DB using sqlite3 backup API
            src = sqlite3.connect(tmp_restore)
            dst = sqlite3.connect(self.db_path)
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()

            # Ensure any new schema migrations are present on restored DB
            init_db(self.db_path)

            # Restore upload files directly to R2 when configured (otherwise to local disk)
            uploads_restored = 0
            for rel, ubytes in upload_entries:
                if is_r2_configured():
                    mime, _ = mimetypes.guess_type(rel)
                    r2_put_bytes(f"uploads/{rel}", ubytes, content_type=mime or "application/octet-stream")
                    uploads_restored += 1
                else:
                    target = (UPLOAD_DIR / rel).resolve()
                    if str(target).startswith(str(UPLOAD_DIR.resolve())):
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target.write_bytes(ubytes)
                        uploads_restored += 1
        finally:
            if tmp_restore.exists():
                tmp_restore.unlink()

        self._send_json({
            "restored": True,
            "sourceFile": orig_name,
            "safetyBackup": safety_name,
            "uploadsRestored": uploads_restored,
            "counts": self._collect_db_counts(),
        })

    # =========================================================================
    # STATIC FILES
    # =========================================================================
    def _serve_static(self, path: str) -> None:
        rel = "index.html" if path in {"", "/"} else path.lstrip("/")
        target = (STATIC_DIR / rel).resolve()
        if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.exists():
            target = STATIC_DIR / "index.html"
        self._send_file(target)


def run_server(host: str = "127.0.0.1", port: int = 8000, db_path: Path = DB_PATH) -> None:
    restore_db_from_r2_if_missing(db_path)
    init_db(db_path)
    seed_sample_patients_if_empty(db_path)

    class BoundHandler(ClinicRequestHandler):
        pass

    BoundHandler.db_path = db_path
    httpd = ThreadingHTTPServer((host, port), BoundHandler)
    print(f"\n  Doctor Test Results Management System running at http://{host}:{port}")
    print("  Press Ctrl+C to stop.\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        httpd.server_close()
