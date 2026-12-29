"""Conversational guidance. Only validated recipes can open a build preview."""
from asyncio import sleep
import os
import re
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Header, HTTPException, Request as HttpRequest
from pydantic import BaseModel, Field

from .planner import RECIPES, Request, plan, combined_request

router = APIRouter(prefix="/api/chat")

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
def status():
    config = settings()
    if not config:
        return {"configured": False}
    url, model, _, google = config
    return {"configured": True, "model": model, "host": urlsplit(url).hostname,
            "provider": "gemini" if google else "custom"}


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
async def list_chat_models(provider: Literal["openai", "gemini"], authorization: str | None = Header(default=None)):
    if not authorization or not re.fullmatch(r"Bearer [!-~]{8,512}", authorization):
        raise HTTPException(401, "Enter your provider key first.")
    google = provider == "gemini"
    url = PROVIDERS["gemini"] if google else "https://api.openai.com/v1/models"
    headers = {"x-goog-api-key": authorization[7:]} if google else {"Authorization": authorization}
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
    if body.provider:
        if not authorization or not re.fullmatch(r"Bearer [!-~]{8,512}", authorization):
            raise HTTPException(401, "Enter a valid provider key in Connect AI.")
        if not re.fullmatch(r"[A-Za-z0-9._:-]+", body.model):
            raise HTTPException(422, "Check the model ID.")
        url, model, key = PROVIDERS[body.provider], body.model, authorization[7:]
        google = body.provider == "gemini"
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
