"""Automated unit & integration tests for Doctor Test Results Management System."""

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from app.database import db_session, init_db
from app.excel_importer import import_excel_file
from app.ocr_service import run_ocr_flow
from app.server import ClinicRequestHandler
from app.status_engine import calculate_status

SAMPLE_XLSM = Path(r"D:\Personal Project\Clinic\2073- MORM Pheareach M29.xlsm")


class TestDoctorResultsSystem(unittest.TestCase):
    def setUp(self) -> None:
        self._saved_r2 = {k: os.environ.pop(k, None) for k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME")}
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test_clinic.db"
        init_db(self.db_path)

    def tearDown(self) -> None:
        for k, v in self._saved_r2.items():
            if v is not None:
                os.environ[k] = v
        self.tmp.cleanup()

    def test_status_calculation(self) -> None:
        self.assertEqual(calculate_status(85.0, 70.0, 100.0), "Normal")
        self.assertEqual(calculate_status(125.0, 70.0, 100.0), "High")
        self.assertEqual(calculate_status(62.0, 70.0, 100.0), "Low")
        self.assertEqual(calculate_status(320.0, 70.0, 100.0, 45.0, 300.0), "Critical")
        self.assertEqual(calculate_status(None, None, None, qualitative_value="N"), "Normal")
        self.assertEqual(calculate_status(None, None, None, qualitative_value="1/320"), "High")

    def test_doctor_xlsm_import(self) -> None:
        if not SAMPLE_XLSM.exists():
            self.skipTest("Sample .xlsm workbook not found")
        res = import_excel_file(SAMPLE_XLSM.read_bytes(), SAMPLE_XLSM.name, self.db_path)
        self.assertEqual(res["patientId"], "81382456")
        self.assertEqual(res["patientsCreated"], 1)
        self.assertGreaterEqual(res["resultsCreated"], 40)
        self.assertGreaterEqual(res["visitsCreated"], 5)
        self.assertGreaterEqual(res["reportsCreated"], 2)

        with db_session(self.db_path) as conn:
            hba1c = conn.execute(
                "SELECT result_value, status FROM test_results WHERE patient_id='81382456' AND test_name='HbA1c'"
            ).fetchone()
            self.assertIsNotNone(hba1c)
            self.assertAlmostEqual(hba1c["result_value"], 5.1, places=1)
            self.assertEqual(hba1c["status"], "Normal")

            crp = conn.execute(
                "SELECT result_value, status FROM test_results WHERE patient_id='81382456' AND test_name='CRP'"
            ).fetchone()
            self.assertIsNotNone(crp)
            self.assertGreater(crp["result_value"], 60.0)
            self.assertIn(crp["status"], ("High", "Critical"))

    def test_standard_csv_import_and_ocr_flow(self) -> None:
        csv_data = (
            "PatientID,TestName,ResultValue,Unit,NormalMin,NormalMax,TestDate\n"
            "PT-9001,Glucose,145,mg/dL,70,100,2026-11-20\n"
            "PT-9001,Hemoglobin,10.5,g/dL,12,17.5,2026-11-20\n"
        ).encode("utf-8")
        res = import_excel_file(csv_data, "batch_labs.csv", self.db_path)
        self.assertEqual(res["patientsCreated"], 1)
        self.assertEqual(res["resultsCreated"], 2)

        ocr = run_ocr_flow(
            patient_id="PT-9001",
            test_date="2026-11-25",
            raw_text="Hospital Lab Report\nCRP: 42.5 mg/L\nCreatinine: 1.05 mg/dL\nHbA1c: 6.4 %",
            db_path=self.db_path,
        )
        self.assertEqual(ocr["extractedCount"], 3)
        statuses = {r["testName"]: r["status"] for r in ocr["extractedResults"]}
        self.assertEqual(statuses["Creatinine"], "Normal")
        self.assertEqual(statuses["HbA1c"], "High")

        # Self-learning aliases: upload/scan a brand-new unknown test key, then verify future scans recognize it automatically
        from app.ocr_service import preview_ocr_report

        first_scan = preview_ocr_report(
            raw_text="Clinic Special Lab\nVitamin D3 : 24.0 ng/mL (30 - 100)",
            db_path=self.db_path,
        )
        self.assertEqual(first_scan["extractedCount"], 1)
        self.assertIn("vitamin d3", first_scan["learnedKeys"])

        # Subsequent upload has NO (min - max) range, yet recognizes learned key + fills learned normal range
        second_scan = preview_ocr_report(
            raw_text="Follow-up Report\nVitamin D3 48.5 ng/mL",
            db_path=self.db_path,
        )
        self.assertEqual(second_scan["extractedCount"], 1)
        self.assertEqual(second_scan["extractedResults"][0]["testName"], "Vitamin D3")
        self.assertEqual(second_scan["extractedResults"][0]["normalMin"], 30.0)
        self.assertEqual(second_scan["extractedResults"][0]["normalMax"], 100.0)
        self.assertEqual(second_scan["extractedResults"][0]["status"], "Normal")

    def test_multipage_pdf_ocr_extraction(self) -> None:
        import zlib
        from app.ocr_service import preview_ocr_report

        pages = [
            ["Clinic Lab Report Page 1", "Glucose: 142 mg/dL (70 - 100)", "WBC: 8.5 10^9/L (4.0 - 10.0)"],
            ["Clinic Lab Report Page 2", "Creatinine: 1.15 mg/dL (0.7 - 1.3)", "HbA1c: 6.7 % (4.0 - 5.6)"],
        ]
        objs = []
        page_ids, content_ids = [], []
        next_id = 4
        for _ in pages:
            page_ids.append(next_id)
            next_id += 1
            content_ids.append(next_id)
            next_id += 1
        objs.append((1, b"<< /Type /Catalog /Pages 2 0 R >>"))
        kids = " ".join(f"{pid} 0 R" for pid in page_ids).encode()
        objs.append((2, b"<< /Type /Pages /Kids [" + kids + b"] /Count " + str(len(pages)).encode() + b" >>"))
        objs.append((3, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"))
        for pid, cid, lines in zip(page_ids, content_ids, pages):
            objs.append((
                pid,
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {cid} 0 R >>".encode(),
            ))
            y = 720
            cmds = ["BT /F1 14 Tf"]
            for ln in lines:
                esc_ln = ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
                cmds.append(f"1 0 0 1 50 {y} Tm ({esc_ln}) Tj")
                y -= 24
            cmds.append("ET")
            comp = zlib.compress("\n".join(cmds).encode("latin-1"))
            objs.append((cid, f"<< /Length {len(comp)} /Filter /FlateDecode >>\nstream\n".encode() + comp + b"\nendstream"))

        out = bytearray(b"%PDF-1.4\n")
        offsets = {}
        for oid, body in objs:
            offsets[oid] = len(out)
            out.extend(f"{oid} 0 obj\n".encode() + body + b"\nendobj\n")
        xref = len(out)
        out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
        for oid in range(1, len(objs) + 1):
            out.extend(f"{offsets[oid]:010d} 00000 n \n".encode())
        out.extend(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())

        preview = preview_ocr_report(file_bytes=bytes(out), filename="lab_2pages.pdf", db_path=self.db_path)
        self.assertEqual(preview["extractedCount"], 4)
        by_name = {r["testName"]: r for r in preview["extractedResults"]}
        self.assertEqual(by_name["Glucose"]["resultValue"], 142.0)
        self.assertEqual(by_name["Glucose"]["status"], "High")
        self.assertEqual(by_name["WBC"]["resultValue"], 8.5)
        self.assertEqual(by_name["Creatinine"]["resultValue"], 1.15)
        self.assertEqual(by_name["HbA1c"]["resultValue"], 6.7)
        self.assertEqual(by_name["HbA1c"]["status"], "High")

        # Cross-platform AI PDF Text fallback when PDF-to-PNG renderer is unavailable (e.g. Linux/Docker or macOS without Swift)
        from unittest.mock import patch

        mock_ai_response = {
            "clinicName": "Mac Clinic",
            "patientName": "Sokha Meas",
            "results": [
                {"testName": "Glucose", "resultValue": 142.0, "unit": "mg/dL", "normalMin": 70.0, "normalMax": 100.0},
                {"testName": "HbA1c", "resultValue": 6.7, "unit": "%", "normalMin": 4.0, "normalMax": 5.6},
            ],
        }
        with patch("app.ocr_service._get_ai_config", return_value={"name": "Groq", "provider": "groq", "api_key": "gsk_test", "model": "", "base_url": ""}), \
             patch("app.ocr_service._render_pdf_pages_to_png", return_value=[]), \
             patch("app.ocr_service._extract_via_ai_text", return_value=(mock_ai_response, "", "Groq (PDF Text)")):
            ai_preview = preview_ocr_report(file_bytes=bytes(out), filename="lab_2pages.pdf", db_path=self.db_path)
        self.assertEqual(ai_preview["engine"], "Groq (PDF Text)")
        self.assertEqual(ai_preview["extractedCount"], 2)
        self.assertEqual(ai_preview["aiError"], "")

    def test_http_api_and_rbac(self) -> None:
        class TestHandler(ClinicRequestHandler):
            pass

        TestHandler.db_path = self.db_path
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), TestHandler)
        port = httpd.server_address[1]
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()

        def login(username: str, password: str, remember: bool = False) -> str:
            r = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/login",
                data=json.dumps({"username": username, "password": password, "remember": remember}).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(r) as resp:
                set_cookie = resp.headers.get("Set-Cookie", "")
                if remember:
                    self.assertIn("Max-Age=2592000", set_cookie)
                else:
                    self.assertNotIn("Max-Age=", set_cookie)
                return set_cookie.split(";")[0]

        def req(method: str, path: str, cookie: str = "", body: dict | None = None):
            data = json.dumps(body).encode("utf-8") if body is not None else None
            headers = {"Content-Type": "application/json"}
            if cookie:
                headers["Cookie"] = cookie
            r = urllib.request.Request(
                f"http://127.0.0.1:{port}{path}",
                data=data,
                method=method,
                headers=headers,
            )
            with urllib.request.urlopen(r) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))

        try:
            # Unauthenticated request is rejected with 401
            with self.assertRaises(urllib.error.HTTPError) as unauth:
                req("GET", "/api/dashboard")
            self.assertEqual(unauth.exception.code, 401)

            # Wrong password is rejected with 401
            with self.assertRaises(urllib.error.HTTPError) as bad_pw:
                login("admin", "WrongPassword")
            self.assertEqual(bad_pw.exception.code, 401)

            admin_cookie = login("admin", "Admin@123", remember=True)
            st_me_rem, _ = req("GET", "/api/me", admin_cookie)
            self.assertEqual(st_me_rem, 200)
            doctor_cookie = login("doctor", "Doctor@123")
            nurse_cookie = login("nurse", "Nurse@123")
            lab_cookie = login("labtech", "LabTech@123")

            # Admin creates patient (defaults patient_type to Home when omitted)
            st, created = req("POST", "/api/patients", admin_cookie, {"patient_id": "PT-77", "full_name": "Test Patient", "gender": "Male"})
            self.assertEqual(st, 201)
            self.assertEqual(created["patient_id"], "PT-77")
            self.assertEqual(created["patient_type"], "Home")

            # Reject invalid patient_type with 400
            with self.assertRaises(urllib.error.HTTPError) as bad_pt:
                req("POST", "/api/patients", admin_cookie, {"full_name": "Bad Type", "gender": "Male", "patient_type": "Clinic"})
            self.assertEqual(bad_pt.exception.code, 400)

            # Update patient_type + chronic_condition and filter by both
            st_upd, upd_pt = req("PUT", "/api/patients/PT-77", admin_cookie, {"full_name": "Test Patient", "gender": "Male", "patient_type": "Work", "chronic_condition": "Hypertension"})
            self.assertEqual(st_upd, 200)
            self.assertEqual(upd_pt["patient_type"], "Work")
            self.assertEqual(upd_pt["chronic_condition"], "Hypertension")
            _, work_list = req("GET", "/api/patients?patient_type=Work", admin_cookie)
            self.assertTrue(any(p["patient_id"] == "PT-77" for p in work_list))
            _, home_list = req("GET", "/api/patients?patient_type=Home", admin_cookie)
            self.assertFalse(any(p["patient_id"] == "PT-77" for p in home_list))
            _, chronic_yes = req("GET", "/api/patients?chronic=yes", admin_cookie)
            self.assertTrue(any(p["patient_id"] == "PT-77" for p in chronic_yes))
            _, chronic_no = req("GET", "/api/patients?chronic=no", admin_cookie)
            self.assertFalse(any(p["patient_id"] == "PT-77" for p in chronic_no))

            # Nurse cannot create patient (403 Forbidden)
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                req("POST", "/api/patients", nurse_cookie, {"patient_id": "PT-78", "full_name": "Blocked", "gender": "Female"})
            self.assertEqual(ctx.exception.code, 403)

            # Lab Technician cannot create patient (403), but CAN add test results (201)
            with self.assertRaises(urllib.error.HTTPError) as ctx2:
                req("POST", "/api/patients", lab_cookie, {"patient_id": "PT-79", "full_name": "Blocked", "gender": "Male"})
            self.assertEqual(ctx2.exception.code, 403)

            st_res, res_obj = req(
                "POST",
                "/api/results",
                lab_cookie,
                {"patient_id": "PT-77", "test_name": "Glucose", "result_value": 150, "unit": "mg/dL", "normal_min": 70, "normal_max": 100, "test_date": "2026-11-30"},
            )
            self.assertEqual(st_res, 201)
            self.assertEqual(res_obj["status"], "High")

            # Dashboard & Analytics respond cleanly
            st_dash, dash = req("GET", "/api/dashboard", nurse_cookie)
            self.assertEqual(st_dash, 200)
            self.assertEqual(dash["metrics"]["totalPatients"], 1)
            self.assertEqual(dash["metrics"]["abnormalResultsCount"], 1)
            self.assertIn("pendingAppointmentsCount", dash["metrics"])
            self.assertIsInstance(dash.get("pendingAppointments"), list)

            st_ana, ana = req("GET", "/api/analytics?gender=Male", doctor_cookie)
            self.assertEqual(st_ana, 200)
            self.assertEqual(ana["summary"]["avgGlucose"], 150.0)

            # Admin creates a custom role 'Receptionist' with Analytics & Test Results hidden
            st_role, role_obj = req(
                "POST",
                "/api/roles",
                admin_cookie,
                {
                    "name": "Receptionist",
                    "description": "Front desk registration",
                    "menus": {
                        "dashboard": True,
                        "patients": True,
                        "results": False,
                        "reports": False,
                        "analytics": False,
                        "users": False,
                        "roles": False,
                    },
                    "permissions": ["patients:read", "patients:write"],
                },
            )
            self.assertEqual(st_role, 201)
            self.assertFalse(role_obj["menus"]["analytics"])
            self.assertTrue(role_obj["menus"]["patients"])

            # Admin creates a user with password assigned to the new custom role
            st_usr, usr_obj = req(
                "POST",
                "/api/users",
                admin_cookie,
                {
                    "username": "frontdesk1",
                    "full_name": "Sokna Frontdesk",
                    "email": "frontdesk1@clinic.local",
                    "role": "Receptionist",
                    "password": "Front@123",
                    "is_active": True,
                },
            )
            self.assertEqual(st_usr, 201)
            self.assertEqual(usr_obj["role"], "Receptionist")
            self.assertNotIn("password_hash", usr_obj)

            # New user logs in and /api/me returns exact hidden/open menu map for Receptionist
            fd_cookie = login("frontdesk1", "Front@123")
            st_me, me_obj = req("GET", "/api/me", fd_cookie)
            self.assertEqual(st_me, 200)
            self.assertTrue(me_obj["menus"]["patients"])
            self.assertFalse(me_obj["menus"]["results"])
            self.assertFalse(me_obj["menus"]["analytics"])

            # Admin opens 'analytics' menu for Receptionist via PUT /api/roles/Receptionist
            st_upd, upd_role = req(
                "PUT",
                "/api/roles/Receptionist",
                admin_cookie,
                {"menus": {**role_obj["menus"], "analytics": True}},
            )
            self.assertEqual(st_upd, 200)
            self.assertTrue(upd_role["menus"]["analytics"])

            # Non-admin (Doctor) cannot create users (403 Forbidden)
            with self.assertRaises(urllib.error.HTTPError) as ctx3:
                req(
                    "POST",
                    "/api/users",
                    doctor_cookie,
                    {"username": "unauth", "full_name": "Nope", "email": "nope@clinic.local", "role": "Nurse", "password": "Password123"},
                )
            self.assertEqual(ctx3.exception.code, 403)

            # Per-user column preferences: Admin hides & reorders columns on 'patients', Doctor remains unaffected
            st_cp, cp_saved = req(
                "PUT",
                "/api/preferences/columns/patients",
                admin_cookie,
                {"hidden": ["phone", "blood_group"], "order": ["fullname", "patientid", "gender"]},
            )
            self.assertEqual(st_cp, 200)
            self.assertEqual(cp_saved["hidden"], ["blood_group", "phone"])
            self.assertEqual(cp_saved["order"], ["fullname", "patientid", "gender"])

            _, admin_me = req("GET", "/api/me", admin_cookie)
            _, doctor_me = req("GET", "/api/me", doctor_cookie)
            self.assertEqual(admin_me["columnPrefs"].get("patients"), {"hidden": ["blood_group", "phone"], "order": ["fullname", "patientid", "gender"]})
            self.assertEqual(doctor_me["columnPrefs"].get("patients"), None)

            # Multiple AI providers: add Groq (auto-default), add Gemini, then switch default to Gemini
            st_a1, ai1 = req(
                "POST",
                "/api/ai-providers",
                admin_cookie,
                {"name": "Groq Primary", "provider": "groq", "api_key": "gsk_test_1234567890", "model": "qwen/qwen3.8-27b"},
            )
            self.assertEqual(st_a1, 201)
            self.assertTrue(ai1["is_default"])
            self.assertNotIn("api_key", ai1)

            st_a2, ai2 = req(
                "POST",
                "/api/ai-providers",
                admin_cookie,
                {"name": "Gemini Backup", "provider": "gemini", "api_key": "AIzaSyTestKey123456", "model": "gemini-2.0-flash"},
            )
            self.assertEqual(st_a2, 201)
            self.assertFalse(ai2["is_default"])

            st_def, def_ai = req("POST", f"/api/ai-providers/{ai2['id']}/default", admin_cookie, {})
            self.assertEqual(st_def, 200)
            self.assertTrue(def_ai["is_default"])

            _, ai_list = req("GET", "/api/ai-providers", admin_cookie)
            defaults = [p["name"] for p in ai_list if p["is_default"]]
            self.assertEqual(defaults, ["Gemini Backup"])

            # Appointments 6-stage workflow: Register -> Meet Doctor -> Consultant -> Test -> Give Medicine -> Next (+ auto follow-up)
            st_ap, ap = req(
                "POST",
                "/api/appointments",
                admin_cookie,
                {
                    "patient_id": "PT-77",
                    "doctor_name": "Dr. Sokha",
                    "appointment_date": "2026-12-03",
                    "appointment_time": "09:30",
                    "stage": "Register",
                    "chief_complaint": "Routine diabetes follow-up",
                },
            )
            self.assertEqual(st_ap, 201)
            self.assertEqual(ap["stage"], "Register")
            appt_id = ap["appointment_id"]

            for stage_name, extra in [
                ("Meet Doctor", {"vitals": "BP 120/80, HR 72"}),
                ("Consultant", {"consultation_notes": "Stable, check HbA1c", "diagnosis": "Type 2 DM"}),
                ("Test", {
                    "ordered_tests": "HbA1c, Chest X-Ray",
                    "test_orders": [
                        {"name": "HbA1c", "type": "Blood Test", "status": "Pending", "notes": "Fasting"},
                        {"name": "Chest X-Ray", "type": "Imaging / Scan", "status": "Pending", "notes": ""},
                    ],
                }),
                ("Give Medicine", {
                    "medications": [
                        {"name": "Metformin 500mg", "dosage": "1 tab", "frequency": "2x/day (Morning & Evening)", "days": "30", "qty": "60", "notes": "With meals", "dispensed": True},
                    ],
                    "test_orders": [
                        {"name": "HbA1c", "type": "Blood Test", "status": "Done", "notes": "Fasting"},
                        {"name": "Chest X-Ray", "type": "Imaging / Scan", "status": "Done", "notes": ""},
                    ],
                }),
                ("Finish", {"next_appointment_date": "2027-01-03", "next_notes": "1-month checkup", "create_followup": True}),
            ]:
                st_u, upd = req("PUT", f"/api/appointments/{appt_id}", doctor_cookie, {"stage": stage_name, **extra})
                self.assertEqual(st_u, 200)
                self.assertEqual(upd["stage"], stage_name)
                if stage_name == "Finish":
                    self.assertTrue(upd.get("followup_created"))
                    followup_id = upd["followup_created"]

            _, ap_list = req("GET", "/api/appointments", admin_cookie)
            self.assertGreaterEqual(len(ap_list), 2)
            fu = next((x for x in ap_list if x["appointment_id"] == followup_id), None)
            self.assertIsNotNone(fu)
            self.assertEqual(fu["stage"], "Register")
            self.assertEqual(fu["appointment_date"], "2027-01-03")

            # Receptionist registers a brand-new patient inline & points directly to Doctor Checkup
            st_docs, docs = req("GET", "/api/doctors", admin_cookie)
            self.assertEqual(st_docs, 200)
            self.assertGreaterEqual(len(docs), 1)
            st_inline, inline_ap = req(
                "POST",
                "/api/appointments",
                admin_cookie,
                {
                    "new_patient": {
                        "full_name": "Dara Walkin",
                        "gender": "Male",
                        "patient_type": "Work",
                        "dob": "1992-05-10",
                        "phone": "+855 12 999 000",
                        "blood_group": "O+",
                        "height_cm": 172,
                        "weight_kg": 68,
                        "temperature_c": 37.4,
                        "chronic_condition": "Asthma",
                        "address": "Phnom Penh",
                        "medical_history": "No known allergies",
                    },
                    "doctor_name": docs[0]["full_name"],
                    "appointment_date": "2026-12-03",
                    "appointment_time": "10:15",
                    "stage": "Meet Doctor",
                    "chief_complaint": "Headache",
                },
            )
            self.assertEqual(st_inline, 201)
            self.assertTrue(inline_ap["patient_id"].startswith("PT-"))
            self.assertEqual(inline_ap["patient_name"], "Dara Walkin")
            self.assertEqual(inline_ap["stage"], "Meet Doctor")
            self.assertEqual(inline_ap["doctor_name"], docs[0]["full_name"])
            self.assertIn("37.4", inline_ap["vitals"])
            _, p_det = req("GET", f"/api/patients/{inline_ap['patient_id']}", admin_cookie)
            self.assertEqual(p_det["patient"]["temperature_c"], 37.4)
            self.assertEqual(p_det["patient"]["address"], "Phnom Penh")
            self.assertEqual(p_det["patient"]["patient_type"], "Work")
            self.assertEqual(p_det["patient"]["chronic_condition"], "Asthma")
            self.assertIsInstance(p_det.get("appointments"), list)
            self.assertGreaterEqual(len(p_det["appointments"]), 1)

            # Workflow Builder: GET default stages, save custom stage with Role & User permissions, enforce 403/200, then reset
            st_wf, wf = req("GET", "/api/workflow/appointments", admin_cookie)
            self.assertEqual(st_wf, 200)
            self.assertEqual(len(wf["stages"]), 8)

            custom_stages = [
                {"stage_key": "triage", "stage_name": "Triage", "function_key": "register", "badge_tone": "info", "allowed_roles": ["Nurse"], "allowed_users": ["labtech"], "is_active": True},
                {"stage_key": "done", "stage_name": "Done", "function_key": "finish", "badge_tone": "Normal", "allowed_roles": ["Doctor"], "allowed_users": [], "is_active": True},
            ]
            st_wfs, wfs = req("PUT", "/api/workflow/appointments", admin_cookie, {"stages": custom_stages})
            self.assertEqual(st_wfs, 200)
            self.assertEqual([s["stage_name"] for s in wfs["stages"]], ["Triage", "Done"])

            st_ca, ca = req("POST", "/api/appointments", admin_cookie, {"patient_id": "PT-77", "doctor_name": "Dr. Sokha", "appointment_date": "2026-12-04"})
            self.assertEqual(st_ca, 201)
            self.assertEqual(ca["stage"], "Triage")

            # Doctor is NOT in allowed_roles/allowed_users for 'Triage' -> 403 Forbidden
            with self.assertRaises(urllib.error.HTTPError) as ctx_wf:
                req("PUT", f"/api/appointments/{ca['appointment_id']}", doctor_cookie, {"stage": "Done"})
            self.assertEqual(ctx_wf.exception.code, 403)

            # Lab Technician IS in allowed_users ('labtech') for 'Triage' -> 200 OK
            st_ok, ca_done = req("PUT", f"/api/appointments/{ca['appointment_id']}", lab_cookie, {"stage": "Done"})
            self.assertEqual(st_ok, 200)
            self.assertEqual(ca_done["stage"], "Done")

            st_rst, wf_rst = req("POST", "/api/workflow/appointments/reset", admin_cookie, {})
            self.assertEqual(st_rst, 200)
            self.assertEqual(len(wf_rst["stages"]), 8)

            # Patient goes home to wait for result -> returns -> meets Doctor to Discuss Result -> Finish (no medicine)
            st_wr, wr = req("POST", "/api/appointments", admin_cookie, {"patient_id": "PT-77", "doctor_name": "Dr. Sokha", "appointment_date": "2026-12-04", "stage": "Test"})
            self.assertEqual(st_wr, 201)
            st_w1, w1 = req("PUT", f"/api/appointments/{wr['appointment_id']}", lab_cookie, {"stage": "Waiting Result"})
            self.assertEqual(st_w1, 200)
            self.assertEqual(w1["stage"], "Waiting Result")
            st_w2, w2 = req("PUT", f"/api/appointments/{wr['appointment_id']}", lab_cookie, {"stage": "Discuss Result"})
            self.assertEqual(st_w2, 200)
            self.assertEqual(w2["stage"], "Discuss Result")
            st_w3, w3 = req("PUT", f"/api/appointments/{wr['appointment_id']}", doctor_cookie, {"stage": "Finish", "diagnosis": "Normal lab", "consultation_notes": "Discussed results, lifestyle advice only"})
            self.assertEqual(st_w3, 200)
            self.assertEqual(w3["stage"], "Finish")

            # Finished appointment automatically syncs into Patient Detail -> Clinical Visits Timeline
            _, p_vis = req("GET", "/api/patients/PT-77", doctor_cookie)
            vis_ids = [v["visit_id"] for v in p_vis["clinicalVisits"]]
            self.assertIn(f"VIS-{wr['appointment_id']}", vis_ids)

            # Test Result linked to specific Appointment (appointment_id relationship)
            st_lr, lr = req(
                "POST",
                "/api/results",
                lab_cookie,
                {
                    "patient_id": "PT-77",
                    "appointment_id": wr["appointment_id"],
                    "test_name": "CRP",
                    "result_value": 12.5,
                    "unit": "mg/L",
                    "normal_min": 0,
                    "normal_max": 5,
                    "test_date": "2026-12-04",
                },
            )
            self.assertEqual(st_lr, 201)
            self.assertEqual(lr["appointment_id"], wr["appointment_id"])
            _, filtered_lr = req("GET", f"/api/results?appointment_id={wr['appointment_id']}", doctor_cookie)
            self.assertEqual(len(filtered_lr), 1)
            self.assertEqual(filtered_lr[0]["test_name"], "CRP")

            # Nurse cannot dispense medicine before Doctor approves/adds it, and cannot alter Doctor's prescription
            st_nm, nm = req("POST", "/api/appointments", admin_cookie, {"patient_id": "PT-77", "doctor_name": "Dr. Sokha", "appointment_date": "2026-12-04", "stage": "Give Medicine"})
            self.assertEqual(st_nm, 201)
            with self.assertRaises(urllib.error.HTTPError) as ctx_nurse_empty:
                req("PUT", f"/api/appointments/{nm['appointment_id']}", nurse_cookie, {"medications": [{"name": "Unauthorized Drug", "dispensed": True}], "stage": "Finish"})
            self.assertEqual(ctx_nurse_empty.exception.code, 400)

            # Doctor adds & approves medicine -> Nurse accepts & dispenses (cannot change drug name)
            req("PUT", f"/api/appointments/{nm['appointment_id']}", doctor_cookie, {"medications": [{"name": "Paracetamol 500mg", "dosage": "1 tab", "dispensed": False}], "stage": "Give Medicine"})
            st_disp, disp = req("PUT", f"/api/appointments/{nm['appointment_id']}", nurse_cookie, {"medications": [{"name": "Hacked Drug", "dispensed": True}], "stage": "Finish"})
            self.assertEqual(st_disp, 200)
            self.assertEqual(disp["stage"], "Finish")
            self.assertEqual(disp["medications"][0]["name"], "Paracetamol 500mg")
            self.assertTrue(disp["medications"][0]["dispensed"])

            # Backup & Restore: Admin gets info, downloads .zip backup, restores safely; Doctor gets 403
            st_bi, bi = req("GET", "/api/backup/info", admin_cookie)
            self.assertEqual(st_bi, 200)
            self.assertGreaterEqual(bi["counts"]["patients"], 1)

            with self.assertRaises(urllib.error.HTTPError) as ctx_b403:
                req("GET", "/api/backup/info", doctor_cookie)
            self.assertEqual(ctx_b403.exception.code, 403)

            dl_req = urllib.request.Request(f"http://127.0.0.1:{port}/api/backup/download?format=zip", headers={"Cookie": admin_cookie})
            with urllib.request.urlopen(dl_req) as dl_resp:
                self.assertEqual(dl_resp.status, 200)
                zip_bytes = dl_resp.read()
            import io, zipfile
            with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
                self.assertIn("clinic.db", zf.namelist())
                self.assertIn("manifest.json", zf.namelist())

            boundary = "----TestBackupBoundary123"
            mp_body = (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="file"; filename="test_backup.zip"\r\n'
                f"Content-Type: application/zip\r\n\r\n"
            ).encode("utf-8") + zip_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
            rst_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/backup/restore",
                data=mp_body,
                method="POST",
                headers={"Cookie": admin_cookie, "Content-Type": f"multipart/form-data; boundary={boundary}"},
            )
            with urllib.request.urlopen(rst_req) as rst_resp:
                self.assertEqual(rst_resp.status, 200)
                rst_data = json.loads(rst_resp.read().decode("utf-8"))
                self.assertTrue(rst_data["restored"])
                self.assertTrue(rst_data["safetyBackup"].startswith("pre_restore_"))
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main()
