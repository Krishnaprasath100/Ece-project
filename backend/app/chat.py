"""Conversational guidance. Only validated recipes can open a build preview."""
from asyncio import sleep
import base64
import hashlib
import hmac
import os
import re
import secrets
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Header, HTTPException, Request as HttpRequest, Response
from pydantic import BaseModel, Field

from .planner import RECIPES, Request, plan, combined_request

router = APIRouter(prefix="/api/chat")
_connect = None


def configure(connect_fn) -> None:
    global _connect
    _connect = connect_fn


def _vault_secret(db) -> bytes:
    env_secret = os.getenv("ECE_SECRET_KEY", "").strip()
    if env_secret:
        return hashlib.sha256(env_secret.encode("utf-8")).digest()
    row = db.execute("SELECT value FROM app_meta WHERE key=?", ("vault_secret",)).fetchone()
    if row:
        return bytes.fromhex(row["value"])
    raw = secrets.token_hex(32)
    db.execute(
        "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT DO NOTHING",
        ("vault_secret", raw),
    )
    row = db.execute("SELECT value FROM app_meta WHERE key=?", ("vault_secret",)).fetchone()
    return bytes.fromhex(row["value"])


def _keystream(master: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(master + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def _encrypt_secret(db, plaintext: str) -> str:
    master = _vault_secret(db)
    enc_key = hmac.new(master, b"enc", hashlib.sha256).digest()
    mac_key = hmac.new(master, b"mac", hashlib.sha256).digest()
    nonce = secrets.token_bytes(16)
    data = plaintext.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(data))
    ciphertext = bytes(a ^ b for a, b in zip(data, stream))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")


def _decrypt_secret(db, token: str) -> str | None:
    try:
        raw = base64.urlsafe_b64decode(token.encode("ascii"))
        if len(raw) < 49:
            return None
        nonce, tag, ciphertext = raw[:16], raw[16:48], raw[48:]
        master = _vault_secret(db)
        enc_key = hmac.new(master, b"enc", hashlib.sha256).digest()
        mac_key = hmac.new(master, b"mac", hashlib.sha256).digest()
        expected = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
        if not hmac.compare_digest(tag, expected):
            return None
        stream = _keystream(enc_key, nonce, len(ciphertext))
        return bytes(a ^ b for a, b in zip(ciphertext, stream)).decode("utf-8")
    except Exception:
        return None


def _mask_key(key: str) -> str:
    return ("••••" + key[-4:]) if len(key) >= 4 else "••••"


def _load_member_key(uid: int | None):
    if not uid or _connect is None:
        return None
    with _connect() as db:
        row = db.execute(
            "SELECT provider, model, encrypted_key, key_hint FROM member_api_keys WHERE member_id=?",
            (uid,),
        ).fetchone()
        if not row:
            return None
        secret = _decrypt_secret(db, row["encrypted_key"])
        if not secret:
            return None
        return {
            "provider": row["provider"],
            "model": row["model"],
            "key": secret,
            "key_hint": row["key_hint"],
        }

# Browser-supplied credentials may only go to these fixed endpoints.
PROVIDERS = {
    "openai": "https://api.openai.com/v1/chat/completions",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/models",
}
LANGUAGES = {
    "auto": "Match the latest user's conversational language and script. Use English for English questions, Tamil script for Tamil, and Latin letters for romanized Tamil. Ignore code, pasted quotes and component names when deciding. For an ambiguous fragment, follow the previous conversational turn. Honor explicit translation or language requests.",
    "ta": "Respond in natural spoken Tamil using Tamil script.",
    "tanglish": "Reply in natural Tanglish (Thanglish), spoken Tamil written with Latin letters only. Mix English technical terms naturally. For example, 'Indha sensor epdi work aagum?' deserves a reply like 'Idhu sound pulse anuppum. Echo thirumbi vara neratha vechu distance calculate pannalam.'",
    "en": "Respond in English.",
}
SYSTEM = """You are ECE LAB, a friendly conversational assistant. Discuss everyday life, ideas, learning,
creative work and other topics naturally. Do not turn unrelated conversations into engineering projects.
Respond directly, using conversation context. Ask a short question only when clarification matters.
For greetings and casual conversation, reply naturally and briefly. If someone says they have
an idea, invite them to share it. Follow changes of topic, even after an engineering discussion.
When the user asks for required components or wiring for a specific supported project,
including a follow-up about a previously chosen project, give a concise pin-by-pin explanation
and include the same final PLAN marker as a build request. Preserve any chosen threshold.
If the project is unclear, ask which project. Never invent a supported match for custom hardware.
For other designs, name the required parts clearly and explain connections briefly.
Put each complete code example in a separate fenced Markdown block with its language.
Recognize Tamil, English, mixed Tamil-English, and romanized Tamil (Tanglish / Thanglish). For example,
to 'epdi irukka?' reply conversationally in Latin script, not with a translation. Support any language
the user speaks. Preserve code syntax, identifiers and units across languages.
For electronics requests, explain assumptions, parts, behavior, code and useful tests as relevant.
For ECE brainstorming, suggest three distinct feasible ideas unless the user requests a different
number. Respect their interests, budget and skill level. Give the problem, key parts and a concrete
demo for each. Recommend one with a short reason. Do not emit a PLAN marker just for brainstorming.
Treat follow-ups like "the second one", "adhu epdi?" or "why?" as referring to the previous
discussion. Answer the specific doubt first, using a simple example, then give a practical way to
check understanding. Avoid repeating the full project or listing parts for an unrelated question.
Use the chosen language throughout explanations and headings. Keep recipe markers in English.
For complex projects, work through the complete system. Identify the inputs, outputs, constraints,
controller, interfaces and power budget. Break it into testable modules with a parts list, pin map,
dependencies, integrated firmware and expected results. Include failure cases and debugging steps.
Ask for missing details that affect the design. Distinguish the requested system from any smaller
workspace prototype. Never replace a custom design with a single LED example.
To preview a supported combination of two or three distinct sensor recipes driving one Uno LED,
use a final line like [[PLAN: Motion detector + Automatic night light | all]] with exact recipe
titles excluding Blinking LED. Use any for OR or all for AND. These use recipe defaults only.
Never claim code was compiled or hardware was verified. A virtual output is only a logic prediction.
When the user wants to create or adjust a supported project, finish with one separate line:
[[PLAN: exact recipe title | condition]]
Use an empty condition for the default, otherwise use 'above N', 'below N', 'every N' (milliseconds)
or 'active low' or 'active high'. Only use integer values in raw ADC counts, cm for parking, or ms
for blinking. Never treat physical measurements as raw counts. Do not include this line for general chat,
standalone component definitions, or unsupported projects. These guided Uno R3 builds have one LED output only.
Mention any difference from what the user requested. Never claim the project has been saved.
Recipes: """ + ", ".join(RECIPES)


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class Conversation(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=12)
    language: Literal["auto", "ta", "tanglish", "en"] = "auto"
    provider: Literal["openai", "gemini"] | None = None
    model: str = Field(default="", max_length=100)


class ApiKeyIn(BaseModel):
    provider: Literal["openai", "gemini"]
    model: str = Field(min_length=1, max_length=100)
    api_key: str = Field(default="", max_length=512)


def settings():
    gemini_key = os.getenv("ECE_GEMINI_KEY", "").strip()
    if gemini_key:
        model = os.getenv("ECE_GEMINI_MODEL", "").strip() or "gemini-3.5-flash-lite"
        if not re.fullmatch(r"gemini-[A-Za-z0-9._-]{1,93}", model):
            raise HTTPException(503, "Check the server's ECE_GEMINI_MODEL setting.")
        return PROVIDERS["gemini"], model, gemini_key, True
    url = os.getenv("ECE_CHAT_URL", "").strip()
    model = os.getenv("ECE_CHAT_MODEL", "").strip()
    parsed = urlsplit(url)
    if not model or not parsed.hostname or not (
        parsed.scheme == "https" or
        (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"})
    ):
        return None
    return url, model, os.getenv("ECE_CHAT_KEY"), False


@router.get("/status")
def status(request: HttpRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    uid = getattr(request.state, "uid", None)
    saved = _load_member_key(uid)
    if saved:
        return {
            "configured": True,
            "provider": saved["provider"],
            "model": saved["model"],
            "host": urlsplit(PROVIDERS[saved["provider"]]).hostname,
            "key_hint": saved["key_hint"],
            "source": "account",
        }
    config = settings()
    if not config:
        return {"configured": False}
    url, model, _, google = config
    return {"configured": True, "model": model, "host": urlsplit(url).hostname,
            "provider": "gemini" if google else "custom", "source": "server"}


@router.put("/key")
def save_key(payload: ApiKeyIn, request: HttpRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    uid = getattr(request.state, "uid", None)
    if not uid or _connect is None:
        raise HTTPException(401, "Log in to store an API key.")
    model = payload.model.strip()
    if not re.fullmatch(r"[A-Za-z0-9._:-]+", model):
        raise HTTPException(422, "Check the model ID.")
    raw_key = payload.api_key.strip()
    with _connect() as db:
        existing = db.execute(
            "SELECT provider, encrypted_key, key_hint FROM member_api_keys WHERE member_id=?",
            (uid,),
        ).fetchone()
        if raw_key:
            if not re.fullmatch(r"[!-~]{8,512}", raw_key):
                raise HTTPException(422, "Enter a valid API key.")
            encrypted = _encrypt_secret(db, raw_key)
            hint = _mask_key(raw_key)
        elif existing and existing["provider"] == payload.provider:
            encrypted = existing["encrypted_key"]
            hint = existing["key_hint"]
        else:
            raise HTTPException(422, "Enter your provider API key.")
        db.execute(
            """INSERT INTO member_api_keys(member_id, provider, model, encrypted_key, key_hint, updated_at)
               VALUES(?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
               ON CONFLICT(member_id) DO UPDATE SET
               provider=excluded.provider, model=excluded.model,
               encrypted_key=excluded.encrypted_key, key_hint=excluded.key_hint,
               updated_at=CURRENT_TIMESTAMP""",
            (uid, payload.provider, model, encrypted, hint),
        )
    return {
        "configured": True,
        "provider": payload.provider,
        "model": model,
        "host": urlsplit(PROVIDERS[payload.provider]).hostname,
        "key_hint": hint,
        "source": "account",
    }


@router.delete("/key")
def delete_key(request: HttpRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    uid = getattr(request.state, "uid", None)
    if not uid or _connect is None:
        raise HTTPException(401, "Log in first.")
    with _connect() as db:
        db.execute("DELETE FROM member_api_keys WHERE member_id=?", (uid,))
    return {"configured": False}


def chat_candidate(model: str, provider: str) -> bool:
    """The list APIs include specialized models without a text chat endpoint."""
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,100}", model):
        return False
    name = model.lower()
    if not name.startswith(("gpt-", "chatgpt-", "o1", "o3", "o4", "ft:") if provider == "openai" else ("gemini-",)):
        return False
    return not re.search(
        r"-(?:audio|realtime|transcribe|tts|translate|live|image|embedding|robotics|"
        r"deep-research|codex|computer-use|instruct|search-api|cyber)(?:-|$)", name
    )


@router.get("/models/{provider}")
async def list_chat_models(provider: Literal["openai", "gemini"], request: HttpRequest, authorization: str | None = Header(default=None)):
    raw_key = None
    if authorization:
        if not re.fullmatch(r"Bearer [!-~]{8,512}", authorization):
            raise HTTPException(401, "Enter your provider key first.")
        raw_key = authorization[7:]
    else:
        saved = _load_member_key(getattr(request.state, "uid", None))
        if saved and saved["provider"] == provider:
            raw_key = saved["key"]
    if not raw_key:
        raise HTTPException(401, "Enter your provider key first.")
    google = provider == "gemini"
    url = PROVIDERS["gemini"] if google else "https://api.openai.com/v1/models"
    headers = {"x-goog-api-key": raw_key} if google else {"Authorization": "Bearer " + raw_key}
    params = {"pageSize": 1000} if google else {}
    found = set()
    tokens = set()
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            while True:
                response = await client.get(url, headers=headers, params=params)
                if response.status_code in (400, 401, 403):
                    raise HTTPException(403, "Check the provider, API key and model-list permissions.")
                if response.status_code == 429:
                    raise HTTPException(429, "Provider rate limit reached. Try again later.")
                response.raise_for_status()
                data = response.json()
                for item in data.get("models" if google else "data", []):
                    if google and "generateContent" not in item.get("supportedGenerationMethods", []):
                        continue
                    model = item["name"].removeprefix("models/") if google else item["id"]
                    if chat_candidate(model, provider):
                        found.add(model)
                token = data.get("nextPageToken") if google else None
                if not token:
                    break
                if token in tokens or len(tokens) >= 20:
                    raise ValueError("Invalid model pagination")
                tokens.add(token)
                params = {**params, "pageToken": token}
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(502, "Could not load models. Try again or enter a model ID.") from None
    return {"models": sorted(found, reverse=True)}


def chat_result(text):
    marker = re.search(r"(?m)^\s*\[\[PLAN:\s*([^|\]\n]+)\|([^\]\n]*)\]\]\s*\Z", text)
    if not marker:
        return {"answer": text}
    answer = text[:marker.start()].strip() or "Review the suggested project."
    title, condition = (value.strip() for value in marker.groups())
    request = combined_request(title.split(" + "), condition)
    if title in RECIPES and re.fullmatch(r"(?:(?:above|below|every) \d{1,5}|active (?:high|low))?", condition):
        request = Request(idea=(title + " " + condition).strip())
    if not request:
        return {"answer": answer}
    draft = plan(request)
    if "choices" in draft:
        return {"answer": answer, "notice": draft["answer"]}
    return {"answer": answer, "draft": draft, "request": request.model_dump()}


@router.post("", responses={503: {"description": "Chat unavailable or provider retries exhausted"}})
async def respond(body: Conversation, request: HttpRequest, authorization: str | None = Header(default=None)):
    if body.provider and authorization:
        if not re.fullmatch(r"Bearer [!-~]{8,512}", authorization):
            raise HTTPException(401, "Enter a valid provider key in Connect AI.")
        if not re.fullmatch(r"[A-Za-z0-9._:-]+", body.model):
            raise HTTPException(422, "Check the model ID.")
        url, model, key = PROVIDERS[body.provider], body.model, authorization[7:]
        google = body.provider == "gemini"
    elif body.provider:
        saved = _load_member_key(getattr(request.state, "uid", None))
        if not saved or saved["provider"] != body.provider:
            raise HTTPException(401, "Enter a valid provider key in Connect AI.")
        model = body.model or saved["model"]
        if not re.fullmatch(r"[A-Za-z0-9._:-]+", model):
            raise HTTPException(422, "Check the model ID.")
        url, key = PROVIDERS[body.provider], saved["key"]
        google = body.provider == "gemini"
    else:
        saved = _load_member_key(getattr(request.state, "uid", None))
        if saved:
            url, model, key = PROVIDERS[saved["provider"]], saved["model"], saved["key"]
            google = saved["provider"] == "gemini"
        else:
            config = settings()
            if not config:
                raise HTTPException(503, "No model configured. Choose Connect AI or use the local planner.")
            url, model, key, google = config
    messages = [{"role": "system", "content": SYSTEM + "\n" + LANGUAGES[body.language]}]
    messages.extend(item.model_dump() for item in body.messages)
    if google:
        url += f"/{model}:generateContent"
        headers = {"x-goog-api-key": key}
        contents = []
        for item in body.messages:
            role = "model" if item.role == "assistant" else "user"
            if not contents and role == "model":
                continue
            if not contents or contents[-1]["role"] != role:
                contents.append({"role": role, "parts": []})
            contents[-1]["parts"].append({"text": item.content})
        if not contents:
            raise HTTPException(422, "Send a user message first.")
        payload = {"systemInstruction": {"parts": [{"text": messages[0]["content"]}]},
                   "contents": contents}
    else:
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        payload = {"model": model, "messages": messages}
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(url, headers=headers, json=payload)
            for delay in (1, 2):
                if not google or response.status_code != 503:
                    break
                # Avoid retrying early if the provider requests a longer wait.
                wait = response.headers.get("Retry-After", "0").strip()
                if not re.fullmatch(r"[0-9]{1,3}", wait) or int(wait) > 5:
                    break
                await sleep(max(delay, int(wait)))
                if await request.is_disconnected():
                    raise HTTPException(499, "Chat cancelled.")
                response = await client.post(url, headers=headers, json=payload)
        code = response.status_code
        if code == 401 or (code == 400 and "API_KEY_" in response.text):
            raise HTTPException(401, "The API key was rejected. Check the provider and key in AI settings.")
        if code == 403:
            raise HTTPException(403, "Access denied. Check key restrictions and model permissions in your provider account.")
        if code == 429:
            raise HTTPException(429, "Provider quota or rate limit reached. Check usage before retrying.")
        if code == 404:
            raise HTTPException(502, "Model or endpoint unavailable. Reload your models in AI settings and choose another.")
        if code == 400:
            raise HTTPException(502, "The provider rejected this chat request. Try a new chat or a different text model.")
        if google and code == 503:
            raise HTTPException(503, "Gemini is temporarily unavailable (503). Your message is ready to resend. Try later or choose another model in AI settings.")
        if code >= 500:
            raise HTTPException(503, f"Provider service error ({code}). Try again in a moment.")
        response.raise_for_status()
        data = response.json()
        if google:
            if data.get("promptFeedback", {}).get("blockReason"):
                raise HTTPException(422, "Gemini blocked this prompt. Try rephrasing it.")
            candidate = (data.get("candidates") or [{}])[0]
            parts = candidate.get("content", {}).get("parts", [])
            text = "".join(part["text"] for part in parts
                           if not part.get("thought") and isinstance(part.get("text"), str))
            reason = candidate.get("finishReason")
        else:
            choice = data["choices"][0]
            text = choice["message"].get("content")
            reason = choice.get("finish_reason")
        if reason in ("SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "content_filter", "RECITATION"):
            raise HTTPException(422, "The provider filtered this reply. Try rephrasing your message.")
        if isinstance(text, str) and text.strip():
            return chat_result(text.strip())
        if reason in ("MAX_TOKENS", "length"):
            raise HTTPException(502, "The model reached its output limit. Try a shorter request or a new chat.")
    except httpx.TimeoutException:
        raise HTTPException(504, "The provider timed out. Retry or choose a faster model.") from None
    except httpx.RequestError:
        raise HTTPException(502, "The server could not reach the AI provider. Check the network connection.") from None
    except (httpx.HTTPStatusError, ValueError, KeyError, IndexError, TypeError, AttributeError):
        raise HTTPException(502, "Unexpected provider response. Check the chat endpoint and model.") from None
    raise HTTPException(502, "The provider returned no text. Choose another chat model in AI settings.")
