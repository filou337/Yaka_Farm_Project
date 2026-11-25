"""Interface (PWA) servie par l'API elle-même, pour l'hébergement en un seul service (Render).

Remplace Caddy quand YAKA_STATIC_DIR est renseigné : mêmes en-têtes de sécurité, même politique de cache.
HTTPS est assuré par l'hébergeur. Sur un serveur avec Caddy (docker-compose.prod.yml), rien ne change.
"""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, Response

SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    # Tout vient du site lui-même (scripts, styles, polices) : aucune ressource externe.
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; "
    "img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; "
    "base-uri 'self'; form-action 'self'; object-src 'none'",
}
FRESH = {"index.html", "sw.js", "registerSW.js", "manifest.webmanifest"}


def mount_frontend(app: FastAPI, static_dir: str) -> None:
    root = Path(static_dir).resolve()
    index = root / "index.html"

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        return response

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def frontend(path: str) -> Response:
        if path == "api" or path.startswith("api/"):
            return Response('{"detail":"Not Found"}', status_code=404, media_type="application/json")
        target = (root / path).resolve()
        if not target.is_relative_to(root) or not target.is_file():
            target = index  # routes de l'application (React Router)
        headers = {}
        if target.parent.name == "assets" and target.parent.parent == root:
            headers["Cache-Control"] = "public, max-age=31536000, immutable"  # fichiers versionnés
        elif target.name in FRESH:
            headers["Cache-Control"] = "no-cache"
        media_type = "application/json" if target.name == "assetlinks.json" else None
        return FileResponse(target, headers=headers, media_type=media_type)
