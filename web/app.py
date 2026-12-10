#!/usr/bin/env python3
"""spec を眺めながら実 API を叩くためのローカルサーバ。

com/api は CORS ヘッダを返さないので、ブラウザからは /api?url=... 経由で叩く。
"""
import json
import os
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
ALLOWED = (
    "https://jreapp-apgw.cloudrail.jp/",
    "https://FrontDoorEndPoint01-fheefececgbugmbf.z01.azurefd.net/",
    "https://stgFrontDoorEndPoint01-bna9cce6e0gbh3a2.z01.azurefd.net/",
)
HEADERS = {
    "User-Agent": "jreast/0.1",
    "Accept": "application/json",
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if url.path != "/api":
            return super().do_GET()

        target = urllib.parse.parse_qs(url.query).get("url", [""])[0]
        if not target.startswith(ALLOWED):
            return self._json(400, {"error": "url not allowed"})

        try:
            req = urllib.request.Request(target, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=20) as res:
                body = res.read()
                ctype = res.headers.get("Content-Type", "application/json")
                status = res.status
        except urllib.error.HTTPError as e:
            body = e.read()
            ctype = e.headers.get("Content-Type", "application/json")
            status = e.code
        except Exception as e:  # noqa: BLE001
            return self._json(502, {"error": str(e)})

        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8765"))
    print(f"http://localhost:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
