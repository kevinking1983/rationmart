"""A small client for Odoo's external API (XML-RPC), for the throwaway Odoo the CI job starts.

Settings: ODOO_URL (default http://odoo:8069), ODOO_DB (default rationmart), ODOO_USER and
ODOO_PASSWORD (default admin / admin: a fresh database that lives only for one job).
"""
from __future__ import annotations

import os
import time
import xmlrpc.client


class Odoo:
    def __init__(self, url: str, db: str, user: str, password: str):
        self.url, self.db, self.user, self.password = url.rstrip("/"), db, user, password
        self.common = xmlrpc.client.ServerProxy(f"{self.url}/xmlrpc/2/common", allow_none=True)
        self.models = xmlrpc.client.ServerProxy(f"{self.url}/xmlrpc/2/object", allow_none=True)
        self.uid = None

    @classmethod
    def from_env(cls) -> "Odoo":
        return cls(os.environ.get("ODOO_URL", "http://odoo:8069"), os.environ.get("ODOO_DB", "rationmart"),
                   os.environ.get("ODOO_USER", "admin"), os.environ.get("ODOO_PASSWORD", "admin"))

    def connect(self, wait_s: int = 600) -> "Odoo":
        """Waits for the Odoo service to finish creating its database, then logs in."""
        deadline, last = time.time() + wait_s, None
        while time.time() < deadline:
            try:
                self.uid = self.common.authenticate(self.db, self.user, self.password, {})
                if self.uid:
                    return self
            except Exception as e:  # not up yet, or the database is still being created
                last = e
            time.sleep(5)
        raise SystemExit(f"Odoo did not come up at {self.url} (db {self.db}): {last}")

    def do(self, model: str, method: str, *args, **kwargs):
        return self.models.execute_kw(self.db, self.uid, self.password, model, method, list(args), kwargs)

    def search_read(self, model: str, domain: list, fields: list[str]) -> list[dict]:
        return self.do(model, "search_read", domain, fields=fields)
