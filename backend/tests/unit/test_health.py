from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app import main
from app.core.config import Settings
from app.main import app


def test_health_is_versioned() -> None:
    response = TestClient(app).get("/")
    assert response.status_code == 200
    assert response.json()["version"] == "0.1.0"


def test_not_ready_without_a_database(monkeypatch) -> None:
    # Port 1 refuses at once. The process itself is still alive.
    unreachable = create_engine("postgresql+psycopg://user:hidden@127.0.0.1:1/none")
    monkeypatch.setattr(main, "engine", unreachable)
    client = TestClient(app)

    response = client.get("/ready")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}
    assert client.get("/").status_code == 200


def test_no_model_runs_unless_one_is_chosen(monkeypatch) -> None:
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    assert Settings(_env_file=None).LLM_PROVIDER == "disabled"
