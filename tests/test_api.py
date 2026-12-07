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
