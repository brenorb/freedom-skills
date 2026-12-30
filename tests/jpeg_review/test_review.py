import hashlib
import subprocess
from unittest.mock import patch

import pytest
from PIL import Image

from research.jpeg_review import main, review, verified


@pytest.fixture
def source(tmp_path):
    path = tmp_path / "private-fixture.jpg"
    image = Image.new("RGB", (80, 40), "red")
    image.paste("blue", (40, 0, 80, 40))
    image.save(path)
    subprocess.run([
        "exiftool", "-config", "", "-overwrite_original", "-Orientation#=6",
        "-EXIF:Artist=privateArtist", "-EXIF:SerialNumber=SYNTHETIC888",
        "-EXIF:GPSLatitude=12.1234", "-EXIF:GPSLatitudeRef=N",
        "-EXIF:GPSLongitude=34.5678", "-EXIF:GPSLongitudeRef=E",
        "-XMP-dc:Creator=privateCreator", "-XMP:Lens=privateLens", str(path),
    ], check=True, capture_output=True)
    assert {274, 34853, 315} <= set(Image.open(path).getexif())
    assert b"privateCreator" in path.read_bytes()
    return path


def test_review_copy(source, tmp_path, capsys):
    out = tmp_path / "out"
    out.mkdir()
    source.with_suffix(".xmp").write_text("sidecar")
    before = hashlib.sha256(source.read_bytes()).digest()
    assert not verified(source.read_bytes(), (80, 40))
    assert review(source, lambda: out)
    assert hashlib.sha256(source.read_bytes()).digest() == before
    derivative, = out.iterdir()
    with Image.open(derivative) as image:
        assert image.size == (40, 80)
        assert image.getpixel((20, 5))[0] > 230 and image.getpixel((20, 75))[2] > 230
        assert not image.getexif() and "xmp" not in image.info
    report = capsys.readouterr()
    assert not report.err
    assert all(category in report.out for category in ["location", "equipment", "XMP", "EXIF"])
    for token in (b"private", b"SYNTHETIC888", b"12.1234", b"sidecar"):
        assert token not in derivative.read_bytes()
        assert token.decode() not in report.out


def test_no_consent(source, tmp_path):
    assert not review(source, lambda: None)
    assert list(tmp_path.iterdir()) == [source]


def test_parser_error(source, capsys):
    with patch("sys.stdin.isatty", return_value=True), patch("sys.stderr.isatty", return_value=True), \
            patch("research.jpeg_review.getpass", return_value=str(source)), \
            patch("research.jpeg_review.inspect", side_effect=ValueError(str(source))):
        assert main() == 1
    assert capsys.readouterr() == ("Not verified\n", "")


def test_unsupported(tmp_path):
    png = tmp_path / "test.png"
    Image.new("RGB", (10, 10)).save(png)
    with pytest.raises(OSError):
        review(png, lambda: pytest.fail("unexpected prompt"))
