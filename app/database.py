"""SQLite database schema, connection management, and TestCatalog seeding."""

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Iterator

from .security import DEFAULT_PASSWORDS, hash_password
from .config import (
    DB_PATH,
    DEFAULT_ROLE_DESCRIPTIONS,
    DEFAULT_ROLE_MENUS,
    DEFAULT_USERS,
    DEFAULT_WORKFLOW_STAGES,
    ROLE_PERMISSIONS,
)

# Comprehensive clinical test catalog mapped directly from doctor workbook (2073- MORM Pheareach M29.xlsm)
INITIAL_TEST_CATALOG = [
    # (TestName, ExcelHeader, Category, DefaultUnit, NormalMin, NormalMax, CriticalLow, CriticalHigh)
    ("WBC", "WBC", "Hematology", "10^9/L", 4.0, 10.0, 2.0, 30.0),
    ("RBC", "RBC", "Hematology", "10^12/L", 4.2, 5.9, 2.5, 7.5),
    ("Hemoglobin", "Hb", "Hematology", "g/dL", 12.0, 17.5, 7.0, 20.0),
    ("Hematocrit", "Ht", "Hematology", "%", 36.0, 50.0, 20.0, 60.0),
    ("MCV", "MCV", "Hematology", "fL", 80.0, 100.0, 60.0, 120.0),
    ("MCH", "MCH", "Hematology", "pg", 27.0, 32.0, 18.0, 40.0),
    ("MCHC", "MCHC", "Hematology", "g/dL", 32.0, 36.0, 25.0, 40.0),
    ("RDW", "RDW", "Hematology", "%", 11.5, 15.0, None, 25.0),
    ("MPV", "MPV", "Hematology", "fL", 7.0, 12.0, None, None),
    ("Platelets", "Pl", "Hematology", "10^9/L", 150.0, 450.0, 50.0, 1000.0),
    ("Neutrophils", "Neutro", "Hematology", "%", 40.0, 75.0, 15.0, 92.0),
    ("Lymphocytes", "Lympho", "Hematology", "%", 20.0, 45.0, 5.0, 80.0),
    ("Monocytes", "Mono", "Hematology", "%", 2.0, 10.0, None, 25.0),
    ("Eosinophils", "Eosino", "Hematology", "%", 0.0, 6.0, None, 20.0),
    ("Basophils", "Baso", "Hematology", "%", 0.0, 2.0, None, 10.0),
    ("ESR", "ESR", "Hematology", "mm/hr", 0.0, 20.0, None, 100.0),
    ("CRP", "CRP", "Hematology", "mg/L", 0.0, 5.0, None, 100.0),
    ("PT", "PT", "Cardiac & Coagulation", "sec", 11.0, 13.5, None, 30.0),
    ("INR", "INR", "Cardiac & Coagulation", "ratio", 0.8, 1.2, None, 5.0),
    ("APTT", "APTT", "Cardiac & Coagulation", "sec", 25.0, 35.0, None, 70.0),
    ("D-Dimer", "D-Dimer", "Cardiac & Coagulation", "ng/mL", 0.0, 500.0, None, 4000.0),
    ("Troponin I", "Troponin I", "Cardiac & Coagulation", "ng/mL", 0.0, 0.04, None, 0.4),
    ("Troponin T", "Troponin T", "Cardiac & Coagulation", "ng/L", 0.0, 14.0, None, 100.0),
    ("CKMB", "CKMB", "Cardiac & Coagulation", "U/L", 0.0, 25.0, None, 100.0),
    ("Glucose", "Glucose", "Glycemic & Metabolic", "mg/dL", 70.0, 100.0, 45.0, 300.0),
    ("HbA1c", "HbA1c", "Glycemic & Metabolic", "%", 4.0, 5.6, None, 10.0),
    ("C-Peptide", "C peptid", "Glycemic & Metabolic", "nmol/L", 0.27, 1.27, None, None),
    ("Calcium", "Ca", "Electrolytes", "mg/dL", 8.5, 10.5, 6.5, 13.0),
    ("Total Cholesterol", "Cholest", "Lipid Panel", "mg/dL", 0.0, 200.0, None, 350.0),
    ("HDL Cholesterol", "HDL", "Lipid Panel", "mg/dL", 40.0, 100.0, 20.0, None),
    ("LDL Cholesterol", "LDL", "Lipid Panel", "mg/dL", 0.0, 100.0, None, 250.0),
    ("Triglycerides", "Trigly", "Lipid Panel", "mg/dL", 0.0, 150.0, None, 500.0),
    ("Uric Acid", "Uric", "Renal", "mg/dL", 3.4, 7.0, None, 12.0),
    ("Creatinine", "Cr", "Renal", "mg/dL", 0.7, 1.3, None, 4.0),
    ("Creatinine Clearance", "CrcL", "Renal", "mL/min", 90.0, 140.0, 15.0, None),
    ("Cystatin C", "Cystatin C", "Renal", "mg/L", 0.53, 0.95, None, 3.0),
    ("Urea", "Uree", "Renal", "mg/dL", 15.0, 45.0, None, 150.0),
    ("BUN", "BUN", "Renal", "mg/dL", 7.0, 20.0, None, 80.0),
    ("Total Protein", "Protein", "Liver", "g/dL", 6.0, 8.3, 4.0, None),
    ("Albumin", "Albumin", "Liver", "g/dL", 3.5, 5.0, 2.0, None),
    ("TSH", "TSH", "Endocrine & Immunology", "mIU/L", 0.4, 4.0, 0.05, 20.0),
    ("Cortisol", "Cortisol", "Endocrine & Immunology", "µg/dL", 6.0, 23.0, None, None),
    ("ASLO", "ASLO", "Endocrine & Immunology", "IU/mL", 0.0, 200.0, None, None),
    ("Rheumatoid Factor", "RF", "Endocrine & Immunology", "IU/mL", 0.0, 14.0, None, None),
    ("Sodium", "Na", "Electrolytes", "mmol/L", 136.0, 145.0, 120.0, 160.0),
    ("Potassium", "K", "Electrolytes", "mmol/L", 3.5, 5.1, 2.5, 6.5),
    ("Chloride", "Cl", "Electrolytes", "mmol/L", 98.0, 107.0, 80.0, 120.0),
    ("AST (SGOT)", "AST", "Liver", "U/L", 0.0, 40.0, None, 500.0),
    ("ALT (SGPT)", "ALT", "Liver", "U/L", 0.0, 41.0, None, 500.0),
    ("Gamma GT", "Gamma GT", "Liver", "U/L", 0.0, 60.0, None, 500.0),
    ("AFP", "AFP", "Liver", "ng/mL", 0.0, 10.0, None, 400.0),
    ("HBsAb", "HBsAb", "Infectious & Serology", "qualitative", None, None, None, None),
    ("HBV (HBsAg)", "HBV", "Infectious & Serology", "qualitative", None, None, None, None),
    ("HCV", "HCV", "Infectious & Serology", "qualitative", None, None, None, None),
    ("H. pylori", "H pylori", "Infectious & Serology", "qualitative", None, None, None, None),
    ("Salmonella (Widal)", "Salmonella", "Infectious & Serology", "titer", None, None, None, None),
    ("Microalbumin", "Microalbumin", "Urine", "mg/L", 0.0, 30.0, None, 300.0),
    ("Creatininurie", "Creatininurie", "Urine", "mg/dL", 20.0, 320.0, None, None),
]


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session(db_path: Path = DB_PATH) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path = DB_PATH) -> None:
    """Create all tables, indexes, default RBAC users, and clinical TestCatalog."""
    with db_session(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS patients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                patient_id TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                gender TEXT NOT NULL CHECK(gender IN ('Male','Female','Other')),
                dob TEXT,
                phone TEXT,
                address TEXT,
                blood_group TEXT CHECK(blood_group IS NULL OR blood_group = '' OR blood_group IN ('O+','O-','A+','A-','B+','B-','AB+','AB-')),
                patient_type TEXT DEFAULT 'Home' CHECK(patient_type IS NULL OR patient_type = '' OR patient_type IN ('Home','Work')),
                height_cm REAL,
                weight_kg REAL,
                temperature_c REAL,
                chronic_condition TEXT,
                medical_history TEXT,
                created_date TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS test_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                result_id TEXT NOT NULL UNIQUE,
                patient_id TEXT NOT NULL,
                appointment_id TEXT DEFAULT '',
                test_name TEXT NOT NULL,
                test_category TEXT DEFAULT 'Other',
                result_value REAL,
                qualitative_value TEXT,
                unit TEXT,
                normal_min REAL,
                normal_max REAL,
                test_date TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('Normal','High','Low','Critical')),
                source TEXT DEFAULT 'Manual',
                image_path TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS medical_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                report_id TEXT NOT NULL UNIQUE,
                patient_id TEXT NOT NULL,
                appointment_id TEXT DEFAULT '',
                report_type TEXT NOT NULL,
                upload_date TEXT NOT NULL,
                notes TEXT,
                file_name TEXT,
                file_path TEXT,
                mime_type TEXT,
                file_size INTEGER DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS clinical_visits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                visit_id TEXT NOT NULL UNIQUE,
                patient_id TEXT NOT NULL,
                visit_date TEXT NOT NULL,
                chief_complaint TEXT,
                weight_kg REAL,
                blood_pressure TEXT,
                heart_rate REAL,
                sao2 REAL,
                temperature_c REAL,
                blood_glucose REAL,
                diagnosis TEXT,
                management_plan TEXT,
                FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS appointments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                appointment_id TEXT NOT NULL UNIQUE,
                patient_id TEXT NOT NULL,
                doctor_name TEXT DEFAULT '',
                appointment_date TEXT NOT NULL,
                appointment_time TEXT DEFAULT '',
                stage TEXT NOT NULL DEFAULT 'Register',
                chief_complaint TEXT DEFAULT '',
                vitals TEXT DEFAULT '',
                bp TEXT DEFAULT '',
                heart_rate REAL,
                weight_kg REAL,
                sao2 REAL,
                temperature_c REAL,
                blood_glucose REAL,
                consultation_notes TEXT DEFAULT '',
                diagnosis TEXT DEFAULT '',
                ordered_tests TEXT DEFAULT '',
                test_orders_json TEXT DEFAULT '[]',
                prescription TEXT DEFAULT '',
                medications_json TEXT DEFAULT '[]',
                requested_rx_title TEXT DEFAULT '',
                requested_rx_body TEXT DEFAULT '',
                permission_letter_json TEXT DEFAULT '{}',
                next_appointment_date TEXT DEFAULT '',
                next_notes TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS appointment_workflow_stages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                stage_key TEXT NOT NULL UNIQUE,
                stage_name TEXT NOT NULL UNIQUE,
                sort_order INTEGER NOT NULL DEFAULT 0,
                function_key TEXT NOT NULL DEFAULT 'doctor_checkup',
                badge_tone TEXT NOT NULL DEFAULT 'info',
                allowed_roles_json TEXT NOT NULL DEFAULT '[]',
                allowed_users_json TEXT NOT NULL DEFAULT '[]',
                is_active INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS test_catalog (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                test_name TEXT NOT NULL UNIQUE,
                excel_header TEXT,
                category TEXT NOT NULL,
                default_unit TEXT,
                normal_min REAL,
                normal_max REAL,
                critical_low REAL,
                critical_high REAL
            );

            CREATE TABLE IF NOT EXISTS learned_test_aliases (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                alias_key TEXT NOT NULL UNIQUE,
                canonical_name TEXT NOT NULL,
                default_unit TEXT DEFAULT '',
                normal_min REAL,
                normal_max REAL,
                source TEXT DEFAULT 'file_upload',
                seen_count INTEGER DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS roles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT DEFAULT '',
                permissions_json TEXT NOT NULL,
                menus_json TEXT NOT NULL,
                is_system INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                role TEXT NOT NULL,
                is_active INTEGER DEFAULT 1
            );

            CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(full_name);
            CREATE INDEX IF NOT EXISTS idx_results_patient ON test_results(patient_id);
            CREATE INDEX IF NOT EXISTS idx_results_date ON test_results(test_date);
            CREATE INDEX IF NOT EXISTS idx_results_status ON test_results(status);
            CREATE INDEX IF NOT EXISTS idx_results_name ON test_results(test_name);
            CREATE INDEX IF NOT EXISTS idx_reports_patient ON medical_reports(patient_id);
            CREATE INDEX IF NOT EXISTS idx_visits_patient ON clinical_visits(patient_id);
            """
        )

        # Migrate legacy medical_reports CHECK constraint if present so ECG / Endoscopy types work cleanly
        mr_sql_row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='medical_reports'"
        ).fetchone()
        if mr_sql_row and "CHECK(report_type IN" in (mr_sql_row["sql"] or ""):
            conn.executescript(
                """
                PRAGMA foreign_keys = OFF;
                ALTER TABLE medical_reports RENAME TO medical_reports_legacy_bak;
                CREATE TABLE medical_reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id TEXT NOT NULL UNIQUE,
                    patient_id TEXT NOT NULL,
                    report_type TEXT NOT NULL,
                    upload_date TEXT NOT NULL,
                    notes TEXT,
                    file_name TEXT,
                    file_path TEXT,
                    mime_type TEXT,
                    file_size INTEGER DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
                );
                INSERT INTO medical_reports
                SELECT * FROM medical_reports_legacy_bak;
                DROP TABLE medical_reports_legacy_bak;
                PRAGMA foreign_keys = ON;
                """
            )

        # Ensure patients.temperature_c and patients.patient_type columns exist on upgraded databases
        p_cols = {r["name"] for r in conn.execute("PRAGMA table_info(patients)").fetchall()}
        if "temperature_c" not in p_cols:
            conn.execute("ALTER TABLE patients ADD COLUMN temperature_c REAL")
        if "patient_type" not in p_cols:
            conn.execute("ALTER TABLE patients ADD COLUMN patient_type TEXT DEFAULT 'Home'")
        if "chronic_condition" not in p_cols:
            conn.execute("ALTER TABLE patients ADD COLUMN chronic_condition TEXT")
        conn.execute("UPDATE patients SET patient_type = 'Home' WHERE patient_type IS NULL OR patient_type = ''")

        # Ensure appointments structured vitals and JSON columns exist on upgraded databases
        a_cols = {r["name"] for r in conn.execute("PRAGMA table_info(appointments)").fetchall()}
        if "test_orders_json" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN test_orders_json TEXT DEFAULT '[]'")
        if "medications_json" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN medications_json TEXT DEFAULT '[]'")
        for col_name, col_def in (
            ("bp", "TEXT DEFAULT ''"),
            ("heart_rate", "REAL"),
            ("weight_kg", "REAL"),
            ("sao2", "REAL"),
            ("temperature_c", "REAL"),
            ("blood_glucose", "REAL"),
            ("requested_rx_title", "TEXT DEFAULT ''"),
            ("requested_rx_body", "TEXT DEFAULT ''"),
            ("permission_letter_json", "TEXT DEFAULT '{}'"),
        ):
            if col_name not in a_cols:
                conn.execute(f"ALTER TABLE appointments ADD COLUMN {col_name} {col_def}")

        cv_cols = {r["name"] for r in conn.execute("PRAGMA table_info(clinical_visits)").fetchall()}
        for col_name, col_def in (("temperature_c", "REAL"), ("blood_glucose", "REAL")):
            if col_name not in cv_cols:
                conn.execute(f"ALTER TABLE clinical_visits ADD COLUMN {col_name} {col_def}")

        # Ensure test_results.appointment_id and image_path exist on upgraded databases
        tr_cols = {r["name"] for r in conn.execute("PRAGMA table_info(test_results)").fetchall()}
        if "appointment_id" not in tr_cols:
            conn.execute("ALTER TABLE test_results ADD COLUMN appointment_id TEXT DEFAULT ''")
        if "image_path" not in tr_cols:
            conn.execute("ALTER TABLE test_results ADD COLUMN image_path TEXT DEFAULT ''")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_results_appt ON test_results(appointment_id)")

        mr_cols = {r["name"] for r in conn.execute("PRAGMA table_info(medical_reports)").fetchall()}
        if "appointment_id" not in mr_cols:
            conn.execute("ALTER TABLE medical_reports ADD COLUMN appointment_id TEXT DEFAULT ''")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_reports_appt ON medical_reports(appointment_id)")

        # Seed default appointment workflow stages if empty
        if conn.execute("SELECT COUNT(*) FROM appointment_workflow_stages").fetchone()[0] == 0:
            now_wf = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            for idx, st in enumerate(DEFAULT_WORKFLOW_STAGES):
                conn.execute(
                    """
                    INSERT OR IGNORE INTO appointment_workflow_stages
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
                        now_wf,
                    ),
                )

        # Migrate legacy users table if it has a hardcoded CHECK(role IN (...)) constraint
        tbl_sql_row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'"
        ).fetchone()
        if tbl_sql_row and "CHECK(role IN" in (tbl_sql_row["sql"] or ""):
            conn.executescript(
                """
                ALTER TABLE users RENAME TO users_legacy_bak;
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    full_name TEXT NOT NULL,
                    email TEXT NOT NULL UNIQUE,
                    role TEXT NOT NULL,
                    is_active INTEGER DEFAULT 1
                );
                INSERT INTO users (id, username, full_name, email, role, is_active)
                SELECT id, username, full_name, email, role, is_active FROM users_legacy_bak;
                DROP TABLE users_legacy_bak;
                """
            )

        # Authentication: password columns + sessions table
        user_cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "password_hash" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")
        if "password_salt" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN password_salt TEXT")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS user_column_prefs (
                user_id INTEGER NOT NULL,
                table_key TEXT NOT NULL,
                hidden_cols_json TEXT NOT NULL,
                col_order_json TEXT DEFAULT '[]',
                updated_at TEXT NOT NULL,
                PRIMARY KEY (user_id, table_key),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )
        pref_cols = {r["name"] for r in conn.execute("PRAGMA table_info(user_column_prefs)").fetchall()}
        if "col_order_json" not in pref_cols:
            conn.execute("ALTER TABLE user_column_prefs ADD COLUMN col_order_json TEXT DEFAULT '[]'")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS ai_providers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                provider TEXT NOT NULL,
                api_key TEXT NOT NULL,
                model TEXT DEFAULT '',
                base_url TEXT DEFAULT '',
                is_default INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """
        )
        # Migrate legacy ai_providers CHECK constraint if present so new providers like 'codecraft' work seamlessly
        ai_sql_row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_providers'"
        ).fetchone()
        if ai_sql_row and "CHECK(provider IN" in (ai_sql_row["sql"] or ""):
            conn.executescript(
                """
                ALTER TABLE ai_providers RENAME TO ai_providers_legacy_bak;
                CREATE TABLE ai_providers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    provider TEXT NOT NULL,
                    api_key TEXT NOT NULL,
                    model TEXT DEFAULT '',
                    base_url TEXT DEFAULT '',
                    is_default INTEGER DEFAULT 0,
                    is_active INTEGER DEFAULT 1,
                    created_at TEXT NOT NULL
                );
                INSERT INTO ai_providers (id, name, provider, api_key, model, base_url, is_default, is_active, created_at)
                SELECT id, name, provider, api_key, model, base_url, is_default, is_active, created_at FROM ai_providers_legacy_bak;
                DROP TABLE ai_providers_legacy_bak;
                """
            )
        # Auto-migrate legacy single ai_ocr_key from app_settings if ai_providers is empty
        if conn.execute("SELECT COUNT(*) FROM ai_providers").fetchone()[0] == 0:
            old_key_row = conn.execute("SELECT value FROM app_settings WHERE key = 'ai_ocr_key'").fetchone()
            if old_key_row and str(old_key_row["value"]).strip():
                k = str(old_key_row["value"]).strip()
                prov_row = conn.execute("SELECT value FROM app_settings WHERE key = 'ai_ocr_provider'").fetchone()
                mod_row = conn.execute("SELECT value FROM app_settings WHERE key = 'ai_ocr_model'").fetchone()
                prov = (prov_row["value"] if prov_row and prov_row["value"] in ("groq", "gemini") else ("groq" if k.startswith("gsk_") else "gemini"))
                mod = (mod_row["value"] if mod_row and mod_row["value"] else "")
                now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                conn.execute(
                    """
                    INSERT OR IGNORE INTO ai_providers (name, provider, api_key, model, base_url, is_default, is_active, created_at)
                    VALUES (?, ?, ?, ?, '', 1, 1, ?)
                    """,
                    (f"Default {prov.title()}", prov, k, mod, now_str),
                )

        # Seed default roles with permissions & menu visibility
        for role_name, perms in ROLE_PERMISSIONS.items():
            conn.execute(
                """
                INSERT OR IGNORE INTO roles (name, description, permissions_json, menus_json, is_system)
                VALUES (?, ?, ?, ?, 1)
                """,
                (
                    role_name,
                    DEFAULT_ROLE_DESCRIPTIONS.get(role_name, ""),
                    json.dumps(sorted(perms)),
                    json.dumps(DEFAULT_ROLE_MENUS.get(role_name, {})),
                ),
            )

        # Seed default users
        for u in DEFAULT_USERS:
            conn.execute(
                """
                INSERT OR IGNORE INTO users (username, full_name, email, role, is_active)
                VALUES (?, ?, ?, ?, 1)
                """,
                (u["username"], u["full_name"], u["email"], u["role"]),
            )

        # Give seeded accounts a default password if they have none yet
        for row in conn.execute(
            "SELECT id, username FROM users WHERE password_hash IS NULL OR password_hash = ''"
        ).fetchall():
            default_pw = DEFAULT_PASSWORDS.get(row["username"])
            if default_pw:
                ph, ps = hash_password(default_pw)
                conn.execute(
                    "UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?",
                    (ph, ps, row["id"]),
                )

        # Seed clinical TestCatalog
        for item in INITIAL_TEST_CATALOG:
            conn.execute(
                """
                INSERT OR IGNORE INTO test_catalog
                    (test_name, excel_header, category, default_unit, normal_min, normal_max, critical_low, critical_high)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                item,
            )


