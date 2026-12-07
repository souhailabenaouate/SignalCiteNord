import os
import tempfile

os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"
os.environ["COMMUNES_PATH"] = "inexistant.geojson"

from fastapi.testclient import TestClient  # noqa: E402

from app.db import Ivt, SessionLocal, init_db  # noqa: E402
from app.geo import cluster_labels  # noqa: E402
from app.main import app  # noqa: E402

PAYLOAD = {"type": "voirie", "urgency": 4, "lat": 35.7595, "lon": -5.8340, "text": "nid-de-poule", "phone": "+212600000000"}


def test_post_and_anonymization():
    with TestClient(app) as c:
        r = c.post("/reports", json=PAYLOAD)
        assert r.status_code == 201
        d = r.json()
        assert d["commune"] == "TNG"
        assert "212600000000" not in str(d) and len(d["id_anon"]) == 16
        assert "phone" not in d


def test_validation():
    with TestClient(app) as c:
        assert c.post("/reports", json={**PAYLOAD, "urgency": 9}).status_code == 422
        assert c.post("/reports", json={**PAYLOAD, "type": "autre"}).status_code == 422


def test_duplicates_cluster_and_priorities():
    with TestClient(app) as c:
        for dlat in (0, 0.0002, 0.0003):  # ~20-30 m : doublons
            c.post("/reports", json={**PAYLOAD, "type": "eau", "urgency": 5, "lat": 35.5785 + dlat, "lon": -5.3684})
        top = c.get("/priorities").json()[0]
        assert top["urgency"] == 5 and top["n_reports"] == 3 and top["rank"] == 1


def test_filters():
    with TestClient(app) as c:
        c.post("/reports", json={**PAYLOAD, "type": "littoral", "urgency": 2})
        out = c.get("/reports", params={"type": "littoral", "urgency_min": 2}).json()
        assert out and all(x["type"] == "littoral" for x in out)


def test_ivt_live_count():
    with TestClient(app) as c:
        c.post("/reports", json=PAYLOAD)
        init_db()
        db = SessionLocal()
        db.merge(Ivt(commune_code="TNG", expected=10, internet_access=0.8, precarity=0.2))
        db.commit()
        row = [x for x in c.get("/ivt").json() if x["commune_code"] == "TNG"][0]
        assert row["received"] >= 1 and row["ivt"] == round(row["received"] / 10, 3)


def test_dbscan_isolated_is_noise():
    labels = cluster_labels([[35.0, -5.0], [35.0001, -5.0], [36.0, -6.0]])
    assert labels[0] == labels[1] != -1 and labels[2] == -1


# ---------------------------------------------------------------- suivi + chatbot
def test_tracking_code_and_patch():
    with TestClient(app) as c:
        code = c.post("/reports", json=PAYLOAD).json()["tracking_code"]
        assert code.startswith("SCN-")
        r = c.patch(f"/reports/{code}", json={"status": "en_cours", "assigned_to": "tech1"}).json()
        assert r["status"] == "en_cours" and r["assigned_to"] == "tech1"
        assert c.get("/reports/SCN-999999").status_code == 404
        c.patch(f"/reports/{code}", json={"status": "resolu"})
        assert all(x["tracking_code"] != code for x in c.get("/priorities").json())


def test_chat_rules_citizen_flow():
    os.environ["CHAT_MODE"] = "rules"
    with TestClient(app) as c:
        r = c.post("/chat", json={"message": "il y a un gros trou dans la route", "role": "citizen"}).json()
        assert "commune" in r["reply"].lower() and r["tracking_code"] is None   # demande le lieu
        r = c.post("/chat", json={"message": "gros trou près de l'école à Tétouan", "role": "citizen", "session_id": "s1"}).json()
        code = r["tracking_code"]
        assert code and code in r["reply"]
        r2 = c.post("/chat", json={"message": f"où est {code} ?", "role": "citizen"}).json()
        assert "voirie" in r2["reply"] and "ouvert" in r2["reply"]


def test_chat_rules_admin_and_technician():
    os.environ["CHAT_MODE"] = "rules"
    with TestClient(app) as c:
        a = c.post("/chat", json={"message": "Quelles communes sont silencieuses ?", "role": "admin"}).json()
        assert "silencieuses" in a["reply"]
        a = c.post("/chat", json={"message": "Summarize the week", "role": "admin"}).json()
        assert "Last 7 days" in a["reply"]
        t = c.post("/chat", json={"message": "ma prochaine tâche", "role": "technician", "technician_id": "tech1"}).json()
        assert "maps/dir" in t["reply"]
        # un citoyen ne peut pas utiliser les outils admin
        from app.chat import call_tool
        assert call_tool(None, "silent_communes", {}, {"role": "citizen"})["error"] == "tool_not_allowed"


def test_chat_llm_tool_loop_with_fake_client(monkeypatch):
    from types import SimpleNamespace as NS
    from app import chat as chatmod
    monkeypatch.setenv("ANTHROPIC_API_KEY", "fake")
    monkeypatch.setenv("CHAT_MODE", "auto")

    class FakeClient:
        def __init__(self):
            self.n = 0
            self.messages = self

        def create(self, **kw):
            self.n += 1
            if self.n == 1:
                assert any(t["name"] == "silent_communes" for t in kw["tools"])
                return NS(stop_reason="tool_use", content=[NS(type="tool_use", id="t1", name="silent_communes", input={})])
            last = kw["messages"][-1]["content"][0]
            assert last["type"] == "tool_result" and "total_silent" in last["content"]
            return NS(stop_reason="end_turn", content=[NS(type="text", text="Voici les communes silencieuses.")])

    monkeypatch.setattr(chatmod, "get_client", lambda: FakeClient())
    with TestClient(app) as c:
        r = c.post("/chat", json={"message": "communes silencieuses ?", "role": "admin"}).json()
        assert r["mode"] == "llm" and "silencieuses" in r["reply"]


def test_chat_keyword_no_false_positive():
    os.environ["CHAT_MODE"] = "rules"
    with TestClient(app) as c:
        r = c.post("/chat", json={"message": "fuite d'eau à Fnideq, c'est dangereux", "role": "citizen"}).json()
        assert "eau" in r["reply"] and r["tracking_code"]
        assert c.get(f"/reports/{r['tracking_code']}").json()["type"] == "eau"
