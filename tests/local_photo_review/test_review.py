import runpy
from pathlib import Path
import pytest

review = runpy.run_path(str(Path(__file__).resolve().parents[2] /
                            "skills/local-photo-review/review.py"))["review"]


class Fixture:
    load_image_file = staticmethod(lambda path: Path(path).read_text())
    face_encodings = staticmethod(lambda text: [float(x) for x in text.split()])
    face_distance = staticmethod(lambda faces, known: [abs(x - known) for x in faces])


def test_candidates(tmp_path):
    ref = tmp_path / "ref.png"
    ref.write_text("0")
    folder = tmp_path / "private album"
    sub = folder / "nested"
    sub.mkdir(parents=True)
    for name, content in [("known.png", "0.1"), ("group.jpg", "0.8 0.2"),
                          ("other.jpg", "0.41"), ("blank.png", ""),
                          ("skip.txt", "0"), ("broken.jpg", "invalid")]:
        (sub / name).write_text(content)
    (folder / "link.png").symlink_to(ref)
    before = {p: p.read_bytes() for p in sub.iterdir()}
    rows = []
    assert review(ref, folder, 0.4, Fixture, rows.append) == dict(
        candidates=2, other=1, no_face=1, skipped=3)
    assert len(rows) == 2 and all("Possible match" in row and str(folder) not in row for row in rows)
    assert before == {p: p.read_bytes() for p in sub.iterdir()}


@pytest.mark.parametrize("reference", ["", "0 1"])
def test_reference(tmp_path, reference):
    ref = tmp_path / "ref.jpg"
    ref.write_text(reference)
    folder = tmp_path / "album"
    folder.mkdir()
    with pytest.raises(ValueError, match="one reference"):
        review(ref, folder, 0.4, Fixture)
    with pytest.raises(ValueError, match="Invalid scope"):
        review(ref, tmp_path, 0.4, Fixture)
