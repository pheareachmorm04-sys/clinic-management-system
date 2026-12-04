"""Template-Agnostic Auto Lab Report OCR & Extraction Service.

Supports ANY clinic report template (JPG, PNG, WEBP, PDF, TXT) using a 3-tier engine:
1. AI Vision OCR (Gemini API via stdlib urllib, when GEMINI_API_KEY is configured in env or app_settings)
   -> Reads bilingual (Khmer/French/English), dot-matrix, tabular, or handwritten reports with high accuracy.
2. Built-in Windows WinRT OCR (app/win_ocr.ps1, zero dependencies, 100% offline)
   -> Reconstructs visual table rows by (Y, X) coordinates and parses test names, values, units, and (min - max) ranges.
3. Optional Tesseract OCR / PDF text stream fallback + Smart Multi-Template Regex Parser.
"""

import base64
import json
import mimetypes
import os
import re
import subprocess
import tempfile
import urllib.error
import urllib.request
import uuid
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .database import DB_PATH, db_session
from .status_engine import calculate_status

WIN_OCR_SCRIPT = Path(__file__).resolve().parent / "win_ocr.ps1"

# Bilingual English / French / Common Clinic Lab Aliases -> Canonical TestName
TEST_ALIASES = {
    "wbc / gb": "WBC",
    "wbc": "WBC",
    "leucocytes": "WBC",
    "white blood cells": "WBC",
    "rbc / gr": "RBC",
    "rbc": "RBC",
    "erythrocytes": "RBC",
    "hemoglobin (hgb)": "Hemoglobin",
    "hemoglobin": "Hemoglobin",
    "haemoglobin": "Hemoglobin",
    "hgb": "Hemoglobin",
    "hb": "Hemoglobin",
    "hematocrit (hct)": "Hematocrit",
    "hematocrit": "Hematocrit",
    "hct": "Hematocrit",
    "mcv / vgm": "MCV",
    "mcv": "MCV",
    "vgm": "MCV",
    "mch / tcmh": "MCH",
    "mch": "MCH",
    "tcmh": "MCH",
    "mchc / ccmh": "MCHC",
    "mchc": "MCHC",
    "ccmh": "MCHC",
    "rdw": "RDW",
    "mpv": "MPV",
    "platelet / plaquettes": "Platelets",
    "platelets": "Platelets",
    "platelet": "Platelets",
    "plaquettes": "Platelets",
    "plt": "Platelets",
    "neutrophils%": "Neutrophils",
    "neutrophils#": "Neutrophils (Abs)",
    "neutrophils": "Neutrophils",
    "neutro": "Neutrophils",
    "lymphocytes%": "Lymphocytes",
    "lymphocytes#": "Lymphocytes (Abs)",
    "lymphocytes": "Lymphocytes",
    "monocytes%": "Monocytes",
    "monocytes#": "Monocytes (Abs)",
    "monocytes": "Monocytes",
    "eosinophils%": "Eosinophils",
    "eosinophils#": "Eosinophils (Abs)",
    "eosinophils": "Eosinophils",
    "basophils%": "Basophils",
    "basophils#": "Basophils (Abs)",
    "basophils": "Basophils",
    "glucose": "Glucose",
    "fasting glucose": "Glucose",
    "blood sugar": "Glucose",
    "glycemie": "Glucose",
    "hba1c": "HbA1c",
    "crp": "CRP",
    "esr": "ESR",
    "creatinine": "Creatinine",
    "cr": "Creatinine",
    "uric acid": "Uric Acid",
    "urea": "Urea",
    "bun": "BUN",
    "ast": "AST (SGOT)",
    "sgot": "AST (SGOT)",
    "asat": "AST (SGOT)",
    "alt": "ALT (SGPT)",
    "sgpt": "ALT (SGPT)",
    "alat": "ALT (SGPT)",
    "gamma gt": "Gamma GT",
    "ggt": "Gamma GT",
    "total cholesterol": "Total Cholesterol",
    "cholesterol": "Total Cholesterol",
    "hdl": "HDL Cholesterol",
    "ldl": "LDL Cholesterol",
    "triglycerides": "Triglycerides",
    "sodium": "Sodium",
    "potassium": "Potassium",
    "chloride": "Chloride",
    "calcium": "Calcium",
    "tsh": "TSH",
    "albumin": "Albumin",
    "total protein": "Total Protein",
}

