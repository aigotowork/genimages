"""OpenCode V2 SSE Event Relay & Studio Fan-out Broker (ADR-025 · V14.1).

Maintains a single upstream SSE subscription to the local OpenCode V2 server
(`GET /api/event`), reconciles AgentRunRecord & AssetBrief lifecycles on
session transitions, and fans out lightweight Studio events to connected
browser clients (`GET /api/agent/events`) so the UI never needs short polling.
"""

from __future__ import annotations

import json
import queue
import threading
import time
from collections.abc import Callable
from typing import Any

from .opencode_client import OpenCodeClient
from .run_store import AgentRunRecord, AgentRunStore


def _extract_session_id(evt: dict[str, Any]) -> str:
    data = evt.get("data") if isinstance(evt.get("data"), dict) else {}
    durable = evt.get("durable") if isinstance(evt.get("durable"), dict) else {}
    props = evt.get("properties") if isinstance(evt.get("properties"), dict) else {}
    info = data.get("info") if isinstance(data.get("info"), dict) else {}
    for candidate in (
        data.get("sessionID"),
        data.get("session_id"),
        info.get("sessionID"),
        info.get("id") if str(evt.get("type") or "").startswith("session.") else "",
        props.get("sessionID"),
        durable.get("aggregateID"),
    ):
        val = str(candidate or "").strip()
        if val.startswith("ses_") or val:
            return val
    return ""


def _classify_event_status(evt_type: str, evt: dict[str, Any]) -> str:
    """Map an OpenCode V2 event type to a Studio run status hint (or '' if unchanged)."""
    etype = str(evt_type or "").strip().lower()
    data = evt.get("data") if isinstance(evt.get("data"), dict) else {}
    if etype in ("session.idle", "session.completed", "session.done", "session.execution.succeeded"):
        return "completed"
    if etype in ("session.error", "session.failed", "session.execution.failed"):
        return "failed"
    if etype in ("session.interrupted", "session.aborted", "session.execution.interrupted", "session.execution.aborted"):
        return "interrupted"
    if etype == "session.status":
        raw_st = data.get("status")
        stype = str(raw_st.get("type") if isinstance(raw_st, dict) else raw_st or "").strip().lower()
        if stype in ("idle", "completed", "done"):
            return "completed"
        if stype in ("error", "failed"):
            return "failed"
        if stype in ("busy", "running", "streaming"):
            return "running"
    if etype.startswith(("session.message", "session.tool", "session.execution.started", "message.")):
        return "running"
    return ""


def _is_noisy_upstream_event(evt_type: str) -> bool:
    """Drop high-frequency token/HUD delta events so subscriber queues never overflow."""
    etype = str(evt_type or "").strip().lower()
    if not etype or etype == "server.connected":
        return True
    if etype.endswith(".delta") or etype.startswith("rpc."):
        return True
    if etype in (
        "session.usage.updated",
        "session.tool.progress",
        "experimental.job.updated",
        "session.step.first-token",
        "session.step.streamed",
        "session.reasoning.started",
        "session.reasoning.ended",
        "session.tool.input.started",
        "session.tool.input.ended",
    ):
        return True
    return False


class _Subscriber:
    def __init__(self, *, product_id: str = "", run_id: str = "") -> None:
        self.product_id = product_id.strip().lower()
        self.run_id = run_id.strip()
        self.queue: queue.Queue[dict[str, Any]] = queue.Queue(maxsize=64)

    def matches(self, payload: dict[str, Any]) -> bool:
        if self.run_id and payload.get("run_id") and payload.get("run_id") != self.run_id:
            return False
        if self.product_id and payload.get("product_id"):
            if str(payload.get("product_id") or "").strip().lower() != self.product_id:
                return False
        return True

    def push(self, payload: dict[str, Any]) -> None:
        if not self.matches(payload):
            return
        try:
            self.queue.put_nowait(payload)
        except queue.Full:
            try:
                self.queue.get_nowait()
            except queue.Empty:
                pass
            try:
                self.queue.put_nowait(payload)
            except queue.Full:
                pass


