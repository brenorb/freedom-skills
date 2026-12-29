# Review a local JPEG before sharing

This research pilot is separate from the publishing and GPS workflow in
[PR 166](https://github.com/brenorb/freedom-skills/pull/166). Run it yourself in a
local terminal with network access disabled and no session recording. Use an
isolated Python environment with Pillow and a trusted ExifTool on PATH.
Keep files and terminal input out of chats and remote agents.

    python research/jpeg_review.py

Enter the source at the hidden prompt. Read the detected categories locally.
Only type yes if you approve creating one new copy. Choose an empty local
directory outside synced storage. Review the new image there. A failed final
check can leave an unverified copy. Do not distribute it.

The [ExifTool reader](https://exiftool.org/) runs without user configuration.
Pillow applies orientation and encodes fresh pixels, discarding source metadata
including EXIF, XMP, embedded previews and profiles. Expect lossy recompression
and possible color changes. Only RGB or grayscale JPEGs up to 40 megapixels
are supported. The final check reopens the exact bytes and checks the parsed
categories, dimensions and JPEG application markers.

Metadata verification cannot establish anonymity. Separately inspect faces,
signs, reflections and watermarks. Hidden signals in pixels, forensic source
attribution, malicious inputs and filesystem metadata are outside this pilot.
It never publishes, edits the original or copies sidecars.

For the synthetic test, preinstall pytest and Pillow, then run
`python -m pytest tests/jpeg_review` with networking blocked.
