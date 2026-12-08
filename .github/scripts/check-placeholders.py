#!/usr/bin/env python3
"""Check that translations use exactly the {{placeholders}} of en.json.

Usage: check-placeholders.py <base-ref> <file>...
Strings changed against <base-ref> fail the check; mismatches that already
existed on <base-ref> are reported as warnings.
"""
import json
import re
import subprocess
import sys
from collections import Counter

PLACEHOLDER = re.compile(r"\{\{\s*[\w.]+\s*\}\}")


def flatten(obj, prefix=""):
    for key, value in obj.items():
        if isinstance(value, dict):
            yield from flatten(value, f"{prefix}{key}.")
        else:
            yield f"{prefix}{key}", value


def placeholders(value):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    found = Counter(m.replace(" ", "") for m in PLACEHOLDER.findall(text))
    stray = sum(PLACEHOLDER.sub("", text).count(brace) for brace in "{}")
    if stray:
        found["stray { or }"] = stray
    return found


def describe(found):
    parts = [name if count == 1 else f"{name} ×{count}" for name, count in sorted(found.items())]
    return ", ".join(parts) or "none"


def mismatch(english, translation):
    """Return "expected X, found Y" if the placeholders differ, else None.

    Phrase lists (e.g. Siri phrases) may have a different number of entries
    than en.json, so each entry is checked on its own: it must use the same
    placeholders as one of the English entries.
    """
    if isinstance(english, list) and isinstance(translation, list) and english:
        allowed = [placeholders(item) for item in english]
        for number, item in enumerate(translation, 1):
            actual = placeholders(item)
            if actual not in allowed:
                want = " or ".join(dict.fromkeys(describe(found) for found in allowed))
                return f"expected {want} in every phrase, found {describe(actual)} in phrase {number}"
        return None
    expected, actual = placeholders(english), placeholders(translation)
    if expected == actual:
        return None
    return f"expected {describe(expected)}, found {describe(actual)}"


def load_base(ref, path):
    try:
        return json.loads(subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, text=True, check=True).stdout)
    except (subprocess.CalledProcessError, json.JSONDecodeError):
        return {}


def line_of(lines, key):
    needle = json.dumps(key.split(".")[-1]) + ":"
    for number, line in enumerate(lines, 1):
        if line.strip().replace('" :', '":').startswith(needle):
            return number
    return 1


def main():
    base_ref, files = sys.argv[1], sys.argv[2:]
    english = dict(flatten(json.load(open("en.json", encoding="utf-8"))))
    errors = 0
    for path in files:
        with open(path, encoding="utf-8") as handle:
            text = handle.read()
        lines = text.splitlines()
        base = dict(flatten(load_base(base_ref, path)))
        for key, value in flatten(json.loads(text)):
            if key not in english:
                continue
            problem = mismatch(english[key], value)
            if problem is None:
                continue
            changed = base.get(key) != value
            level = "error" if changed else "warning"
            print(f"::{level} file={path},line={line_of(lines, key)}::{key}: placeholders must match en.json ({problem})")
            errors += changed
    if errors:
        print(f"{errors} changed string(s) use placeholders that differ from en.json.")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
