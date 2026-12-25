"""Wrapper around the Sarvam AI HTTP APIs.

Endpoints follow https://docs.sarvam.ai. The smoke script and the pipeline
both use this client.
"""

from __future__ import annotations

import io
import os
import time
import zipfile
from pathlib import Path
from typing import Any, Sequence

import httpx

DEFAULT_BASE_URL = "https://api.sarvam.ai"

# Model IDs from GET https://api.sarvam.ai/v2/models.
CHAT_MODEL = "sarvam-105b"
EMBEDDING_MODEL = "embeddinggemma-2"
DECISION_MODEL = "sarvam-prism"
TRANSLATE_MODEL = "mayura:v1"

PARSE_TERMINAL_STATES = {"completed", "partially_completed", "failed", "rejected"}

_MIME_BY_SUFFIX = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}


class SarvamError(RuntimeError):
    """Raised when a Sarvam API call fails."""

    def __init__(self, message: str, status_code: int | None = None, body: Any = None):
        super().__init__(message)
        self.status_code = status_code
        self.body = body


class SarvamClient:
    """Single-key client for Token Factory, text processing and Document AI."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 120.0,
    ) -> None:
        api_key = api_key or os.environ.get("SARVAM_API_KEY")
        if not api_key:
            raise SarvamError(
                "SARVAM_API_KEY is not set. Copy .env.example to .env and add your key."
            )
        self._http = httpx.Client(
            base_url=base_url.rstrip("/"),
            timeout=httpx.Timeout(timeout, connect=15.0),
            headers={"api-subscription-key": api_key},
        )

    # -- lifecycle ---------------------------------------------------------

    def __enter__(self) -> "SarvamClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def close(self) -> None:
        self._http.close()

    # -- internals ---------------------------------------------------------

    @staticmethod
    def _fail(response: httpx.Response, context: str) -> None:
        try:
            body: Any = response.json()
        except ValueError:
            body = response.text[:500]
        raise SarvamError(
            f"{context} failed with HTTP {response.status_code}: {body}",
            status_code=response.status_code,
            body=body,
        )

    def _request(self, method: str, path: str, *, context: str, **kwargs: Any) -> httpx.Response:
        response = self._http.request(method, path, **kwargs)
        if not response.is_success:
            self._fail(response, context)
        return response

    def _json(self, method: str, path: str, *, context: str, **kwargs: Any) -> dict[str, Any]:
        return self._request(method, path, context=context, **kwargs).json()

    # -- Token Factory -----------------------------------------------------

    def chat(
        self,
        messages: Sequence[dict[str, str]],
        *,
        model: str = CHAT_MODEL,
        max_tokens: int = 2048,
        **params: Any,
    ) -> dict[str, Any]:
        """Chat completion. sarvam-105b is a reasoning model, so keep max_tokens generous."""
        payload: dict[str, Any] = {
            "model": model,
            "messages": list(messages),
            "max_tokens": max_tokens,
            **params,
        }
        return self._json(
            "POST", "/v2/chat/completions", json=payload, context=f"{model} chat completion"
        )

    def embed(self, texts: Sequence[str], *, model: str = EMBEDDING_MODEL) -> dict[str, Any]:
        """Embed texts. EmbeddingGemma expects task prefixes: 'title: ... | text: ...'
        for documents and 'task: search result | query: ...' for queries.
        """
        payload = {"model": model, "input": list(texts)}
        data = self._json("POST", "/v2/embeddings", json=payload, context=f"{model} embeddings")
        data["data"] = sorted(data.get("data", []), key=lambda item: item["index"])
        return data

    def decide(
        self,
        state: Any,
        questions: dict[str, dict[str, Any]],
        *,
        model: str = DECISION_MODEL,
    ) -> dict[str, Any]:
        """Sarvam Prism / Decisions API: typed yes-no, choice and score probabilities."""
        payload = {"model": model, "state": state, "questions": questions}
        return self._json("POST", "/v2/systemone", json=payload, context=f"{model} decision")

    # -- Text processing ---------------------------------------------------

    def identify_language(self, text: str) -> dict[str, Any]:
        """Language + script identification (max 1000 characters per request)."""
        return self._json(
            "POST",
            "/text-lid",
            json={"input": text[:1000]},
            context="Language identification",
        )

    def translate(
        self,
        text: str,
        *,
        source_language_code: str,
        target_language_code: str,
        model: str = TRANSLATE_MODEL,
        mode: str = "formal",
    ) -> dict[str, Any]:
        """Translate text with mayura:v1. Up to 1000 chars per call, so split longer text."""
        payload = {
            "input": text,
            "source_language_code": source_language_code,
            "target_language_code": target_language_code,
            "model": model,
            "mode": mode,
        }
        return self._json("POST", "/translate", json=payload, context="Sarvam translation")

    # -- Document AI -------------------------------------------------------

    def parse_document_blocks(
        self,
        file_path: str | os.PathLike[str],
        *,
        language: str | None = None,
        content_type: str = "printed",
        digital_text: bool = False,
        poll_interval: float = 3.0,
        timeout: float = 600.0,
    ) -> dict[str, Any]:
        """Submit a Parse job (JSON output) and wait for the per-page blocks.

        Pass language=None to let Document AI pick the Indic language, or a BCP-47
        code such as "en-IN" / "hi-IN". Up to 20 pages per job.
        Returns {"job_id", "status", "usage", "documents"}; blocks carry reading order,
        layout tag, bounding box and confidence.
        """
        path = Path(file_path)
        mime = _MIME_BY_SUFFIX.get(path.suffix.lower())
        if mime is None:
            raise SarvamError(f"Unsupported file type for Document AI: {path.suffix}")

        data: dict[str, str] = {
            "output_format": "json",
            "content_type": content_type,
        }
        if language:
            data["language"] = language
        if digital_text:
            data["digital_text"] = "true"

        with path.open("rb") as fh:
            job = self._json(
                "POST",
                "/doc-ai/v1/job/parse",
                data=data,
                files={"file": (path.name, fh, mime)},
                context="Document AI parse submit",
            )

        job_id = job["job_id"]
        deadline = time.monotonic() + timeout
        while True:
            status_payload = self._json(
                "GET", f"/doc-ai/v1/job/{job_id}/status", context="Document AI parse status"
            )
            if status_payload.get("status") in PARSE_TERMINAL_STATES:
                break
            if time.monotonic() >= deadline:
                raise SarvamError(f"Document AI parse job {job_id} timed out")
            time.sleep(poll_interval)

        result: dict[str, Any] = {
            "job_id": job_id,
            "status": status_payload.get("status"),
            "usage": status_payload.get("usage"),
            "documents": [],
        }
        if result["status"] in ("completed", "partially_completed"):
            payload = self._json(
                "GET", f"/doc-ai/v1/job/{job_id}/results", context="Document AI parse results"
            )
            result["documents"] = payload.get("documents", [])
        return result

    def parse_document(
        self,
        file_path: str | os.PathLike[str],
        *,
        language: str = "en-IN",
        output_format: str = "md",
        content_type: str = "printed",
        digital_text: bool = False,
        poll_interval: float = 3.0,
        timeout: float = 600.0,
    ) -> dict[str, Any]:
        """Submit a Parse job, poll it and return the files from the result archive.

        Up to 20 pages per job. Returns {"job_id", "status", "files": {name: text}, "markdown"}.
        """
        path = Path(file_path)
        mime = _MIME_BY_SUFFIX.get(path.suffix.lower())
        if mime is None:
            raise SarvamError(f"Unsupported file type for Document AI: {path.suffix}")

        data: dict[str, str] = {
            "language": language,
            "output_format": output_format,
            "content_type": content_type,
        }
        if digital_text:
            data["digital_text"] = "true"

        with path.open("rb") as fh:
            job = self._json(
                "POST",
                "/doc-ai/v1/job/parse",
                data=data,
                files={"file": (path.name, fh, mime)},
                context="Document AI parse submit",
            )

        job_id = job["job_id"]
        deadline = time.monotonic() + timeout
        while True:
            status_payload = self._json(
                "GET", f"/doc-ai/v1/job/{job_id}/status", context="Document AI parse status"
            )
            if status_payload.get("status") in PARSE_TERMINAL_STATES:
                break
            if time.monotonic() >= deadline:
                raise SarvamError(f"Document AI parse job {job_id} timed out")
            time.sleep(poll_interval)

        result: dict[str, Any] = {
            "job_id": job_id,
            "status": status_payload.get("status"),
            "status_payload": status_payload,
            "files": {},
            "markdown": None,
        }
        if result["status"] not in ("completed", "partially_completed"):
            return result

        download = self._json(
            "GET",
            f"/doc-ai/v1/job/{job_id}/download-url",
            context="Document AI parse download URL",
        )
        # Presigned URL: do not send the API key to it.
        with httpx.Client(timeout=httpx.Timeout(180.0), follow_redirects=True) as dl:
            archive = dl.get(download["url"])
            if not archive.is_success:
                self._fail(archive, "Document AI parse download")
            zip_bytes = archive.content

        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            for name in zf.namelist():
                if name.endswith("/"):
                    continue
                raw = zf.read(name)
                if name.lower().endswith((".md", ".html", ".json", ".txt")):
                    try:
                        result["files"][name] = raw.decode("utf-8")
                        continue
                    except UnicodeDecodeError:
                        pass
                result["files"][name] = f"<{len(raw)} bytes>"
            md_names = [n for n in zf.namelist() if n.lower().endswith(".md")]
            if md_names:
                result["markdown"] = zf.read(md_names[0]).decode("utf-8")
        return result
