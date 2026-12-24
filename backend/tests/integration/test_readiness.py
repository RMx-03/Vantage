from fastapi.testclient import TestClient

from app.main import app


def test_ready_while_the_database_answers() -> None:
    response = TestClient(app).get("/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
