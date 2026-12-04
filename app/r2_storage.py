"""Zero-dependency Cloudflare R2 Object Storage client (AWS SigV4 via stdlib).

Environment variables:
  - R2_ACCOUNT_ID        : Cloudflare Account ID
  - R2_ACCESS_KEY_ID     : R2 API Token Access Key ID
  - R2_SECRET_ACCESS_KEY : R2 API Token Secret Access Key
  - R2_BUCKET_NAME       : R2 Bucket Name (e.g. 'clinic-storage')
  - R2_PREFIX            : Optional key prefix (default: 'clinic')
"""

import hashlib
import hmac
import mimetypes
import os
import sqlite3
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple


_sync_lock = threading.Lock()
_sync_timer: Optional[threading.Timer] = None
_last_sync_info: Dict[str, Any] = {"last_sync_at": "", "last_error": "", "sync_count": 0}


def get_r2_config() -> Dict[str, str]:
    account_id = (os.environ.get("R2_ACCOUNT_ID") or "").strip()
    access_key = (os.environ.get("R2_ACCESS_KEY_ID") or "").strip()
    secret_key = (os.environ.get("R2_SECRET_ACCESS_KEY") or "").strip()
    bucket = (os.environ.get("R2_BUCKET_NAME") or "").strip()
    prefix = (os.environ.get("R2_PREFIX") or "clinic").strip().strip("/")
    return {
        "account_id": account_id,
        "access_key": access_key,
        "secret_key": secret_key,
        "bucket": bucket,
        "prefix": prefix,
    }


def is_r2_configured() -> bool:
    cfg = get_r2_config()
    return bool(cfg["account_id"] and cfg["access_key"] and cfg["secret_key"] and cfg["bucket"])


