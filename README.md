# NMPA Precheck

An Agentverse specialist that answers one question for a medical-device founder: **what will the NMPA call this, and what will a reviewer open first?**

Chat: https://asi1.ai/ai/agent1qds8wxgz2plalu5nymqddt7rpv68drglr2st4l5y82f75pwszyuly92suew

Brief example: https://nmpa-precheck.pages.dev/

## Why it exists

The first regulatory question on a new device is not "which form do I fill". It is "which class am I in, and does that change what I need". Founders ask it in a supplier meeting, long before they hire a RA consultant. The answer has to be short, sourced, and shareable.

## What it returns

- the likely class (I, II, III, or outside device scope) with a confidence
- the closest entry in the NMPA Medical Device Classification Catalogue
- the reason the engine made that match
- the first three dossier items a reviewer opens
- a shareable one-page brief

## Design

The class is never invented by a language model. `agent.py` calls a deterministic engine (`/api/classify`) that matches the input against a 3,022-entry catalogue snapshot with explicit rules for IVD reagents, implants, active treatment devices, and wellness claims. Every reply names the entry it used, so a human can check it.

The agent speaks the uAgents Chat Protocol over an Agentverse mailbox, holds no user state, and returns in about a second (SLA guard at 15 s, tool timeout at 9 s).

## Run

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # add your seed
python agent.py
```

The health server on `$PORT` returns `{"ok":true}` for uptime checks.

## Status

Built for Merry Shipmas 2026, Fetch.ai track. First pass, not a regulatory opinion.
