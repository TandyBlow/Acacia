from html import escape
from secrets import token_urlsafe

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import HTMLResponse
from markdown_it import MarkdownIt
from pydantic import BaseModel

from database import get_db_ctx
from routers.auth_deps import get_current_user

router = APIRouter()
markdown = MarkdownIt("commonmark", {"html": False, "breaks": True}).enable(["table", "strikethrough"])


class Snapshot(BaseModel):
    name: str
    content: str


def owned(conn, node_id, user):
    row = conn.execute(
        "SELECT name, content FROM nodes WHERE id=? AND owner_id=? AND is_deleted=0",
        (node_id, user["sub"]),
    ).fetchone()
    if not row:
        raise HTTPException(404)
    return row


@router.get("/nodes/{node_id}/share")
def status(node_id: str, response: Response, user: dict = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    with get_db_ctx() as conn:
        owned(conn, node_id, user)
        row = conn.execute("SELECT token FROM node_shares WHERE node_id=?", (node_id,)).fetchone()
        return {"token": row["token"] if row else None}


@router.post("/nodes/{node_id}/share")
def publish(node_id: str, data: Snapshot, response: Response, user: dict = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    with get_db_ctx() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = owned(conn, node_id, user)
        if data.name != row["name"] or data.content != row["content"]:
            raise HTTPException(409, "Save before sharing")
        conn.execute("""
            INSERT INTO node_shares(node_id, token, name, content) VALUES (?, ?, ?, ?)
            ON CONFLICT(node_id) DO UPDATE SET name=excluded.name, content=excluded.content
        """, (node_id, token_urlsafe(32), data.name, data.content))
        token = conn.execute("SELECT token FROM node_shares WHERE node_id=?", (node_id,)).fetchone()
        return {"token": token["token"]}


@router.delete("/nodes/{node_id}/share", status_code=204)
def revoke(node_id: str, user: dict = Depends(get_current_user)):
    with get_db_ctx() as conn:
        owned(conn, node_id, user)
        conn.execute("DELETE FROM node_shares WHERE node_id=?", (node_id,))
    return Response(status_code=204)


@router.get("/shared/{token}", response_class=HTMLResponse)
def read_share(token: str):
    with get_db_ctx() as conn:
        row = conn.execute("""
            SELECT s.name, s.content FROM node_shares s JOIN nodes n ON n.id=s.node_id
            WHERE s.token=? AND n.is_deleted=0
        """, (token,)).fetchone()
    headers = {
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    }
    if not row:
        return HTMLResponse("分享不存在或已取消", status_code=404, headers=headers)
    title = escape(row["name"])
    body = markdown.render(row["content"])
    return HTMLResponse(f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · Acacia</title>
<style>
body{{margin:auto;padding:clamp(20px,6vw,72px);max-width:740px;background:#fafaf7;
color:#253530;font:17px/1.85 system-ui,sans-serif;overflow-wrap:anywhere}}
small,a{{color:#357467}}h1,h2,h3{{line-height:1.35}}header{{border-bottom:1px solid #dce5df}}
img{{display:block;max-width:100%;height:auto;margin:auto}}pre,table{{display:block;overflow:auto}}
pre,code{{background:#edf2ef;border-radius:6px}}pre{{padding:16px}}
table{{border-collapse:collapse}}td,th{{border:1px solid #ccd9d4;padding:6px 12px}}
blockquote{{margin-left:0;padding-left:1em;border-left:3px solid #86aca2}}
</style><header><small>Acacia · 知识点分享</small><h1>{title}</h1></header>
<main>{body}</main></html>""", headers=headers)