def get_r2_status() -> Dict[str, Any]:
    cfg = get_r2_config()
    return {
        "configured": is_r2_configured(),
        "bucket": cfg["bucket"],
        "prefix": cfg["prefix"],
        "last_sync_at": _last_sync_info["last_sync_at"],
        "last_error": _last_sync_info["last_error"],
        "sync_count": _last_sync_info["sync_count"],
    }


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sigv4_request(
    method: str,
    rel_key: str,
    body: bytes = b"",
    content_type: str = "application/octet-stream",
    timeout: int = 30,
    query_params: Optional[Dict[str, str]] = None,
    bucket_root: bool = False,
) -> Tuple[int, bytes]:
    cfg = get_r2_config()
    if not is_r2_configured():
        raise RuntimeError("Cloudflare R2 is not configured.")

    host = f"{cfg['account_id']}.r2.cloudflarestorage.com"
    region = "auto"
    service = "s3"

    if bucket_root:
        encoded_path = "/" + urllib.parse.quote(cfg["bucket"], safe="/-_.~")
    else:
        full_key = f"{cfg['prefix']}/{rel_key.lstrip('/')}" if cfg["prefix"] else rel_key.lstrip("/")
        encoded_path = "/" + urllib.parse.quote(f"{cfg['bucket']}/{full_key}", safe="/-_.~")

    canonical_qs = ""
    if query_params:
        parts = [
            f"{urllib.parse.quote(str(k), safe='-_.~')}={urllib.parse.quote(str(v), safe='-_.~')}"
            for k, v in sorted(query_params.items())
        ]
        canonical_qs = "&".join(parts)

    url = f"https://{host}{encoded_path}" + (f"?{canonical_qs}" if canonical_qs else "")

    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")

    payload_hash = hashlib.sha256(body).hexdigest()
    canonical_headers = f"host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n"
    signed_headers = "host;x-amz-content-sha256;x-amz-date"

    canonical_request = "\n".join([
        method.upper(),
        encoded_path,
        canonical_qs,
        canonical_headers,
        signed_headers,
        payload_hash,
    ])
    credential_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        credential_scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ])

    k_date = _sign(("AWS4" + cfg["secret_key"]).encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    k_signing = _sign(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={cfg['access_key']}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    headers = {
        "Host": host,
        "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_hash,
        "Authorization": auth_header,
    }
    if method.upper() == "PUT":
        headers["Content-Type"] = content_type

    req = urllib.request.Request(url, data=body if method.upper() in ("PUT", "POST") else None, headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        err_body = exc.read()
        if exc.code == 404:
            return 404, err_body
        raise RuntimeError(f"R2 {method} {rel_key} failed ({exc.code}): {err_body.decode('utf-8', errors='ignore')[:200]}")


def r2_put_bytes(rel_key: str, data: bytes, content_type: str = "application/octet-stream") -> bool:
    if not is_r2_configured():
        return False
    status, _ = _sigv4_request("PUT", rel_key, body=data, content_type=content_type)
    return 200 <= status < 300


def r2_get_bytes(rel_key: str) -> Optional[bytes]:
    if not is_r2_configured():
        return None
    status, data = _sigv4_request("GET", rel_key)
    if status == 404:
        return None
    return data


def r2_delete(rel_key: str) -> bool:
    if not is_r2_configured():
        return False
    status, _ = _sigv4_request("DELETE", rel_key)
    return status in (200, 204, 404)


def r2_list_objects(rel_prefix: str = "uploads/") -> List[Dict[str, Any]]:
    """List objects in Cloudflare R2 under '{prefix}/{rel_prefix}' using S3 ListObjectsV2."""
    if not is_r2_configured():
        return []
    cfg = get_r2_config()
    full_prefix = f"{cfg['prefix']}/{rel_prefix.lstrip('/')}" if cfg["prefix"] else rel_prefix.lstrip("/")
    strip_prefix = f"{cfg['prefix']}/" if cfg["prefix"] else ""

    items: List[Dict[str, Any]] = []
    continuation: Optional[str] = None
    while True:
        qp: Dict[str, str] = {"list-type": "2", "prefix": full_prefix}
        if continuation:
            qp["continuation-token"] = continuation
        status, raw = _sigv4_request("GET", "", query_params=qp, bucket_root=True)
        if status != 200:
            break
        root = ET.fromstring(raw)
        ns = ""
        if root.tag.startswith("{"):
            ns = root.tag.split("}")[0] + "}"
        for elem in root.findall(f"{ns}Contents"):
            key_el = elem.find(f"{ns}Key")
            size_el = elem.find(f"{ns}Size")
            mod_el = elem.find(f"{ns}LastModified")
            if key_el is None or not key_el.text:
                continue
            full_k = key_el.text
            rel_k = full_k[len(strip_prefix):] if (strip_prefix and full_k.startswith(strip_prefix)) else full_k
            items.append({
                "key": rel_k,
                "size": int(size_el.text) if (size_el is not None and size_el.text) else 0,
                "last_modified": (mod_el.text or "") if mod_el is not None else "",
            })
        trunc_el = root.find(f"{ns}IsTruncated")
        next_el = root.find(f"{ns}NextContinuationToken")
        if trunc_el is not None and (trunc_el.text or "").lower() == "true" and next_el is not None and next_el.text:
            continuation = next_el.text
        else:
            break
    return items


def _snapshot_db_bytes(db_path: Path) -> bytes:
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
        tmp_path = Path(tf.name)
    try:
        src = sqlite3.connect(db_path)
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


def sync_db_to_r2(db_path: Path) -> Dict[str, Any]:
    """Immediately snapshot SQLite db_path and upload to R2 key 'db/clinic.db'."""
    if not is_r2_configured():
        return {"synced": False, "reason": "R2 not configured"}
    if not db_path.exists():
        return {"synced": False, "reason": "DB file does not exist"}
    with _sync_lock:
        try:
            data = _snapshot_db_bytes(db_path)
            r2_put_bytes("db/clinic.db", data, content_type="application/x-sqlite3")
            _last_sync_info["last_sync_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            _last_sync_info["last_error"] = ""
            _last_sync_info["sync_count"] += 1
            return {"synced": True, "bytes": len(data), "synced_at": _last_sync_info["last_sync_at"]}
        except Exception as exc:
            _last_sync_info["last_error"] = str(exc)
            return {"synced": False, "error": str(exc)}


def schedule_db_sync_to_r2(db_path: Path, delay_seconds: float = 2.5) -> None:
    """Debounced background sync to R2 after mutating API writes."""
    global _sync_timer
    if not is_r2_configured():
        return
    with _sync_lock:
        if _sync_timer is not None:
            _sync_timer.cancel()
        _sync_timer = threading.Timer(delay_seconds, sync_db_to_r2, args=(db_path,))
        _sync_timer.daemon = True
        _sync_timer.start()


def sync_all_uploads_to_r2(upload_dir: Path) -> Dict[str, Any]:
    """Upload all local files in upload_dir (scans, X-Rays, PDFs, clinic logo) to R2 under 'uploads/'."""
    if not is_r2_configured():
        return {"synced": False, "uploaded": 0, "reason": "R2 not configured"}
    if not upload_dir.exists():
        return {"synced": True, "uploaded": 0, "bytes": 0}
    uploaded = 0
    total_bytes = 0
    errors = []
    for p in upload_dir.rglob("*"):
        if not p.is_file() or p.name == ".gitkeep":
            continue
        rel = p.relative_to(upload_dir).as_posix()
        mime, _ = mimetypes.guess_type(str(p))
        try:
            data = p.read_bytes()
            r2_put_bytes(f"uploads/{rel}", data, content_type=mime or "application/octet-stream")
            uploaded += 1
            total_bytes += len(data)
        except Exception as exc:
            errors.append(f"{rel}: {exc}")
    return {"synced": not errors, "uploaded": uploaded, "bytes": total_bytes, "errors": errors}


def restore_db_from_r2_if_missing(db_path: Path) -> bool:
    """On fresh container startup (e.g., Railway redeploy), restore clinic.db from R2 if local DB is absent."""
    if not is_r2_configured() or db_path.exists():
        return False
    try:
        data = r2_get_bytes("db/clinic.db")
        if data and data.startswith(b"SQLite format 3\x00"):
            db_path.parent.mkdir(parents=True, exist_ok=True)
            db_path.write_bytes(data)
            _last_sync_info["last_sync_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            print(f"  [R2] Restored clinic.db ({len(data):,} bytes) from Cloudflare R2.")
            return True
    except Exception as exc:
        _last_sync_info["last_error"] = str(exc)
        print(f"  [R2] Warning: could not restore clinic.db from R2: {exc}")
    return False
