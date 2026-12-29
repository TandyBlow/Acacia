from fastapi import FastAPI
from fastapi.testclient import TestClient
from routers.share_routes import router, get_current_user
from db_conn import set_db_path, reset_db_path, get_db_ctx
from pathlib import Path
import db_init


def test_share(tmp_path, monkeypatch):
    monkeypatch.chdir(Path(db_init.__file__).resolve().parent)
    set_db_path(str(tmp_path / "test.db"))
    try:
        db_init.init_db()
        app = FastAPI()
        app.include_router(router)
        client = TestClient(app)
        path = "/nodes/n/share"
        data = {"name": "<a>", "content": "## Hello\n\n<script>x</script>\n\n![](data:image/webp;base64,AAAA)"}
        with get_db_ctx() as db:
            db.execute("INSERT INTO users(id,username,password_hash) VALUES ('u','u','x')")
            db.execute("INSERT INTO nodes(id,owner_id,name,content) VALUES ('n','u',?,?)", tuple(data.values()))
            db.execute("INSERT INTO nodes(id,owner_id,name,parent_id) VALUES ('c','u','SECRET','n')")
        app.dependency_overrides[get_current_user] = lambda: {"sub": "u"}
        assert client.get(path).json()["token"] is None
        assert client.post(path, json=dict(data, content="old")).status_code == 409
        token = client.post(path, json=data).json()["token"]
        public = "/shared/" + token
        app.dependency_overrides[get_current_user] = lambda: {"sub": "other"}
        for method in ("GET", "DELETE", "POST"):
            assert client.request(method, path, json=data).status_code == 404
        app.dependency_overrides.clear()
        assert client.get(path).status_code in (401, 403)
        response = client.get(public)
        assert response.status_code == 200
        assert "<h2>Hello</h2>" in response.text and "<img " in response.text
        assert "SECRET" not in response.text and "<script>" not in response.text
        assert "&lt;a&gt;" in response.text and "no-store" in response.headers["cache-control"]
        with get_db_ctx() as db:
            db.execute("UPDATE nodes SET content='changed' WHERE id='n'")
        assert "changed" not in client.get(public).text
        app.dependency_overrides[get_current_user] = lambda: {"sub": "u"}
        data["content"] = "changed"
        assert client.post(path, json=data).json()["token"] == token
        assert "changed" in client.get(public).text
        assert client.delete(path).status_code == 204
        assert client.get(public).status_code == 404
        new = client.post(path, json=data).json()["token"]
        assert token != new
        with get_db_ctx() as db:
            db.execute("UPDATE nodes SET is_deleted=1 WHERE id='n'")
            db.execute("UPDATE nodes SET is_deleted=0 WHERE id='n'")
        assert client.get("/shared/" + new).status_code == 404
    finally:
        reset_db_path()
