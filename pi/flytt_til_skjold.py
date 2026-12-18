"""Engangsovergang for installerte spillere. Behold det gamle treet for tilbakerulling."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.request

REPO = "https://github.com/SebastianKristo/skjold.git"
URL = "https://api.github.com/repos/SebastianKristo/skjold/releases?per_page=100"


def versjon(tagg):
    if not re.fullmatch(r"skjold-v[0-9]+\.[0-9]+\.[0-9]+", tagg):
        return ()
    return tuple(map(int, tagg[8:].split(".")))


def velg(utgivelser, gammel):
    kandidater = []
    for rad in utgivelser:
        tagg = rad.get("tag_name", "")
        if rad.get("draft") or rad.get("prerelease") or versjon(tagg) <= versjon(gammel):
            continue
        if any(a.get("name") == f"skjold-web-{tagg}.zip" for a in rad.get("assets", [])):
            kandidater.append(tagg)
    if not kandidater:
        raise RuntimeError("Ingen nyere stabil enhetsutgivelse i skjold. Prøv igjen senere.")
    return max(kandidater, key=versjon)


def git(rot, *args):
    return subprocess.check_output(["git", "-C", str(rot), *args], text=True, timeout=600).strip()


def flytt(rot):
    kilde = git(rot, "remote", "get-url", "origin").removesuffix(".git")
    if kilde not in {"https://github.com/SebastianKristo/pult-forsterker",
                     "git@github.com:SebastianKristo/pult-forsterker",
                     "ssh://git@github.com/SebastianKristo/pult-forsterker"}:
        raise RuntimeError("Ukjent kilde. Beholder gjeldende installasjon.")
    beta = os.environ.get("SKJOLD_CHANNEL") == "beta"
    if not beta:
        tagger = git(rot, "tag", "--points-at", "HEAD", "-l", "skjold-v*").splitlines()
        gammel = max((t for t in tagger if versjon(t)), key=versjon, default="")
        if not gammel:
            raise RuntimeError("Overgangen krever en stabil enhetsutgivelse.")
        with urllib.request.urlopen(URL, timeout=30) as svar:
            tagg = velg(json.load(svar), gammel)
    ny = Path(tempfile.mkdtemp(prefix="skjold-src-", dir=rot.parent))
    try:
        git(rot, "clone", "--filter=blob:none", "--no-checkout", "--no-tags",
            "--single-branch", "--branch", "main", REPO, str(ny))
        git(ny, "sparse-checkout", "set", "pi", "skjold/os", "skjold/app")
        if not beta:
            ref = "refs/tags/" + tagg
            git(ny, "fetch", "--no-tags", "origin", ref + ":" + ref)
            git(ny, "checkout", "-B", "main", ref)
        else:
            git(ny, "checkout", "-B", "main", "origin/main")
        if not (ny / "pi/skjold-kilde").is_file() or not (ny / "pi/update.sh").is_file():
            raise RuntimeError("Målet er ikke klargjort for overgangen.")
        git(ny, "config", "--unset-all", "remote.origin.tagOpt")
    except BaseException:
        shutil.rmtree(ny)
        raise
    # Den vanlige installasjonen setter kildefilen. Behold begge trær ved feil.
    print("== Flytter oppdateringer til SebastianKristo/skjold", flush=True)
    subprocess.run(["bash", "pi/update.sh"], cwd=ny, check=True,
                   env=dict(os.environ, SKJOLD_OVERGANG="1"))


if __name__ == "__main__":
    flytt(Path(__file__).resolve().parents[1])
