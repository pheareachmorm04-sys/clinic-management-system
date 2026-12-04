# Doctor Test Results Management System (Python)

A production-ready, zero-dependency Python web application implementing the complete **Doctor Test Results Management System** workflow, including direct support for importing clinical tracking workbooks like `2073- MORM Pheareach M29.xlsm`.

## Features

- **7 Responsive Microsoft Fluent UI Screens** (Desktop, Tablet & Mobile, Medical Blue & White theme):
  1. **Dashboard**: Total Patients, Total Test Results, Total Medical Reports, Abnormal Results Count, Recent Uploaded Reports, and interactive charts (Test Results by Month, Top Test Types, Abnormal Results Trend).
  2. **Patient List**: Search by Name or PatientID, Sort, abnormal test badges, click-through to Patient Detail.
  3. **Add / Edit Patient**: Full demographics, Blood Group, Height/Weight, Medical History (`ATCD`), required field validation (`PatientID`, `FullName`), Create/Edit/Delete.
  4. **Patient Detail**: Demographics + BMI header and 3 tabs (**Overview** with Clinical Visits timeline & Latest Results, **Test Results**, **Reports**).
  5. **Test Results**: Add/Edit/Delete, 50+ preloaded clinical test reference ranges (`TestCatalog`), Filter by Date Range / Test Name / Status, and automatic Status calculation:
     - `Normal` (Green)
     - `High` (Red)
     - `Low` (Orange)
     - `Critical` (Dark Red)
  6. **Medical Reports**: Upload, view inline, and download **JPG, PNG, and PDF** attachments linked to `PatientID`.
  7. **Analytics**: Total Patients, Filtered Tests, Average Glucose, Average Hemoglobin, High-Risk Patients, Abnormal Results, with Date Range, Gender, and Test Name filters.
- **Role-Based Access Control (RBAC)** enforced on both UI and REST API:
  - **Admin**: Full Control
  - **Doctor**: Read and Write
  - **Nurse**: Read Only
  - **Lab Technician**: Add and Edit Test Results, Excel Import, and OCR Extraction
- **Flow 1 — Excel Import** (`POST /api/flows/excel-import`):
  - Supports **Doctor Clinical Workbooks (`.xlsm` / `.xlsx`)** matching `2073- MORM Pheareach M29.xlsm` (`Résumé` sheet): automatically extracts patient demographics, longitudinal clinical visits (`CC`, vitals, `Diagnostics`, `Mgt`), imaging notes (`Imageries`), and unpivots all lab results (`WBC`, `Hb`, `Glucose`, `HbA1c`, `CRP`, `AST`, `ALT`, `Cr`, etc.) into normalized `TestResults`.
  - Also supports standard 7-column `.xlsx` / `.csv` tables (`PatientID, TestName, ResultValue, Unit, NormalMin, NormalMax, TestDate`).
- **Flow 2 — OCR Medical Report** (`POST /api/flows/ocr-extract`):
  - Extracts lab test values from uploaded images/PDFs or pasted OCR text, matches against `TestCatalog`, auto-calculates `Status`, and saves directly into `TestResults`.

## Quick Start

No external `pip` packages are required — runs on standard Python 3.10+.

```powershell
cd "d:\Personal Project\Clinic\doctor_test_results_app"
python run.py
```

Open your browser at: **http://127.0.0.1:8000**

### Import a Doctor Workbook on Startup

```powershell
python run.py --import-xlsm "..\2073- MORM Pheareach M29.xlsm"
```

### Run Automated Tests

```powershell
python -m unittest discover -s tests -v
```
