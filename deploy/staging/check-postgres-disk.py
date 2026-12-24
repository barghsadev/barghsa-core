#!/usr/bin/env python3
"""Read staging disk capacity and the live Prometheus rules without sending alerts."""

from datetime import datetime, timezone
from http.client import HTTPConnection, HTTPException
import json
import math
import os
import sys
import time
from urllib.parse import urlencode


ALERTS = ("PostgresDiskUsageHigh", "PostgresDiskMonitoringUnavailable")
RATIO = 'barghsa:postgres_disk:available_ratio{environment="staging",database="core"}'
FRESH_SECONDS = 60


def read(path):
    client = HTTPConnection("127.0.0.1", 9095, timeout=5)
    try:
        client.request("GET", "/api/v1/" + path)
        reply = client.getresponse()
        if reply.status != 200:
            raise ValueError("Prometheus request failed")
        payload = reply.read(4 * 1024 * 1024 + 1)
        if len(payload) > 4 * 1024 * 1024:
            raise ValueError("Oversized monitoring response")
        packet = json.loads(payload)
        if packet["status"] != "success" or packet.get("warnings"):
            raise ValueError("Incomplete monitoring response")
        return packet["data"]
    finally:
        client.close()


def check(volume, reader=read):
    fs = os.statvfs(volume)
    share = fs.f_bavail / fs.f_blocks
    if not 0 <= share <= 1:
        raise ValueError("Invalid filesystem readback")
    age = f"(time() - timestamp({RATIO}))"
    query = f"{RATIO} and ({age} >= 0) and ({age} <= {FRESH_SECONDS})"
    result = reader("query?" + urlencode({"query": query}))
    if result["resultType"] != "vector":
        raise ValueError("Expected an instant vector")
    # The same environment can have multiple targets. Fail on ambiguity.
    samples = result["result"]
    ratio = float(samples[0]["value"][1]) if len(samples) == 1 else None
    if len(samples) == 1 and not 0 <= time.time() - float(samples[0]["value"][0]) <= FRESH_SECONDS:
        raise ValueError("Stale monitoring response")
    if ratio is not None and not 0 <= ratio <= 1:
        raise ValueError("Invalid ratio")
    rules = [
        r
        for group in reader("rules?type=alert")["groups"]
        for r in group["rules"]
        if r["name"] in ALERTS
    ]
    now = time.time()
    problems = []
    if share < 0.2:
        problems.append("low_space")
    if ratio is None:
        problems.append("missing_or_ambiguous_sample")
    elif not math.isclose(ratio, share, abs_tol=0.002) or ratio < 0.2:
        problems.append("low_or_inconsistent_sample")
    for name in ALERTS:
        matches = [r for r in rules if r["name"] == name]
        if len(matches) != 1:
            problems.append(name + ":missing_or_duplicate")
            continue
        rule = matches[0]
        stamp = datetime.fromisoformat(rule["lastEvaluation"].replace("Z", "+00:00"))
        if (
            stamp.tzinfo is None
            or rule["health"] != "ok"
            or rule["state"] != "inactive"
            or rule["labels"].get("priority") != "P2"
            or not 0 <= now - stamp.timestamp() <= FRESH_SECONDS
        ):
            problems.append(name + ":active_or_unhealthy")
    return {
        "observed_at": datetime.fromtimestamp(now, timezone.utc).isoformat(),
        "available_bytes": fs.f_bavail * fs.f_frsize,
        "total_bytes": fs.f_blocks * fs.f_frsize,
        "observed_ratio": ratio,
        "problems": problems,
    }


if __name__ == "__main__":
    try:
        receipt = check("/var/lib/docker")
    except (OSError, HTTPException, ValueError, KeyError, TypeError, IndexError, ZeroDivisionError):
        sys.exit("Unable to verify staging PostgreSQL capacity and rules")
    print(json.dumps(receipt, allow_nan=False))
    sys.exit(1 if receipt["problems"] else 0)
