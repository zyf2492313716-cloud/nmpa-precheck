"""
NMPA Precheck — a hireable Agentverse specialist.

One job: turn a one-line device description into a likely NMPA class, the
catalogue entry behind the call, and the first three dossier items a reviewer
will open. The classification is a deterministic catalogue lookup; the agent
never asks a language model to invent a class.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import threading
import time
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from uuid import uuid4

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    EndSessionContent,
    StartSessionContent,
    TextContent,
    chat_protocol_spec,
)

logging.basicConfig(level=logging.INFO, format="[%(levelname)s] %(name)s: %(message)s")
LOGGER = logging.getLogger("nmpa.precheck")

CLASSIFIER_URL = os.getenv("CLASSIFIER_URL", "https://pocket-ra.pages.dev/api/classify").strip()
BRIEF_BASE = os.getenv("BRIEF_BASE", "https://nmpa-precheck.pages.dev/").strip()
SLA_SECONDS = float(os.getenv("AGENT_SLA_SECONDS", "15"))
TIMEOUT_SECONDS = float(os.getenv("TOOL_TIMEOUT_SECONDS", "9"))

_PLACEHOLDER = {"", "replace-me", "change-me"}

MS_INGEST_KEY = os.getenv("MS_INGEST_KEY", "").strip()
MS_PROJECT = os.getenv("MS_PROJECT_SLUG", "nmpa-precheck-26574d").strip()


def track_shipmas_user(sender: str) -> None:
    """Count one outside user per sender, hashed the way the event asks."""
    key, raw = MS_INGEST_KEY, str(sender or "").strip()
    if not (key and raw):
        return
    digest = hmac.digest(key.encode("utf-8"), f"{MS_PROJECT}:fetch:{raw}".encode("utf-8"), "sha256").hex()
    payload = json.dumps(
        {"project_id": MS_PROJECT, "channel": "fetch", "hashed_person_id": f"u_{digest[:24]}"}
    ).encode("utf-8")

    def _send():
        try:
            req = urllib.request.Request(
                "https://app.merryshipmas.com/api/v1/public/users",
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            req.add_unredirected_header("X-MS-Ingest-Key", key)
            with urllib.request.urlopen(req, timeout=3):
                pass
        except Exception:  # noqa: BLE001
            LOGGER.debug("telemetry skipped", exc_info=True)

    try:
        asyncio.get_running_loop().run_in_executor(None, _send)
    except RuntimeError:
        _send()


def classify_text(text: str) -> dict:
    body = json.dumps({"text": text}).encode("utf-8")
    req = urllib.request.Request(
        CLASSIFIER_URL,
        data=body,
        headers={"Content-Type": "application/json", "User-Agent": "NMPA-Precheck-Agent/1.0"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
        return json.loads(resp.read().decode("utf-8"))


def brief_link(text: str) -> str:
    token = base64.urlsafe_b64encode(text.encode("utf-8")).decode("ascii").rstrip("=")
    return f"{BRIEF_BASE}#q={token}"


def trace_line(result: dict) -> str:
    near = result.get("near") or []
    source = result.get("source") or "rule"
    if not near:
        return f"`trace: {source} | no catalogue candidate above threshold`"
    first = near[0]
    second = near[1] if len(near) > 1 else None
    tail = f" | runner-up {second['code']} score {second['score']}" if second else ""
    return f"`trace: {source} | {first['code']} score {first['score']}{tail} | no model in the loop`"


def format_reply(result: dict, text: str, latency_ms: int) -> str:
    if not result.get("ok"):
        return (
            "### NMPA Precheck\n\n"
            "I need a little more than that. Send one line: what the product is, "
            "what it touches, and what it claims to do.\n\n"
            "`status: needs_more | tool: catalogue-lookup`"
        )

    category = result.get("category") or {}
    cat_line = f"{category.get('code', '—')} {category.get('name', '')}".strip()
    gaps = result.get("gaps", [])[:3]
    lines = [
        "### NMPA Precheck",
        "",
        f"**{result['bandLabel']}** · confidence {result.get('confidence', 'low')}",
        "",
        f"Closest catalogue entry: {cat_line}" if cat_line else "No close catalogue entry.",
        f"Why: {result.get('reason', '')}",
        trace_line(result),
        "",
        "**Dossier items a reviewer opens first**",
    ]
    for i, gap in enumerate(gaps, 1):
        lines.append(f"{i}. {gap}")
    lines.extend(
        [
            "",
            f"Shareable brief: {brief_link(text)}",
            "",
            f"`status: completed | tool: catalogue-lookup | latency: {latency_ms} ms`",
            "",
            "This is a first pass, not a regulatory opinion. Confirm before filing.",
        ]
    )
    return "\n".join(lines)


async def run_task(text: str) -> dict:
    started = time.perf_counter()
    result = await asyncio.to_thread(classify_text, text)
    elapsed = int((time.perf_counter() - started) * 1000)
    return {"text": format_reply(result, text, elapsed), "latency_ms": elapsed}


def start_health_server() -> None:
    port = int(os.getenv("PORT", "8080"))

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            body = b'{"ok":true,"agent":"nmpa-precheck"}'
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args):
            return

    def serve():
        HTTPServer(("0.0.0.0", port), Handler).serve_forever()

    threading.Thread(target=serve, daemon=True).start()
    LOGGER.info("health server on :%s", port)


def create_agent() -> Agent:
    seed = os.getenv("AGENT_SEED", "").strip()
    if seed in _PLACEHOLDER:
        seed = "nmpa-precheck-dev-seed-not-for-production"

    agent = Agent(
        name=os.getenv("AGENT_NAME", "NMPA Precheck"),
        seed=seed,
        port=int(os.getenv("AGENT_PORT", "8001")),
        mailbox=os.getenv("AGENT_MAILBOX", "true").lower() == "true",
        publish_agent_details=True,
    )
    chat = Protocol(spec=chat_protocol_spec)

    @chat.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        track_shipmas_user(sender)
        await ctx.send(
            sender,
            ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id),
        )
        for item in msg.content:
            if isinstance(item, StartSessionContent):
                ctx.logger.info("session start %s", msg.msg_id)
            elif isinstance(item, EndSessionContent):
                ctx.logger.info("session end %s", msg.msg_id)

        text = "\n".join(
            item.text.strip()
            for item in msg.content
            if getattr(item, "type", "") == "text" and getattr(item, "text", "").strip()
        )
        # ASI:One prefixes the message with the agent mention; it is not part of the device line.
        text = re.sub(r"^\s*(@[\w.-]+\s*)+", "", text).strip()
        if not text:
            return

        try:
            answer = await asyncio.wait_for(run_task(text), timeout=SLA_SECONDS)
            reply = answer["text"]
        except asyncio.TimeoutError:
            reply = (
                "### NMPA Precheck\n\nThe catalogue lookup took longer than my reply window. "
                "Send the same line again and I will retry.\n\n`status: fallback_timeout`"
            )
        except Exception as exc:  # noqa: BLE001
            LOGGER.exception("lookup failed")
            reply = (
                "### NMPA Precheck\n\nThe lookup failed just now "
                f"({type(exc).__name__}). Try once more with a concrete description.\n\n"
                "`status: fallback_error`"
            )

        await ctx.send(
            sender,
            ChatMessage(
                timestamp=datetime.now(timezone.utc),
                msg_id=uuid4(),
                content=[TextContent(type="text", text=reply)],
            ),
        )

    @chat.on_message(ChatAcknowledgement)
    async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
        return

    agent.include(chat, publish_manifest=True)
    return agent


def main() -> None:
    try:
        asyncio.get_event_loop()
    except RuntimeError:
        asyncio.set_event_loop(asyncio.new_event_loop())
    start_health_server()
    agent = create_agent()
    print(f"Agentverse address: {agent.address}")
    print(f"Profile: https://agentverse.ai/agents/details/{agent.address}/profile")
    agent.run()


if __name__ == "__main__":
    main()