class OpenCodeEventRelay:
    """Single upstream SSE consumer + multi-client Studio SSE broadcaster."""

    def __init__(
        self,
        client: OpenCodeClient,
        run_store: AgentRunStore,
        *,  
        directory: str = "",
        on_run_terminal: Callable[[AgentRunRecord], None] | None = None,
        auto_start: bool = True,
    ) -> None:
        self._client = client
        self._run_store = run_store
        self._directory = directory
        self._on_run_terminal = on_run_terminal
        self._lock = threading.Lock()
        self._subscribers: set[_Subscriber] = set()
        self._stop_event = threading.Event()
        self._upstream_connected = False
        self._thread: threading.Thread | None = None
        if auto_start:
            self.start()

    @property
    def upstream_connected(self) -> bool:
        return self._upstream_connected

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run_loop,
            name="opencode-sse-relay",
            daemon=True,
        )
        self._thread.start()

    def close(self) -> None:
        self._stop_event.set()
        self._upstream_connected = False
        self.publish("relay.closed", {})
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=1.5)

    def subscribe(self, *, product_id: str = "", run_id: str = "") -> _Subscriber:
        sub = _Subscriber(product_id=product_id, run_id=run_id)
        with self._lock:
            self._subscribers.add(sub)
        return sub

    def unsubscribe(self, sub: _Subscriber) -> None:
        with self._lock:
            self._subscribers.discard(sub)

    def publish(self, event_type: str, data: dict[str, Any]) -> None:
        envelope = {
            "type": event_type,
            "ts": time.time(),
            **data,
        }
        with self._lock:
            subs = list(self._subscribers)
        for sub in subs:
            sub.push(envelope)

    def notify_run_event(self, event_type: str, record: AgentRunRecord, *, extra: dict[str, Any] | None = None) -> None:
        payload: dict[str, Any] = {
            "run_id": record.run_id,
            "product_id": record.product_id,
            "brief_id": record.brief_id,
            "agent_id": record.agent,
            "status": record.status,
            "opencode_session_id": record.opencode_session_id,
        }
        if extra:
            payload.update(extra)
        self.publish(event_type, payload)

    def handle_upstream_event(self, evt: dict[str, Any]) -> None:
        """Process a single parsed OpenCode V2 SSE JSON event."""
        evt_type = str(evt.get("type") or "").strip()
        if _is_noisy_upstream_event(evt_type):
            return
        session_id = _extract_session_id(evt)
        if not session_id:
            return
        record = self._run_store.find_by_session_id(session_id)
        if record is None:
            return

        status_hint = _classify_event_status(evt_type, evt)
        prev_status = record.status
        updated = record
        if status_hint and status_hint != record.status:
            try:
                # Atomic transition: terminal states are absorbing and a stale event cannot
                # clobber a concurrent GET/relay write.
                transitioned = self._run_store.transition_run(record.run_id, status_hint)
                if transitioned is not None:
                    updated = transitioned
            except Exception:
                updated = record

        is_terminal = updated.status in ("completed", "failed", "interrupted")
        if is_terminal and prev_status != updated.status and self._on_run_terminal is not None:
            try:
                self._on_run_terminal(updated)
            except Exception:
                pass

        studio_event = "agent.run.completed" if is_terminal else "agent.run.updated"
        self.notify_run_event(studio_event, updated, extra={"upstream_type": evt_type})
        if is_terminal and updated.product_id and not updated.read_only:
            self.publish(
                "product.updated",
                {
                    "product_id": updated.product_id,
                    "run_id": updated.run_id,
                    "brief_id": updated.brief_id,
                    "reason": f"agent_{updated.status}",
                },
            )

    def _run_loop(self) -> None:
        backoff = 1.5
        while not self._stop_event.is_set():
            try:
                if not self._client.resolve_url():
                    self._upstream_connected = False
                    self._stop_event.wait(min(backoff, 10.0))
                    backoff = min(backoff * 1.5, 10.0)
                    continue
                for evt in self._client.iter_events(self._directory, stop_event=self._stop_event):
                    if not self._upstream_connected:
                        self._upstream_connected = True
                        backoff = 1.5
                    self.handle_upstream_event(evt)
            except Exception:
                self._upstream_connected = False
            if not self._stop_event.is_set():
                self._stop_event.wait(backoff)
                backoff = min(backoff * 1.5, 10.0)