_NOISE_ALIAS_WORDS = {"date", "phone", "age", "id", "time", "name", "patient", "gender", "sex", "doctor", "clinic", "total", "result", "value", "unit", "range", "status"}


def get_all_test_aliases(db_path: Path = DB_PATH) -> Dict[str, str]:
    """Return built-in TEST_ALIASES merged with test_catalog and learned_test_aliases from DB."""
    aliases: Dict[str, str] = dict(TEST_ALIASES)
    try:
        with db_session(db_path) as conn:
            for row in conn.execute("SELECT test_name, excel_header FROM test_catalog").fetchall():
                tname = (row["test_name"] or "").strip()
                if tname:
                    aliases.setdefault(tname.lower(), tname)
                eh = (row["excel_header"] or "").strip()
                if eh and tname:
                    aliases.setdefault(eh.lower(), tname)
            for row in conn.execute("SELECT alias_key, canonical_name FROM learned_test_aliases").fetchall():
                akey = (row["alias_key"] or "").strip().lower()
                cname = (row["canonical_name"] or "").strip()
                if akey and cname:
                    aliases[akey] = cname
    except Exception:
        pass
    return aliases


def learn_aliases_from_items(
    items: List[Dict[str, Any]],
    source: str = "file_upload",
    db_path: Path = DB_PATH,
) -> List[str]:
    """Automatically learn new test keys/aliases (+ units & normal ranges) from uploaded files."""
    if not items:
        return []

    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    newly_learned: List[str] = []
    known = get_all_test_aliases(db_path)

    try:
        with db_session(db_path) as conn:
            existing_cat = {
                (r["test_name"] or "").strip().lower()
                for r in conn.execute("SELECT test_name FROM test_catalog").fetchall()
            }
            for item in items:
                raw_name = (item.get("rawTestName") or item.get("testName") or "").strip()
                canonical = (item.get("testName") or raw_name).strip()
                if not raw_name or not canonical:
                    continue
                akey = re.sub(r"\s+", " ", raw_name).lower()
                if len(akey) < 2 or len(akey) > 50:
                    continue
                if re.fullmatch(r"[\d.\-/:%#()]+", akey) or akey in _NOISE_ALIAS_WORDS:
                    continue

                unit = (item.get("unit") or "").strip()
                nmin = item.get("normalMin")
                nmax = item.get("normalMax")
                nmin_val = float(nmin) if nmin not in (None, "") else None
                nmax_val = float(nmax) if nmax not in (None, "") else None

                is_new = akey not in known
                resolved_canonical = known.get(akey, canonical)

                conn.execute(
                    """
                    INSERT INTO learned_test_aliases
                        (alias_key, canonical_name, default_unit, normal_min, normal_max, source, seen_count, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
                    ON CONFLICT(alias_key) DO UPDATE SET
                        canonical_name = excluded.canonical_name,
                        default_unit = CASE WHEN excluded.default_unit != '' THEN excluded.default_unit ELSE learned_test_aliases.default_unit END,
                        normal_min = COALESCE(excluded.normal_min, learned_test_aliases.normal_min),
                        normal_max = COALESCE(excluded.normal_max, learned_test_aliases.normal_max),
                        seen_count = learned_test_aliases.seen_count + 1,
                        updated_at = excluded.updated_at
                    """,
                    (akey, resolved_canonical, unit, nmin_val, nmax_val, source, now, now),
                )

                # Also register brand-new tests in test_catalog so units/ranges auto-fill in dropdowns & future scans
                if resolved_canonical.lower() not in existing_cat:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO test_catalog
                            (test_name, excel_header, category, default_unit, normal_min, normal_max, critical_low, critical_high)
                        VALUES (?, ?, 'Other', ?, ?, ?, NULL, NULL)
                        """,
                        (resolved_canonical, raw_name[:40], unit, nmin_val, nmax_val),
                    )
                    existing_cat.add(resolved_canonical.lower())

                if is_new:
                    known[akey] = resolved_canonical
                    TEST_ALIASES[akey] = resolved_canonical
                    newly_learned.append(akey)
    except Exception:
        pass

    return newly_learned


def _get_ai_config(db_path: Path = DB_PATH) -> Dict[str, str]:
    """Return the active default AI provider config {name, provider, api_key, model, base_url}."""
    try:
        with db_session(db_path) as conn:
            row = conn.execute(
                """
                SELECT name, provider, api_key, model, base_url
                FROM ai_providers
                WHERE is_active = 1 AND api_key != ''
                ORDER BY is_default DESC, id ASC
                LIMIT 1
                """
            ).fetchone()
            if row:
                return {
                    "name": str(row["name"]),
                    "provider": str(row["provider"]).lower(),
                    "api_key": str(row["api_key"]).strip(),
                    "model": str(row["model"] or "").strip(),
                    "base_url": str(row["base_url"] or "").strip(),
                }
    except Exception:
        pass

    # Fallback to environment variables if no DB provider configured
    groq_env = (os.environ.get("GROQ_API_KEY") or "").strip()
    if groq_env:
        return {"name": "Env Groq", "provider": "groq", "api_key": groq_env, "model": "", "base_url": ""}
    gemini_env = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if gemini_env:
        return {"name": "Env Gemini", "provider": "gemini", "api_key": gemini_env, "model": "", "base_url": ""}
    openai_env = (os.environ.get("OPENAI_API_KEY") or "").strip()
    if openai_env:
        return {"name": "Env OpenAI", "provider": "openai", "api_key": openai_env, "model": "gpt-4o-mini", "base_url": ""}
    return {"name": "", "provider": "", "api_key": "", "model": "", "base_url": ""}


def _extract_via_openai_compat_vision(
    file_bytes: bytes,
    filename: str,
    api_key: str,
    model_id: str,
    endpoint_url: str,
    provider_label: str,
) -> Tuple[Optional[Dict[str, Any]], str, str]:
    """Generic OpenAI-compatible Vision API caller (supports OpenAI, OpenRouter, CodeCraft, or custom endpoints)."""
    clean_url = endpoint_url.strip().rstrip("/")
    if not clean_url.endswith("/chat/completions"):
        clean_url = f"{clean_url}/chat/completions"

    mime, _ = mimetypes.guess_type(filename)
    if not mime or not mime.startswith("image/"):
        ext = Path(filename).suffix.lower()
        mime = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
    b64 = base64.b64encode(file_bytes).decode("ascii")
    data_uri = f"data:{mime};base64,{b64}"

    payload = {
        "model": model_id,
        "temperature": 0.1,
        "max_tokens": 2048,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": LAB_EXTRACTION_PROMPT},
                    {"type": "image_url", "image_url": {"url": data_uri}},
                ],
            }
        ],
    }
    clean_key = re.sub(r"^bearer\s+", "", api_key.strip(), flags=re.IGNORECASE).strip().strip('"').strip("'")
    req = urllib.request.Request(
        clean_url,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {clean_key}",
            "User-Agent": "ClinicLab-OCR/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=35) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        text = body["choices"][0]["message"]["content"]
        text = re.sub(r"^```json\s*|\s*```$", "", text.strip())
        return json.loads(text), "", model_id
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")[:240]
        return None, f"{provider_label} ({model_id}) HTTP {exc.code}: {err_body}", ""
    except Exception as exc:
        return None, f"{provider_label} ({model_id}) error: {exc}", ""


LAB_EXTRACTION_PROMPT = (
    "You are a medical laboratory report OCR & parser. Carefully read EVERY row of this clinic lab report "
    "(any clinic template, Khmer/French/English, dot-matrix or printed table). "
    "Return ONLY valid JSON with this exact schema:\n"
    '{"clinicName":"","patientName":"","patientId":"","gender":"","phone":"","testDate":"YYYY-MM-DD","diagnosis":"",'
    '"results":[{"testName":"","resultValue":0,"qualitativeValue":"","unit":"","normalMin":null,"normalMax":null}]}\n'
    "Rules:\n"
    "- Extract ALL lab test rows (e.g., WBC, RBC, Hemoglobin, Hematocrit, MCV, MCH, MCHC, RDW, MPV, Platelets, "
    "Neutrophils%, Lymphocytes%, Monocytes%, Eosinophils%, Basophils%, Neutrophils#, Lymphocytes#, Monocytes#, "
    "Eosinophils#, Basophils#, Glucose, HbA1c, CRP, Creatinine, AST, ALT, etc.).\n"
    "- Use numbers for resultValue, normalMin, normalMax (or null if non-numeric/absent).\n"
    "- Preserve the clinic's printed Reference Range in normalMin and normalMax.\n"
    "- Return JSON only, no markdown fences."
)


def _discover_groq_vision_models(api_key: str, custom_model: str = "") -> List[str]:
    """Query user's Groq account for available models and rank multimodal vision models first."""
    env_model = (custom_model or os.environ.get("GROQ_VISION_MODEL") or "").strip()
    preferred: List[str] = [env_model] if env_model else []

    fallback_candidates = [
        "qwen/qwen3.8-27b",
        "meta-llama/llama-4-maverick-17b-128e-instruct",
        "meta-llama/llama-4-scout-17b-16e-instruct",
    ]

    try:
        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/models",
            method="GET",
            headers={
                "Authorization": f"Bearer {api_key}",
                "User-Agent": "ClinicLab-OCR/1.0",
            },
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        live_ids = [m.get("id", "") for m in data.get("data", []) if isinstance(m, dict) and m.get("id")]

        vision_keywords = ("qwen3.8", "vl", "vision", "llama-4", "maverick", "scout", "pixtral", "gemma-3", "llava")
        discovered = [mid for mid in live_ids if any(k in mid.lower() for k in vision_keywords)]
        # Sort so qwen3.8 / vl / vision / llama-4 appear first
        discovered.sort(
            key=lambda m: (
                0 if "qwen3.8" in m.lower() else
                1 if "vl" in m.lower() or "vision" in m.lower() else
                2 if "llama-4" in m.lower() else 3
            )
        )
        for mid in discovered:
            if mid not in preferred:
                preferred.append(mid)
    except Exception:
        pass

    for mid in fallback_candidates:
        if mid not in preferred:
            preferred.append(mid)
    return preferred


