"""Flow 1: Excel Import Service.

Supports BOTH:
1. Standard 7-column Excel/CSV table:
   PatientID, TestName, ResultValue, Unit, NormalMin, NormalMax, TestDate
2. Doctor Clinical Workbook (.xlsm / .xlsx) matching '2073- MORM Pheareach M29.xlsm'
   ('Résumé' sheet with demographics + longitudinal visit & lab matrix AN4:DB...).
Zero external dependencies (uses Python stdlib zipfile + xml.etree.ElementTree + csv).
"""

import csv
import io
import re
import uuid
import zipfile
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .database import DB_PATH, db_session
from .status_engine import calculate_status

NS = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _col_to_index(ref: str) -> Tuple[str, int]:
    col = "".join(ch for ch in ref if ch.isalpha())
    idx = 0
    for ch in col:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return col, idx


def _parse_date(raw: Optional[str]) -> str:
    """Parse DD-MM-YYYY, YYYY-MM-DD, DD/MM/YYYY, or Excel serial date into YYYY-MM-DD."""
    if raw is None:
        return date.today().isoformat()
    s = str(raw).strip()
    if not s:
        return date.today().isoformat()

    # Excel serial date (e.g., 45627 -> 2024-12-01)
    if re.fullmatch(r"\d{5}(\.\d+)?", s):
        serial = int(float(s))
        if 30000 <= serial <= 65000:
            return (date(1899, 12, 30) + timedelta(days=serial)).isoformat()

    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return date.today().isoformat()


def _parse_float(raw: Optional[str]) -> Optional[float]:
    if raw is None:
        return None
    s = str(raw).strip().replace(",", ".")
    m = re.match(r"^-?\d+(\.\d+)?([eE][+-]?\d+)?$", s)
    if m:
        return float(s)
    # Handle leading numeric values like "69.6 kg" or "135 mg postprandial"
    m2 = re.match(r"^(-?\d+(?:\.\d+)?)\s*(?:mg|kg|g|%|mmol|u/l|iu)", s, re.IGNORECASE)
    if m2:
        return float(m2.group(1))
    return None