def seed_sample_patients_if_empty(db_path: Path = DB_PATH) -> None:
    """Seed realistic clinic sample records only if the database has 0 patients."""
    with db_session(db_path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
        if count > 0:
            return

        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        sample_patients = [
            ("PT-1001", "Sokha Meas", "Female", "1986-04-12", "+855 12 345 678", "Phnom Penh, Chamkarmon", "O+", "Home", 162, 58.0, "Type 2 Diabetes", "Type 2 Diabetes (controlled), mild anemia", now),
            ("PT-1002", "Vannak Dara", "Male", "1974-09-23", "+855 17 889 102", "Phnom Penh, Toul Kork", "A+", "Work", 173, 82.5, "Hypertension", "Hypertension, hyperlipidemia", now),
            ("PT-1003", "Channary Lim", "Female", "1995-11-05", "+855 92 441 900", "Siem Reap, Svay Dangkum", "B+", "Home", 158, 52.0, None, "Annual wellness checkup", now),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO patients
                (patient_id, full_name, gender, dob, phone, address, blood_group, patient_type, height_cm, weight_kg, chronic_condition, medical_history, created_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            sample_patients,
        )

        sample_results = [
            ("RES-1001", "PT-1001", "Glucose", "Glycemic & Metabolic", 148.0, None, "mg/dL", 70.0, 100.0, "2026-09-14", "High", "Manual", now),
            ("RES-1002", "PT-1001", "Hemoglobin", "Hematology", 10.6, None, "g/dL", 12.0, 17.5, "2026-09-14", "Low", "Manual", now),
            ("RES-1003", "PT-1001", "HbA1c", "Glycemic & Metabolic", 6.8, None, "%", 4.0, 5.6, "2026-10-18", "High", "Manual", now),
            ("RES-1004", "PT-1002", "Glucose", "Glycemic & Metabolic", 318.0, None, "mg/dL", 70.0, 100.0, "2026-10-20", "Critical", "Manual", now),
            ("RES-1005", "PT-1002", "LDL Cholesterol", "Lipid Panel", 162.0, None, "mg/dL", 0.0, 100.0, "2026-10-20", "High", "Manual", now),
            ("RES-1006", "PT-1002", "Creatinine", "Renal", 1.12, None, "mg/dL", 0.7, 1.3, "2026-11-05", "Normal", "Manual", now),
            ("RES-1007", "PT-1002", "Hemoglobin", "Hematology", 14.8, None, "g/dL", 12.0, 17.5, "2026-11-05", "Normal", "Manual", now),
            ("RES-1008", "PT-1003", "Glucose", "Glycemic & Metabolic", 88.0, None, "mg/dL", 70.0, 100.0, "2026-11-12", "Normal", "Manual", now),
            ("RES-1009", "PT-1003", "Hemoglobin", "Hematology", 13.4, None, "g/dL", 12.0, 17.5, "2026-11-12", "Normal", "Manual", now),
            ("RES-1010", "PT-1003", "TSH", "Endocrine & Immunology", 2.1, None, "mIU/L", 0.4, 4.0, "2026-11-12", "Normal", "Manual", now),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO test_results
                (result_id, patient_id, test_name, test_category, result_value, qualitative_value, unit, normal_min, normal_max, test_date, status, source, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            sample_results,
        )

        sample_reports = [
            ("REP-1001", "PT-1001", "Blood Test", "2026-10-18", "Quarterly HbA1c & CBC panel follow-up.", None, None, None, 0, now),
            ("REP-1002", "PT-1002", "X-Ray", "2026-11-05", "Chest X-Ray normal cardiac silhouette, clear lung fields.", None, None, None, 0, now),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO medical_reports
                (report_id, patient_id, report_type, upload_date, notes, file_name, file_path, mime_type, file_size, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            sample_reports,
        )
