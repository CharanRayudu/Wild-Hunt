#!/usr/bin/env python3
"""Minimal OTLP/HTTP receiver for acceptance testing (test fixture only).
Records every POST body to the file named by argv[1] and replies 200 with an
empty OTLP partial-success protobuf. Not a collector; a capture fixture."""
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        with open(sys.argv[1], "ab") as f:
            f.write(b"\n---POST " + self.path.encode() + b"---\n")
            f.write(body)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-protobuf")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *args):
        pass


HTTPServer(("127.0.0.1", 4318), Handler).serve_forever()