def _read_xlsx_sheets(file_bytes: bytes) -> Dict[str, List[Dict[int, str]]]:
    """Read all sheets from an .xlsx/.xlsm archive into {sheet_name: [{col_idx: value}, ...]}."""
    sheets_out: Dict[str, List[Dict[int, str]]] = {}
    with zipfile.ZipFile(io.BytesIO(file_bytes), "r") as z:
        ss: List[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("main:si", NS):
                ss.append("".join(t.text or "" for t in si.findall(".//main:t", NS)))

        wb = ET.fromstring(z.read("xl/workbook.xml"))
        sheet_names = [s.attrib["name"] for s in wb.findall(".//main:sheet", NS)]

        for idx, name in enumerate(sheet_names, 1):
            xml_path = f"xl/worksheets/sheet{idx}.xml"
            if xml_path not in z.namelist():
                continue
            sroot = ET.fromstring(z.read(xml_path))
            rows_map: Dict[int, Dict[int, str]] = {}
            max_r = 0
            for row in sroot.findall(".//main:sheetData/main:row", NS):
                rnum = int(row.attrib["r"])
                row_dict: Dict[int, str] = {}
                for c in row.findall("main:c", NS):
                    _, ci = _col_to_index(c.attrib["r"])
                    t = c.attrib.get("t")
                    v = c.find("main:v", NS)
                    if v is not None and v.text is not None:
                        val = ss[int(v.text)] if t == "s" else v.text
                        if val is not None and str(val).strip() != "":
                            row_dict[ci] = str(val).strip()
                if row_dict:
                    rows_map[rnum] = row_dict
                    max_r = max(max_r, rnum)
            sheets_out[name] = [rows_map.get(r, {}) for r in range(1, max_r + 1)]
    return sheets_out


def _normalize_blood_group(raw: Optional[str]) -> str:
    if not raw:
        return ""
    s = raw.strip().upper()
    if s in {"O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"}:
        return s
    if s in {"O", "A", "B", "AB"}:
        return f"{s}+"
    return ""


def _infer_gender_from_filename(filename: str) -> str:
    # Matches patterns like "2073- MORM Pheareach M29.xlsm"
    if re.search(r"\bF\d{1,3}\b", filename, re.IGNORECASE):
        return "Female"
    if re.search(r"\bM\d{1,3}\b", filename, re.IGNORECASE):
        return "Male"
    return "Other"


def import_excel_file(
    file_bytes: bytes,
    filename: str,
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Import either a CSV, standard 7-col XLSX, or Doctor Clinical Workbook (.xlsm/.xlsx)."""
    ext = Path(filename).suffix.lower()
    if ext == ".csv":
        return _import_standard_csv(file_bytes, db_path)
    if ext in {".xlsx", ".xlsm"}:
        sheets = _read_xlsx_sheets(file_bytes)
        if "Résumé" in sheets:
            return _import_doctor_workbook(sheets["Résumé"], filename, db_path)
        first_sheet = next(iter(sheets.values()), [])
        return _import_standard_sheet(first_sheet, db_path)
    raise ValueError(f"Unsupported import file type '{ext}'. Please upload .xlsx, .xlsm, or .csv.")


def _import_standard_csv(file_bytes: bytes, db_path: Path) -> Dict[str, Any]:
    text = file_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows = [dict(r) for r in reader]
    return _insert_standard_rows(rows, db_path, source="Excel Import")


def _import_standard_sheet(sheet_rows: List[Dict[int, str]], db_path: Path) -> Dict[str, Any]:
    if not sheet_rows:
        raise ValueError("Uploaded spreadsheet is empty.")
    header_row = next((r for r in sheet_rows if r), {})
    col_map = {ci: h.strip() for ci, h in header_row.items()}
    start_idx = sheet_rows.index(header_row) + 1
    records: List[Dict[str, str]] = []
    for row in sheet_rows[start_idx:]:
        if not row:
            continue
        rec = {col_map[ci]: val for ci, val in row.items() if ci in col_map}
        if any(rec.values()):
            records.append(rec)
    return _insert_standard_rows(records, db_path, source="Excel Import")


def _insert_standard_rows(rows: List[Dict[str, str]], db_path: Path, source: str) -> Dict[str, Any]:
    created_results = 0
    created_patients = 0
    errors: List[str] = []
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    with db_session(db_path) as conn:
        catalog = {
            r["test_name"].lower(): dict(r)
            for r in conn.execute("SELECT * FROM test_catalog").fetchall()
        }

        for idx, row in enumerate(rows, start=2):
            # Case-insensitive key lookup
            norm = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
            patient_id = norm.get("patientid") or norm.get("patient_id") or ""
            test_name = norm.get("testname") or norm.get("test_name") or ""
            if not patient_id or not test_name:
                errors.append(f"Row {idx}: Missing PatientID or TestName.")
                continue

            # Ensure patient exists
            exists = conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
            if not exists:
                conn.execute(
                    """
                    INSERT INTO patients (patient_id, full_name, gender, created_date)
                    VALUES (?, ?, 'Other', ?)
                    """,
                    (patient_id, f"Patient {patient_id}", now),
                )
                created_patients += 1

            cat = catalog.get(test_name.lower(), {})
            val_raw = norm.get("resultvalue") or norm.get("result_value") or ""
            val_num = _parse_float(val_raw)
            qual = None if val_num is not None else (val_raw or None)

            unit = norm.get("unit") or cat.get("default_unit") or ""
            nmin = _parse_float(norm.get("normalmin") or norm.get("normal_min"))
            nmax = _parse_float(norm.get("normalmax") or norm.get("normal_max"))
            if nmin is None:
                nmin = cat.get("normal_min")
            if nmax is None:
                nmax = cat.get("normal_max")

            test_date = _parse_date(norm.get("testdate") or norm.get("test_date"))
            status = calculate_status(
                val_num,
                nmin,
                nmax,
                cat.get("critical_low"),
                cat.get("critical_high"),
                qual,
            )

            result_id = f"RES-{uuid.uuid4().hex[:8].upper()}"
            conn.execute(
                """
                INSERT INTO test_results
                    (result_id, patient_id, test_name, test_category, result_value, qualitative_value,
                     unit, normal_min, normal_max, test_date, status, source, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    result_id,
                    patient_id,
                    cat.get("test_name", test_name),
                    cat.get("category", "Other"),
                    val_num,
                    qual,
                    unit,
                    nmin,
                    nmax,
                    test_date,
                    status,
                    source,
                    now,
                ),
            )
            created_results += 1

        learned_items = [
            {
                "rawTestName": r.get("TestName") or r.get("testname") or "",
                "testName": r.get("TestName") or r.get("testname") or "",
                "unit": r.get("Unit") or r.get("unit") or "",
                "normalMin": _parse_float(r.get("NormalMin") or r.get("normalmin")),
                "normalMax": _parse_float(r.get("NormalMax") or r.get("normalmax")),
            }
            for r in rows
            if (r.get("TestName") or r.get("testname") or "").strip()
        ]

    from .ocr_service import learn_aliases_from_items
    learned_keys = learn_aliases_from_items(learned_items, source="excel_import", db_path=db_path)

    return {
        "format": "Standard Excel/CSV Table",
        "patientsCreated": created_patients,
        "resultsCreated": created_results,
        "visitsCreated": 0,
        "reportsCreated": 0,
        "learnedKeys": learned_keys,
        "errors": errors,
    }


def _import_doctor_workbook(
    rows: List[Dict[int, str]],
    filename: str,
    db_path: Path,
) -> Dict[str, Any]:
    """Import doctor's clinical tracking workbook ('Résumé' sheet from 2073- MORM Pheareach M29.xlsm)."""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    def cell(r: int, c: int) -> str:
        if 1 <= r <= len(rows):
            return rows[r - 1].get(c, "").strip()
        return ""

    # Demographics from Résumé left block:
    # D4 (col 4) = FullName, C5 (col 3) = Age, AE5 (col 31) = NIP (PatientID)
    # D7 (col 4) = HeightCm, K7 (col 11) = WeightKg
    full_name = cell(4, 4) or Path(filename).stem
    nip = cell(5, 31)
    file_prefix = re.match(r"^(\d+)", Path(filename).stem)
    patient_id = nip or (f"PT-{file_prefix.group(1)}" if file_prefix else f"PT-{uuid.uuid4().hex[:6].upper()}")
    gender = _infer_gender_from_filename(filename)

    age_num = _parse_float(cell(5, 3))
    dob = None
    if age_num and 0 < age_num < 120:
        # Derive approximate birth year from first visit or current year
        ref_year = 2023 if "2023" in cell(4, 31) else date.today().year
        dob = f"{int(ref_year - age_num)}-01-01"

    height_cm = _parse_float(cell(7, 4))
    weight_kg = _parse_float(cell(7, 11))

    # Header row 4 from column AN (40) onward
    header_row = rows[3] if len(rows) >= 4 else {}
    lab_headers: Dict[int, str] = {ci: h.strip() for ci, h in header_row.items() if ci >= 40}

    # Find blood group from 'Groupage' column if present
    blood_group = ""
    medical_history_notes: List[str] = []
    for r_idx in range(4, min(len(rows), 40)):
        r = rows[r_idx]
        if not r:
            continue
        for ci, h in lab_headers.items():
            if h.lower() == "groupage" and ci in r and not blood_group:
                blood_group = _normalize_blood_group(r[ci])
            if h.lower() == "atcd" and ci in r and r[ci]:
                medical_history_notes.append(r[ci])

    results_created = 0
    visits_created = 0
    reports_created = 0
    patients_created = 0

    with db_session(db_path) as conn:
        # Map Excel column headers -> TestCatalog
        catalog_by_excel: Dict[str, Dict[str, Any]] = {}
        for r in conn.execute("SELECT * FROM test_catalog").fetchall():
            d = dict(r)
            if d.get("excel_header"):
                catalog_by_excel[d["excel_header"].strip().lower()] = d
            catalog_by_excel[d["test_name"].strip().lower()] = d

        existing = conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
        if not existing:
            conn.execute(
                """
                INSERT INTO patients
                    (patient_id, full_name, gender, dob, blood_group, height_cm, weight_kg, medical_history, created_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    patient_id,
                    full_name.title(),
                    gender,
                    dob,
                    blood_group or None,
                    height_cm,
                    weight_kg,
                    "; ".join(dict.fromkeys(medical_history_notes)) or "Imported from Doctor Clinical Workbook",
                    now,
                ),
            )
            patients_created = 1

        # Process longitudinal visit rows (Row 5 onward where Date col 40 or CC/Imageries exists)
        non_lab_cols = {
            "date", "cc", "atcd", "poids", "ta matin", "hr", "sao2",
            "groupage", "imageries", "diagnostics", "mgt", "eradiquer h pylorie",
        }

        for r_idx in range(4, min(len(rows), 50)):
            r = rows[r_idx]
            if not r:
                continue
            visit_date_raw = r.get(40)
            if not visit_date_raw:
                continue
            visit_date = _parse_date(visit_date_raw)

            # Extract visit fields
            cc = next((r[ci] for ci, h in lab_headers.items() if h.lower() == "cc" and ci in r), None)
            w_val = _parse_float(next((r[ci] for ci, h in lab_headers.items() if h.lower() == "poids" and ci in r), None))
            bp = next((r[ci] for ci, h in lab_headers.items() if h.lower() == "ta matin" and ci in r), None)
            hr = _parse_float(next((r[ci] for ci, h in lab_headers.items() if h.lower() == "hr" and ci in r), None))
            sao2 = _parse_float(next((r[ci] for ci, h in lab_headers.items() if h.lower() == "sao2" and ci in r), None))
            diag = next((r[ci] for ci, h in lab_headers.items() if h.lower() == "diagnostics" and ci in r), None)
            mgt = next((r[ci] for ci, h in lab_headers.items() if h.lower() == "mgt" and ci in r), None)
            img = next((r[ci] for ci, h in lab_headers.items() if h.lower() == "imageries" and ci in r), None)

            if any([cc, w_val, bp, hr, diag, mgt]):
                visit_id = f"VIS-{patient_id}-{visit_date}-{r_idx+1}"
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO clinical_visits
                        (visit_id, patient_id, visit_date, chief_complaint, weight_kg, blood_pressure, heart_rate, sao2, diagnosis, management_plan)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (visit_id, patient_id, visit_date, cc, w_val, bp, hr, sao2, diag, mgt),
                )
                if cur.rowcount > 0:
                    visits_created += 1

            # Create MedicalReport record for Imaging findings (e.g. CT Scan / Scanner lombaire)
            if img:
                rep_type = "CT Scan" if "scanner" in img.lower() else ("MRI" if "irm" in img.lower() or "mri" in img.lower() else "Other")
                rep_id = f"REP-{patient_id}-{visit_date}-{r_idx+1}"
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO medical_reports
                        (report_id, patient_id, report_type, upload_date, notes, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (rep_id, patient_id, rep_type, visit_date, img, now),
                )
                if cur.rowcount > 0:
                    reports_created += 1

            # Unpivot lab columns into normalized TestResults
            for ci, header in lab_headers.items():
                if header.lower() in non_lab_cols or ci not in r:
                    continue
                raw_val = r[ci].strip()
                if not raw_val:
                    continue

                cat = catalog_by_excel.get(header.lower(), {})
                test_name = cat.get("test_name", header)
                val_num = _parse_float(raw_val)

                # Excel stores percentage HbA1c as 0.051 -> convert to 5.1%
                if test_name == "HbA1c" and val_num is not None and 0 < val_num < 1.0:
                    val_num = round(val_num * 100.0, 2)

                qual = raw_val if (val_num is None or not re.fullmatch(r"-?\d+(\.\d+)?([eE][+-]?\d+)?", raw_val)) else None
                status = calculate_status(
                    val_num,
                    cat.get("normal_min"),
                    cat.get("normal_max"),
                    cat.get("critical_low"),
                    cat.get("critical_high"),
                    qual,
                )

                res_id = f"RES-{patient_id}-{visit_date}-{ci}"
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO test_results
                        (result_id, patient_id, test_name, test_category, result_value, qualitative_value,
                         unit, normal_min, normal_max, test_date, status, source, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Doctor Workbook Import', ?)
                    """,
                    (
                        res_id,
                        patient_id,
                        test_name,
                        cat.get("category", "Other"),
                        round(val_num, 2) if val_num is not None else None,
                        qual,
                        cat.get("default_unit", ""),
                        cat.get("normal_min"),
                        cat.get("normal_max"),
                        visit_date,
                        status,
                        now,
                    ),
                )
                if cur.rowcount > 0:
                    results_created += 1

    return {
        "format": "Doctor Clinical Workbook (Résumé Matrix)",
        "patientId": patient_id,
        "patientName": full_name.title(),
        "patientsCreated": patients_created,
        "resultsCreated": results_created,
        "visitsCreated": visits_created,
        "reportsCreated": reports_created,
        "errors": [],
    }
