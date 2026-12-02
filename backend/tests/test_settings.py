from __future__ import annotations

from fastapi.testclient import TestClient

from app.schemas.settings import AppearanceSettings


def test_default_settings(client: TestClient) -> None:
    settings = client.get("/api/settings").json()
    assert settings["language"] == "en"
    assert settings["appearance"]["theme"] == "system"
    assert settings["appearance"]["accent"] == "indigo"
    assert settings["appearance"]["full_view_on_open"] is False
    assert settings["appearance"]["blur"] == 6
    assert settings["editor"]["document_font"] == "serif"
    assert settings["export"] == {
        "pdf_page_size": "a4",
        "pdf_margin": "normal",
    }
    assert settings["backups"] == {
        "auto_on_open": False,
        "interval_hours": 24,
        "keep_copies": 5,
    }


def test_partial_settings_update_persists(client: TestClient) -> None:
    response = client.patch(
        "/api/settings",
        json={"appearance": {"theme": "dark"}, "language": "my"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["appearance"]["theme"] == "dark"
    assert body["appearance"]["accent"] == "indigo"
    assert body["language"] == "my"

    assert client.get("/api/settings").json()["appearance"]["theme"] == "dark"


def test_invalid_settings_are_rejected(client: TestClient) -> None:
    response = client.patch("/api/settings", json={"language": "klingon"})
    assert response.status_code == 422

    response = client.patch("/api/settings", json={"appearance": {"accent": "neon"}})
    assert response.status_code == 422

    response = client.patch("/api/settings", json={"backups": {"keep_copies": 0}})
    assert response.status_code == 422

    response = client.patch("/api/settings", json={"backups": {"interval_hours": 0}})
    assert response.status_code == 422

    response = client.patch("/api/settings", json={"export": {"pdf_page_size": "a5"}})
    assert response.status_code == 422

    response = client.patch("/api/settings", json={"export": {"pdf_margin": "huge"}})
    assert response.status_code == 422


def test_blur_level_persists_and_rejects_out_of_range(client: TestClient) -> None:
    for level in (0, 4, 10):
        response = client.patch(
            "/api/settings", json={"appearance": {"blur": level}}
        )
        assert response.status_code == 200, response.text
        assert response.json()["appearance"]["blur"] == level
        assert client.get("/api/settings").json()["appearance"]["blur"] == level

    for level in (-1, 11):
        response = client.patch(
            "/api/settings", json={"appearance": {"blur": level}}
        )
        assert response.status_code == 422


def test_legacy_blur_names_migrate_without_losing_other_preferences() -> None:
    for legacy, expected in (("off", 0), ("subtle", 6), ("strong", 9)):
        assert AppearanceSettings.model_validate({"blur": legacy}).blur == expected

    migrated = AppearanceSettings.model_validate(
        {"blur": "strong", "theme": "dark", "accent": "rose"}
    )
    assert migrated.blur == 9
    assert migrated.theme == "dark"
    assert migrated.accent == "rose"


def test_full_view_preference_persists(client: TestClient) -> None:
    response = client.patch(
        "/api/settings",
        json={"appearance": {"full_view_on_open": True}},
    )
    assert response.status_code == 200, response.text
    assert response.json()["appearance"]["full_view_on_open"] is True
    assert client.get("/api/settings").json()["appearance"]["full_view_on_open"] is True


def test_export_settings_persist(client: TestClient) -> None:
    response = client.patch(
        "/api/settings",
        json={"export": {"pdf_page_size": "letter", "pdf_margin": "wide"}},
    )
    assert response.status_code == 200, response.text
    assert response.json()["export"] == {
        "pdf_page_size": "letter",
        "pdf_margin": "wide",
    }
    assert client.get("/api/settings").json()["export"]["pdf_margin"] == "wide"
