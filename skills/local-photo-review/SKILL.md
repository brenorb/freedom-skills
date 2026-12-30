---
name: local-photo-review
description: Guide an operator through local review of possible matches to one known person in an authorized offline photo folder on macOS. No identification or remote processing.
metadata:
  version: "1.3.0"
  repository: "https://github.com/ageitgey/face_recognition"
---
# Review possible matches locally

Give the operator this command to run in a private local terminal from the
installed skill folder, using an offline, non-synced folder. The agent must
never receive the paths, photos, crops, distances, embeddings or result names.
The terminal prompts for one reference file, one folder and a distance limit.

    sandbox-exec -p '(version 1)(allow default)(deny network*)' python3 -B review.py

Use only an authorized library and a known, consenting subject. No unknown
identification, live monitoring, uploads, auto-tagging or shared indexes.
If a folder is network mounted or cloud backed, or processing isolation is
unavailable, stop. Never expand scope to a parent folder. Restrict terminal
logging and keep the reference outside the folder. The script walks local
JPEG and PNG files recursively, skips symbolic links and nested mounts,
and prints only relative candidates to the local terminal. It writes no
results. Clear local scrollback after review.

The reference must contain one detected face. A group image can have several
faces. Every candidate requires visual review. A smaller distance limit is
stricter. Calibrate on a small labeled synthetic or consented sample before
choosing a limit. Count unrelated images shown and known matches missed
separately, including no-face misses. Never treat a distance as confidence.
If calibration data is unavailable, stop short of recommending a threshold.

If dependencies are missing, prepare a separate Python 3.11 environment
before handling any images. Install the [upstream package](https://github.com/ageitgey/face_recognition)
with a working C++ toolchain and CMake on Apple Silicon.

    python3 -m pip install "face-recognition==1.3.0" "setuptools<81"

Use that environment's interpreter for the offline command. The stock CLI
accepts the first face of a multi-face reference and lists filenames. This
wrapper uses the same library in memory and rejects ambiguous references.
Discuss only aggregate counts the operator chooses to share.