def _extract_via_groq_vision(file_bytes: bytes, filename: str, api_key: str, custom_model: str = "") -> Tuple[Optional[Dict[str, Any]], str, str]:
    """Use Groq Vision API via stdlib urllib, auto-selecting an active vision model on the account."""
    mime, _ = mimetypes.guess_type(filename)
    if not mime or not mime.startswith("image/"):
        ext = Path(filename).suffix.lower()
        if ext == ".png":
            mime = "image/png"
        elif ext == ".webp":
            mime = "image/webp"
        elif ext in {".jpg", ".jpeg"}:
            mime = "image/jpeg"
        else:
            return None, "Groq Vision supports image files (JPG, PNG, WEBP). Please upload an image.", ""

    b64 = base64.b64encode(file_bytes).decode("ascii")
    data_uri = f"data:{mime};base64,{b64}"

    models_to_try = _discover_groq_vision_models(api_key, custom_model)
    last_err = ""

    for model_id in models_to_try[:5]:
        payload = {
            "model": model_id,
            "temperature": 0.1,
            "max_completion_tokens": 2048,
            "response_format": {"type": "json_object"},
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": LAB_EXTRACTION_PROMPT},
                        {"type": "image_url", "image_url": {"url": data_uri}},
                    ],
                }
            ],
        }

        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
                "User-Agent": "ClinicLab-OCR/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            text = body["choices"][0]["message"]["content"]
            text = re.sub(r"^```json\s*|\s*```$", "", text.strip())
            return json.loads(text), "", model_id
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")[:240]
            last_err = f"Groq API ({model_id}) HTTP {exc.code}: {err_body}"
            # If model_not_found or unsupported image input, try next discovered model
            if exc.code in (400, 404):
                continue
            return None, last_err, ""
        except Exception as exc:
            last_err = f"Groq API ({model_id}) error: {exc}"
            continue

    return None, last_err or "No active Groq vision model found on this API key.", ""


