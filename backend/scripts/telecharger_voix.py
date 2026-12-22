"""Télécharge les voix du prof (Supertonic 3, environ 130 Mo, une seule fois)."""
import hashlib
import shutil
import sys
import tarfile
import time
import urllib.request
from pathlib import Path

NOM = "sherpa-onnx-supertonic-3-tts-int8-2026-05-11"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/{NOM}.tar.bz2"
SHA256 = "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427"
DEST = Path(__file__).resolve().parents[1] / "modeles" / "voix"


def telecharger(archive: Path) -> None:
    with urllib.request.urlopen(URL, timeout=60) as r, open(archive, "wb") as f:
        total, lu, affiche = int(r.headers.get("Content-Length", 0)), 0, -1
        while bloc := r.read(1 << 20):
            f.write(bloc)
            lu += len(bloc)
            pct = lu * 100 // total if total else 0
            if pct // 10 != affiche:
                affiche = pct // 10
                print(f"    {pct} %", flush=True)
    h = hashlib.sha256()
    with open(archive, "rb") as f:
        while bloc := f.read(1 << 20):
            h.update(bloc)
    if h.hexdigest() != SHA256:
        raise OSError("fichier incomplet ou modifié")


def main() -> int:
    if (DEST / "ok").exists():
        print("    Voix déjà installées.")
        return 0
    DEST.parent.mkdir(parents=True, exist_ok=True)
    archive = DEST.parent / "voix.tar.bz2"
    for essai in range(1, 4):
        try:
            telecharger(archive)
            break
        except OSError as e:
            print(f"    Essai {essai} raté : {e}")
            if essai == 3:
                print("    Voix non installées. L'appli utilisera la voix du navigateur. Relance npm run setup plus tard.")
                archive.unlink(missing_ok=True)
                return 0
            time.sleep(3)
    print("    Décompression…")
    temp = DEST.parent / "voix_temp"
    shutil.rmtree(temp, ignore_errors=True)
    with tarfile.open(archive) as t:
        for m in t.getmembers():
            if m.isfile():  # à plat : aucun chemin de l'archive n'est suivi
                temp.mkdir(exist_ok=True)
                with t.extractfile(m) as src, open(temp / Path(m.name).name, "wb") as out:
                    shutil.copyfileobj(src, out)
    (temp / "ok").touch()
    shutil.rmtree(DEST, ignore_errors=True)
    temp.rename(DEST)
    archive.unlink(missing_ok=True)
    print("    Voix installées.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
