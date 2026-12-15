"""Регрессии проверки: только синтетические данные в одноразовой папке."""
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from verify import verify


def fingerprint(file):
    return {"file": file.name, "bytes": file.stat().st_size, "sha256": sha256(file.read_bytes()).hexdigest()}


class PackageChecks(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.key = "test.iron"
        self.seed, self.pdf = self.root / "sample.zip", self.root / "sample.pdf"
        self.pdf.write_bytes(b"%PDF-1.7\n%%EOF")
        blocks = [{"kind": "theory", "image": {"alt": "sample"}}, {"kind": "choice"}]
        data = {
            "format": "adam.private-draft.v2", "key": self.key, "dev": "a" * 40,
            "contentSha256": "b" * 64, "course": {"modules": [{"lessons": [{"blocks": blocks}]}]},
        }
        self.raw = json.dumps(data).encode()
        self.record = {
            "dev": data["dev"], "contentSha256": data["contentSha256"], "pdf": fingerprint(self.pdf),
            "manifestSha256": sha256(self.raw).hexdigest(),
            "counts": {"modules": 1, "lessons": 1, "blocks": 2, "tasks": 1, "images": 1},
        }
        self.pack("manifest.json")

    def pack(self, name):
        with ZipFile(self.seed, "w") as archive:
            archive.writestr(name, self.raw)
        self.record.update(seed=fingerprint(self.seed), manifest=name)

    def test_both_layouts(self):
        for name in ("manifest.json", "server-seed/manifest.json"):
            self.pack(name)
            self.assertEqual(verify(self.root, self.key, self.record), self.record["counts"])
            self.assertEqual(set(self.root.iterdir()), {self.seed, self.pdf})

    def test_wrong_package_or_content(self):
        for override in ({"dev": "x"}, {"contentSha256": "x"}, {"manifestSha256": "x"},
                         {"manifest": "elsewhere.json"}, {"counts": {}}):
            with self.subTest(override=override), self.assertRaises(ValueError):
                verify(self.root, self.key, {**self.record, **override})
        with self.assertRaises(ValueError):
            verify(self.root, "different.key", self.record)

    def test_replaced_same_length_file(self):
        for file in (self.seed, self.pdf):
            original = file.read_bytes()
            file.write_bytes(b"X" * len(original))
            with self.subTest(file=file.name), self.assertRaisesRegex(ValueError, "SHA-256"):
                verify(self.root, self.key, self.record)
            file.write_bytes(original)

    def test_pdf_alternate_exact_copy(self):
        main = self.pdf.read_bytes()
        alternative = main + b"\n% alternate metadata"
        self.pdf.write_bytes(alternative)
        self.record["pdf"]["variants"] = [fingerprint(self.pdf)]
        self.assertEqual(verify(self.root, self.key, self.record), self.record["counts"])
        self.pdf.write_bytes(main)
        self.assertEqual(verify(self.root, self.key, self.record), self.record["counts"])
        for unknown in (b"X" * len(main), b"X" * len(alternative)):
            self.pdf.write_bytes(unknown)
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                verify(self.root, self.key, self.record)
        self.pdf.write_bytes(alternative + b"X")
        with self.assertRaisesRegex(ValueError, "размер"):
            verify(self.root, self.key, self.record)

    def test_oversize_manifest(self):
        self.raw = b" " * 2_000_001
        self.pack("manifest.json")
        with self.assertRaisesRegex(ValueError, "Слишком большой"):
            verify(self.root, self.key, self.record)

    def test_symlink(self):
        original = self.root / "other.pdf"
        self.pdf.rename(original)
        try:
            self.pdf.symlink_to(original)
        except (OSError, NotImplementedError):
            self.skipTest("Символьные ссылки недоступны на этом устройстве")
        with self.assertRaisesRegex(ValueError, "обычный файл"):
            verify(self.root, self.key, self.record)

    def test_missing_or_unexpected_file(self):
        self.pdf.unlink()
        with self.assertRaises(ValueError):
            verify(self.root, self.key, self.record)
        self.record["seed"]["file"] = "../sample.zip"
        with self.assertRaisesRegex(ValueError, "имя файла"):
            verify(self.root, self.key, self.record)


if __name__ == "__main__":
    unittest.main()