def _extract_via_gemini_vision(file_bytes: bytes, filename: str, api_key: str) -> Tuple[Optional[Dict[str, Any]], str]:
    """Use Gemini Vision API (stdlib urllib) to extract structured lab results from ANY clinic template."""
    mime, _ = mimetypes.guess_type(filename)
    if not mime:
        ext = Path(filename).suffix.lower()
        mime = "application/pdf" if ext == ".pdf" else "image/jpeg"
    b64 = base64.b64encode(file_bytes).decode("ascii")

    payload = {
        "contents": [
            {
                "parts": [
                    {"text": LAB_EXTRACTION_PROMPT},
                    {"inline_data": {"mime_type": mime, "data": b64}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={api_key}"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        text = body["candidates"][0]["content"]["parts"][0]["text"]
        text = re.sub(r"^```json\s*|\s*```$", "", text.strip())
        return json.loads(text), ""
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")[:240]
        return None, f"Gemini API HTTP {exc.code}: {err_body}"
    except Exception as exc:
        return None, f"Gemini API error: {exc}"


def _parse_date_any(text: str) -> Optional[str]:
    m = re.search(r"\b(\d{4})[-/](\d{2})[-/](\d{2})\b", text)
    if m:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    m2 = re.search(r"\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b", text)
    if m2:
        d, mo, y = int(m2.group(1)), int(m2.group(2)), int(m2.group(3))
        if mo > 12 and d <= 12:
            d, mo = mo, d
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    return None


def _extract_via_windows_ocr(file_bytes: bytes, filename: str) -> str:
    """Run built-in Windows WinRT OCR (zero install) and reconstruct visual horizontal rows."""
    if os.name != "nt" or not WIN_OCR_SCRIPT.exists():
        return ""
    ext = Path(filename).suffix.lower()
    if ext not in {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}:
        return ""

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tf:
            tf.write(file_bytes)
            tmp_path = tf.name
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(WIN_OCR_SCRIPT), "-ImagePath", tmp_path],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=25,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return ""
        words = json.loads(proc.stdout.strip())
        if isinstance(words, dict):
            words = [words]
        if not isinstance(words, list) or not words:
            return ""

        words.sort(key=lambda w: (float(w.get("y", 0)), float(w.get("x", 0))))
        rows: List[List[Dict[str, Any]]] = []
        for w in words:
            y = float(w.get("y", 0))
            h = float(w.get("h", 14))
            if not rows or abs(y - float(rows[-1][0].get("y", 0))) > max(12.0, h * 0.72):
                rows.append([w])
            else:
                rows[-1].append(w)

        lines = []
        for r in rows:
            r.sort(key=lambda w: float(w.get("x", 0)))
            lines.append(" ".join(str(w.get("t", "")) for w in r))
        return "\n".join(lines)
    except Exception:
        return ""
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def extract_text_from_file(file_bytes: bytes, filename: str) -> Tuple[str, str]:
    """Extract text from image/PDF/text file. Returns (text, engine_name)."""
    ext = Path(filename).suffix.lower()

    if ext in {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}:
        # 1. Try optional pytesseract if installed
        try:
            import io
            from PIL import Image  # type: ignore
            import pytesseract  # type: ignore

            text = pytesseract.image_to_string(Image.open(io.BytesIO(file_bytes)))
            if text.strip():
                return text, "Tesseract OCR"
        except Exception:
            pass

        # 2. Built-in Windows WinRT OCR (zero install!)
        win_text = _extract_via_windows_ocr(file_bytes, filename)
        if win_text.strip():
            return win_text, "Windows Built-in OCR"

    # 3. Text / PDF stream fallback
    decoded = file_bytes.decode("latin-1", errors="ignore")
    chunks = re.findall(r"[A-Za-z0-9][A-Za-z0-9\s:.,/%()\-]{4,140}", decoded)
    return "\n".join(chunks), "Text/PDF Parser"


def _extract_header_metadata(text: str) -> Dict[str, str]:
    """Extract common patient/clinic header fields across different clinic templates."""
    meta = {"clinicName": "", "patientName": "", "patientId": "", "gender": "", "phone": "", "testDate": "", "diagnosis": ""}
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if lines:
        for ln in lines[:4]:
            if any(w in ln.upper() for w in ("CLINIC", "HOSPITAL", "LAB", "CENTER", "MEDICAL")):
                meta["clinicName"] = ln[:80]
                break

    m_pid = re.search(r"patient\s*i[do0]\s*[:\-]?\s*([A-Za-z0-9\-_]{3,24})", text, re.IGNORECASE)
    if m_pid:
        meta["patientId"] = m_pid.group(1).strip()

    m_name = re.search(r"name\s*[:\-]\s*([A-Za-z][A-Za-z\s'.-]{2,45})", text, re.IGNORECASE)
    if m_name:
        meta["patientName"] = re.split(r"\b(age|gender|sex|phone|date|id)\b", m_name.group(1), flags=re.IGNORECASE)[0].strip()

    m_gen = re.search(r"(?:gender|sex|ender)\s*[:\-]?\s*(male|female|m|f)\b", text, re.IGNORECASE)
    if m_gen:
        g = m_gen.group(1).lower()
        meta["gender"] = "Male" if g.startswith("m") else "Female"

    m_phone = re.search(r"(?:phone|tel)\s*[:\-]?\s*(\+?[\d\s\-]{8,16})", text, re.IGNORECASE)
    if m_phone:
        meta["phone"] = m_phone.group(1).strip()

    m_diag = re.search(r"diagnosis\s*[:\-]\s*([^\n]{2,80})", text, re.IGNORECASE)
    if m_diag:
        meta["diagnosis"] = m_diag.group(1).strip()

    found_date = _parse_date_any(text)
    if found_date:
        meta["testDate"] = found_date
    return meta


def parse_lab_values_from_text(text: str, db_path: Path = DB_PATH) -> List[Dict[str, Any]]:
    """Template-agnostic line & regex parser supporting dot-leaders, H/L flags, units, and (min - max) ranges."""
    extracted: List[Dict[str, Any]] = []
    seen = set()
    aliases = get_all_test_aliases(db_path)

    alias_pattern = "|".join(sorted((re.escape(k) for k in aliases.keys()), key=len, reverse=True))
    known_re = re.compile(
        rf"\b({alias_pattern})\b[\s.\-:=]*?(\d+(?:\.\d+)?)\s*(?:[HL]\b\s*)?"
        rf"(x?10[\^A]?\d/[µuμ]?[lL]|10\^9/L|mg/dL|g/dL|mmol/L|mIU/L|U/L|mg/L|ng/mL|pg/mL|pg|f[lL]|%)?",
        re.IGNORECASE,
    )
    range_re = re.compile(r"\(?\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*\)?")

    # 1. Line-by-line structured scan (captures clinic-specific Reference Range (min - max) on the same row!)
    for line in text.splitlines():
        clean = re.sub(r"\.{2,}", " ", line).strip()
        if len(clean) < 4:
            continue
        m = known_re.search(clean)
        if m:
            raw_name = m.group(1).strip().lower()
            canonical = aliases.get(raw_name, m.group(1).strip())
            if canonical in seen:
                continue
            seen.add(canonical)
            val = float(m.group(2))
            unit = (m.group(3) or "").strip()

            tail = clean[m.end():]
            nmin, nmax = None, None
            rm = range_re.search(tail)
            if rm:
                nmin, nmax = float(rm.group(1)), float(rm.group(2))

            extracted.append(
                {
                    "rawTestName": m.group(1).strip(),
                    "testName": canonical,
                    "resultValue": val,
                    "qualitativeValue": None,
                    "unit": unit,
                    "normalMin": nmin,
                    "normalMax": nmax,
                }
            )
            continue

        # 2. Generic template-agnostic fallback row: "<Test Label> : <Value> [H/L] [Unit] (min - max)"
        gm = re.match(
            r"^([A-Za-z][A-Za-z0-9\s/%#()\-]{1,30}?)\s*[:=]\s*(\d+(?:\.\d+)?)\s*(?:[HL]\b\s*)?"
            r"([A-Za-z0-9^/%µμ]+)?\s*\(\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*\)",
            clean,
        )
        if gm:
            raw_label = gm.group(1).strip()
            canonical = aliases.get(raw_label.lower(), raw_label)
            if canonical in seen or any(skip in raw_label.lower() for skip in ("date", "phone", "age", "id", "time")):
                continue
            seen.add(canonical)
            extracted.append(
                {
                    "rawTestName": raw_label,
                    "testName": canonical,
                    "resultValue": float(gm.group(2)),
                    "qualitativeValue": None,
                    "unit": (gm.group(3) or "").strip(),
                    "normalMin": float(gm.group(4)),
                    "normalMax": float(gm.group(5)),
                }
            )

    return extracted


def _enrich_with_catalog(items: List[Dict[str, Any]], db_path: Path) -> List[Dict[str, Any]]:
    """Fill missing units/normal ranges from TestCatalog and compute automatic Status."""
    with db_session(db_path) as conn:
        catalog = {
            r["test_name"].lower(): dict(r)
            for r in conn.execute("SELECT * FROM test_catalog").fetchall()
        }

    enriched: List[Dict[str, Any]] = []
    for item in items:
        tname = (item.get("testName") or "").strip()
        if not tname:
            continue
        cat = catalog.get(tname.lower(), {})
        val = item.get("resultValue")
        val_num = float(val) if val not in (None, "") else None
        qual = (item.get("qualitativeValue") or "").strip() or None
        unit = (item.get("unit") or cat.get("default_unit") or "").strip()
        nmin = item.get("normalMin")
        nmax = item.get("normalMax")
        nmin = float(nmin) if nmin not in (None, "") else cat.get("normal_min")
        nmax = float(nmax) if nmax not in (None, "") else cat.get("normal_max")

        status = calculate_status(val_num, nmin, nmax, cat.get("critical_low"), cat.get("critical_high"), qual)
        enriched.append(
            {
                "rawTestName": item.get("rawTestName") or tname,
                "testName": cat.get("test_name", tname),
                "testCategory": cat.get("category", "Other"),
                "resultValue": val_num,
                "qualitativeValue": qual,
                "unit": unit,
                "normalMin": nmin,
                "normalMax": nmax,
                "status": status,
            }
        )
    return enriched


def preview_ocr_report(
    raw_text: Optional[str] = None,
    file_bytes: Optional[bytes] = None,
    filename: Optional[str] = None,
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Auto-read any clinic image/PDF/text report and return structured preview WITHOUT saving yet."""
    engine = "Manual Text"
    meta: Dict[str, str] = {"clinicName": "", "patientName": "", "patientId": "", "gender": "", "phone": "", "testDate": "", "diagnosis": ""}
    extracted_items: List[Dict[str, Any]] = []
    preview_text = raw_text or ""

    # Tier 1: Default Active AI Vision Provider (Groq, Gemini, OpenAI, OpenRouter, or Custom)
    ai_cfg = _get_ai_config(db_path)
    provider = ai_cfg["provider"]
    api_key = ai_cfg["api_key"]
    custom_model = ai_cfg["model"]
    base_url = ai_cfg["base_url"]
    ai_name = ai_cfg["name"] or provider.title()
    ai_error = ""
    if api_key and file_bytes and filename:
        if provider == "groq":
            ai_data, ai_error, used_model = _extract_via_groq_vision(file_bytes, filename, api_key, custom_model)
            engine_label = f"{ai_name} ({used_model})" if used_model else ai_name
        elif provider == "gemini":
            ai_data, ai_error = _extract_via_gemini_vision(file_bytes, filename, api_key)
            engine_label = f"{ai_name} (Gemini Vision)"
        elif provider == "openai":
            model_id = custom_model or "gpt-4o-mini"
            url = base_url or "https://api.openai.com/v1/chat/completions"
            ai_data, ai_error, used_model = _extract_via_openai_compat_vision(file_bytes, filename, api_key, model_id, url, "OpenAI")
            engine_label = f"{ai_name} ({used_model})" if used_model else ai_name
        elif provider == "openrouter":
            model_id = custom_model or "google/gemini-2.0-flash-001"
            url = base_url or "https://openrouter.ai/api/v1/chat/completions"
            ai_data, ai_error, used_model = _extract_via_openai_compat_vision(file_bytes, filename, api_key, model_id, url, "OpenRouter")
            engine_label = f"{ai_name} ({used_model})" if used_model else ai_name
        else:
            model_id = custom_model or "gpt-4o-mini"
            url = base_url or "https://api.openai.com/v1/chat/completions"
            ai_data, ai_error, used_model = _extract_via_openai_compat_vision(file_bytes, filename, api_key, model_id, url, ai_name)
            engine_label = f"{ai_name} ({used_model})" if used_model else ai_name

        if ai_data and isinstance(ai_data.get("results"), list):
            engine = engine_label
            for k in meta:
                if ai_data.get(k):
                    meta[k] = str(ai_data[k])
            extracted_items = ai_data["results"]
            preview_text = json.dumps(ai_data, ensure_ascii=False, indent=2)

    # Tier 2 / 3: Local OCR (Windows Built-in OCR / Tesseract / PDF Text) + Template-Agnostic Parser
    if not extracted_items:
        if file_bytes and filename:
            file_text, engine = extract_text_from_file(file_bytes, filename)
            preview_text = (preview_text + "\n" + file_text).strip()
        meta = _extract_header_metadata(preview_text)
        extracted_items = parse_lab_values_from_text(preview_text, db_path=db_path)

    enriched = _enrich_with_catalog(extracted_items, db_path)
    learned_keys = learn_aliases_from_items(enriched, source="ocr_upload", db_path=db_path)
    return {
        "engine": engine,
        "aiEnabled": bool(api_key),
        "aiProvider": provider,
        "aiError": ai_error,
        "metadata": meta,
        "extractedCount": len(enriched),
        "extractedResults": enriched,
        "learnedKeys": learned_keys,
        "ocrPreview": preview_text[:2500],
    }


def save_batch_results(
    patient_id: str,
    test_date: str,
    items: List[Dict[str, Any]],
    source: str = "Auto Lab Scan",
    db_path: Path = DB_PATH,
    appointment_id: str = "",
    image_path: str = "",
) -> Dict[str, Any]:
    """Batch-save reviewed test results into TestResults with auto-calculated Status."""
    effective_date = test_date or date.today().isoformat()
    appt_id = (appointment_id or "").strip()
    img_path = (image_path or "").strip()
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    enriched = _enrich_with_catalog(items, db_path)
    saved: List[Dict[str, Any]] = []

    with db_session(db_path) as conn:
        if not conn.execute("SELECT 1 FROM patients WHERE patient_id = ?", (patient_id,)).fetchone():
            raise ValueError(f"Patient '{patient_id}' not found.")

        for item in enriched:
            result_id = f"OCR-{uuid.uuid4().hex[:8].upper()}"
            conn.execute(
                """
                INSERT INTO test_results
                    (result_id, patient_id, appointment_id, test_name, test_category, result_value, qualitative_value,
                     unit, normal_min, normal_max, test_date, status, source, image_path, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    result_id,
                    patient_id,
                    appt_id,
                    item["testName"],
                    item["testCategory"],
                    item["resultValue"],
                    item["qualitativeValue"],
                    item["unit"],
                    item["normalMin"],
                    item["normalMax"],
                    effective_date,
                    item["status"],
                    source,
                    img_path,
                    now,
                ),
            )
            saved.append({"resultId": result_id, "appointmentId": appt_id, "imagePath": img_path, **item})

    learned_keys = learn_aliases_from_items(enriched, source="batch_save", db_path=db_path)
    return {
        "patientId": patient_id,
        "testDate": effective_date,
        "savedCount": len(saved),
        "savedResults": saved,
        "learnedKeys": learned_keys,
    }


def run_ocr_flow(
    patient_id: str,
    test_date: Optional[str] = None,
    raw_text: Optional[str] = None,
    file_bytes: Optional[bytes] = None,
    filename: Optional[str] = None,
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Execute Flow 2 directly: extract & immediately save into TestResults."""
    preview = preview_ocr_report(raw_text=raw_text, file_bytes=file_bytes, filename=filename, db_path=db_path)
    effective_date = test_date or preview["metadata"].get("testDate") or date.today().isoformat()
    saved = save_batch_results(
        patient_id=patient_id,
        test_date=effective_date,
        items=preview["extractedResults"],
        source="OCR Medical Report",
        db_path=db_path,
    )
    return {
        "patientId": patient_id,
        "testDate": effective_date,
        "engine": preview["engine"],
        "extractedCount": saved["savedCount"],
        "extractedResults": saved["savedResults"],
        "ocrPreview": preview["ocrPreview"],
    }
