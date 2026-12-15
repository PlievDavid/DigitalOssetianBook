"""Проверка закрытых учебных комплектов без извлечения файлов и запуска сидеров."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import zipfile


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify_file(root, item):
    name = item["file"]
    require(name and name not in (".", "..") and "/" not in name and "\\" not in name
            and not Path(name).drive, "Недопустимое имя файла в реестре")
    path = root / name
    require(not path.is_symlink() and path.is_file(), f"{name}: нужен обычный файл")
    size = path.stat().st_size
    candidates = (item, *item.get("variants", ()))
    accepted = {candidate["sha256"] for candidate in candidates if candidate["bytes"] == size}
    require(accepted, f"{name}: неверный размер")
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    require(digest.hexdigest() in accepted, f"{name}: не совпал SHA-256")
    return path


def verify(root, key, record):
    seed = verify_file(root, record["seed"])
    verify_file(root, record["pdf"])
    manifest = record["manifest"]
    with zipfile.ZipFile(seed) as package:
        require(package.namelist().count(manifest) == 1, "Манифест не найден или продублирован")
        require(package.getinfo(manifest).file_size <= 2_000_000, "Слишком большой манифест")
        raw = package.read(manifest)
    require(hashlib.sha256(raw).hexdigest() == record["manifestSha256"], "Неверный SHA-256 манифеста")
    data = json.loads(raw)
    require(data["format"] == "adam.private-draft.v2" and data["key"] == key
            and data["dev"] == record["dev"] and data["contentSha256"] == record["contentSha256"],
            "Другой формат, курс или версия")
    modules = data["course"]["modules"]
    lessons = [lesson for module in modules for lesson in module["lessons"]]
    blocks = [block for lesson in lessons for block in lesson["blocks"]]
    counts = {
        "modules": len(modules), "lessons": len(lessons), "blocks": len(blocks),
        "tasks": sum(block["kind"] != "theory" for block in blocks),
        "images": sum(bool(block.get("image")) for block in blocks),
    }
    require(counts == record["counts"], "Состав курса не совпал с реестром")
    return counts


def main():
    registry = json.loads(Path(__file__).with_name("releases.json").read_text(encoding="utf-8"))
    require(set(registry) == {"adam.iron.conversations", "adam.iron.takazov"}, "Неполный реестр двух курсов")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Закрытая папка с исходными ZIP и PDF")
    parser.add_argument("--course", choices=registry, help="По умолчанию проверяются оба комплекта")
    args = parser.parse_args()
    for key in [args.course] if args.course else registry:
        record = registry[key]
        counts = verify(args.folder, key, record)
        print(f"OK: {key} {record['release']}, уроков: {counts['lessons']}, заданий: {counts['tasks']}.")
    print("Сверены файлы и состав. Подключения к БД и запуска импорта не было.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, zipfile.BadZipFile) as error:
        print(f"Отказ: {error}", file=sys.stderr)
        sys.exit(2)
