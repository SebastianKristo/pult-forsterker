import io
import json
from pathlib import Path
import sys
from unittest.mock import Mock

import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import flytt_til_skjold as m


def utgave(n, **valg):
    tagg = f"skjold-v1.0.{n}"
    return dict(tag_name=tagg, assets=[{"name": f"skjold-web-{tagg}.zip"}], **valg)


def test_velger_stabil_med_webapp():
    data = [utgave(9), utgave(10), utgave(11, draft=True), utgave(12, prerelease=True),
            {"tag_name": "app-v3.0.3"}, {"tag_name": "skjold-v2.0.0"}]
    assert m.velg(data, "skjold-v1.0.8") == "skjold-v1.0.10"
    with pytest.raises(RuntimeError):
        m.velg(data, "skjold-v1.0.10")


@pytest.mark.parametrize("scenario", ["stabil", "beta", "feil", "ukjent", "mangler"])
def test_flytting(tmp_path, monkeypatch, scenario):
    rot = tmp_path / "src"
    rot.mkdir()
    kall = []
    def git(sted, *args):
        kall.append(args)
        if args[0] == "remote":
            return "ukjent" if scenario == "ukjent" else m.REPO.replace("/skjold.git", "/pult-forsterker.git")
        if args[0] == "tag":
            return "skjold-v1.0.8"
        if args[0] == "clone":
            if scenario == "feil":
                raise OSError("Ikke på nett")
            pi = Path(args[-1]) / "pi"
            pi.mkdir()
            (pi / "update.sh").touch()
            if scenario != "mangler":
                (pi / "skjold-kilde").touch()
    monkeypatch.setattr(m, "git", git)
    monkeypatch.setenv("SKJOLD_CHANNEL", "beta" if scenario == "beta" else "stabil")
    monkeypatch.setattr(m.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(json.dumps([utgave(10)]).encode()))
    installer = Mock()
    monkeypatch.setattr(m.subprocess, "run", installer)
    if scenario in ["feil", "ukjent", "mangler"]:
        with pytest.raises((RuntimeError, OSError)):
            m.flytt(rot)
        assert list(tmp_path.iterdir()) == [rot]
        installer.assert_not_called()
        return
    m.flytt(rot)
    assert rot.exists() and installer.call_count == 1
    assert installer.call_args.kwargs["cwd"] != rot
    assert any(m.REPO in a for a in kall)
    assert ("checkout", "-B", "main", "origin/main" if scenario == "beta" else "refs/tags/skjold-v1.0.10") in kall
