"""Check added public text without printing suspected private material."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

base, head, *event = sys.argv[1:]
patterns = (
    re.compile(r"(?<![\d.])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\d.])"),
    re.compile(r"/home/[a-z_][a-z0-9_-]*/"),
    re.compile(r"(?:chat[_-]?id|telegram:)\D{0,6}-?\d{8,13}", re.IGNORECASE),
)
terms = [term.casefold() for term in os.environ.get("DAIMON_PRIVATE_TERMS", "").splitlines() if term.strip()]

def git(*args):
    return subprocess.check_output(["git", *args], text=True, errors="replace")

def added_lines(diff):
    in_hunk = False
    for line in diff.splitlines():
        if line.startswith("diff --git "):
            in_hunk = False
        elif line.startswith("@@"):
            in_hunk = True
        elif in_hunk and line.startswith("+"):
            yield line[1:]
        elif not in_hunk and line.startswith("+++ b/"):
            yield line[6:]

text = list(added_lines(git("diff", "--no-ext-diff", "--unified=0", base, head)))
text.extend(git("diff", "--name-only", "-z", base, head).split("\0"))
text.append(git("log", "--format=%B", base + ".." + head))
if event:
    pull = json.loads(Path(event[0]).read_text())["pull_request"]
    text.extend((pull["title"], pull.get("body") or ""))
if any(pattern.search(line) or any(term in line.casefold() for term in terms)
       for line in text for pattern in patterns):
    sys.exit("Public audience check failed. Review the candidate with the owner-held terms.")
