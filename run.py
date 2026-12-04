"""Entry point for Doctor Test Results Management System."""

import argparse
import os
from pathlib import Path

from app.database import DB_PATH, init_db, seed_sample_patients_if_empty
from app.excel_importer import import_excel_file
from app.r2_storage import restore_db_from_r2_if_missing
from app.server import run_server


def main() -> None:
    default_port = int(os.environ.get("PORT", "8000"))
    default_host = "0.0.0.0" if (os.environ.get("PORT") or os.environ.get("RAILWAY_ENVIRONMENT")) else "127.0.0.1"

    parser = argparse.ArgumentParser(description="Doctor Test Results Management System")
    parser.add_argument("--host", default=default_host, help=f"Bind host (default: {default_host})")
    parser.add_argument("--port", type=int, default=default_port, help=f"Bind port (default: {default_port})")
    parser.add_argument("--import-xlsm", type=str, default="", help="Optional path to .xlsm/.xlsx/.csv file to import on startup")
    args = parser.parse_args()

    restore_db_from_r2_if_missing(DB_PATH)
    init_db(DB_PATH)
    seed_sample_patients_if_empty(DB_PATH)

    if args.import_xlsm:
        p = Path(args.import_xlsm)
        if p.exists():
            res = import_excel_file(p.read_bytes(), p.name, DB_PATH)
            print(f"Imported '{p.name}': {res}")
        else:
            print(f"Warning: file not found: {p}")

    run_server(host=args.host, port=args.port, db_path=DB_PATH)


if __name__ == "__main__":
    main()
