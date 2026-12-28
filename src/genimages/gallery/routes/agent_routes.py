"""OpenCode V2 Agent Bridge REST routes (`/api/agent/*`, T-92 · ADR-025)."""

from __future__ import annotations

from datetime import datetime, timezone
from http import HTTPStatus
import json
from pathlib import Path
import queue
from typing import Any
from urllib.parse import unquote

from ...agent_bridge import (
    PROJECT_AGENT_IDS,
    TASK_KIND_TO_AGENT,
    AgentRunRecord,
    AgentRunStore,
    OpenCodeClient,
    OpenCodeError,
    TaskPromptCompiler,
)
from ...contracts.product_project import RevisionConflictError
from ...suite.product_service import ProductService


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_ts(raw: Any) -> float:
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val / 1000.0 if val > 1e12 else val
    text = str(raw or "").strip()
    if not text:
        return 0.0
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return 0.0


def _client(ctx: Any) -> OpenCodeClient:
    client = getattr(ctx, "opencode_client", None)
    if client is not None:
        return client
    return OpenCodeClient()


def _run_store(ctx: Any) -> AgentRunStore:
    rstore = getattr(ctx, "agent_run_store", None)
    if rstore is not None:
        return rstore
    return AgentRunStore(ctx.store.root_dir)


def _svc(ctx: Any) -> ProductService:
    svc = getattr(ctx, "product_service", None)
    if svc is not None:
        return svc
    return ProductService(
        ctx.product_store,
        ctx.store,
        ctx.design_store,
        ctx.reference_store,
        ctx.catalog_store,
    )


def _default_directory(ctx: Any, override: str = "") -> str:
    clean = str(override or "").strip()
    if clean:
        return clean
    proj_dir = str(getattr(ctx, "project_dir", "") or "").strip()
    if proj_dir:
        return proj_dir
    root = Path(ctx.store.root_dir).resolve()
    if (root.parent / "pyproject.toml").is_file():
        return str(root.parent)
    return str(Path.cwd())


def _extract_message_summary(raw_msg: dict[str, Any]) -> dict[str, Any]:
    """Extract clean role, text, and tool call summaries from an OpenCode V2 (or legacy) message."""
    info = raw_msg.get("info") if isinstance(raw_msg.get("info"), dict) else raw_msg
    msg_id = str(info.get("id") or raw_msg.get("id") or "").strip()
    role = str(info.get("role") or raw_msg.get("role") or raw_msg.get("type") or "assistant").strip().lower()
    time_obj = raw_msg.get("time") if isinstance(raw_msg.get("time"), dict) else {}
    created_at = str(
        info.get("createdAt")
        or info.get("created_at")
        or raw_msg.get("created_at")
        or time_obj.get("created")
        or ""
    ).strip()
    finish = str(info.get("finish") or raw_msg.get("finish") or "").strip().lower()
    error_val = info.get("error") or raw_msg.get("error")

    blocks = raw_msg.get("parts") if isinstance(raw_msg.get("parts"), list) else raw_msg.get("content")
    text_chunks: list[str] = []
    tools: list[dict[str, Any]] = []

    if isinstance(blocks, list):
        for part in blocks:
            if not isinstance(part, dict):
                continue
            ptype = str(part.get("type") or "").strip().lower()
            if ptype == "text":
                t = str(part.get("text") or "").strip()
                if t:
                    text_chunks.append(t)
            elif ptype in ("tool", "tool-invocation", "tool_use", "tool-call"):
                state = part.get("state") if isinstance(part.get("state"), dict) else {}
                meta = part.get("metadata") if isinstance(part.get("metadata"), dict) else {}
                tools.append(
                    {
                        "name": str(part.get("tool") or part.get("name") or "tool").strip(),
                        "status": str(state.get("status") or part.get("status") or "").strip(),
                        "title": str(state.get("title") or meta.get("name") or part.get("title") or "").strip(),
                    }
                )
    else:
        direct_text = str(raw_msg.get("text") or (raw_msg.get("content") if isinstance(raw_msg.get("content"), str) else "") or "").strip()
        if direct_text:
            text_chunks.append(direct_text)

    return {
        "id": msg_id,
        "role": role,
        "text": "\n".join(text_chunks).strip(),
        "tools": tools,
        "finish": finish,
        "has_error": bool(error_val),
        "created_at": created_at,
    }


def _derive_run_status(
    current_status: str,
    session_data: dict[str, Any] | None,
    summaries: list[dict[str, Any]],
    turn_started_at: str = "",
) -> str:
    # Terminal states are absorbing: only an explicit resume (POST /reply) may leave them.
    if current_status in ("completed", "failed", "interrupted"):
        return current_status
    # On a resumed turn, only messages produced after the turn boundary may decide the status;
    # otherwise the previous assistant reply would immediately flip the fresh turn to completed.
    if turn_started_at:
        cutoff = _parse_ts(turn_started_at)
        if cutoff > 0 and any(_parse_ts(m.get("created_at")) > 0 for m in summaries):
            fresh = [m for m in summaries if _parse_ts(m.get("created_at")) >= cutoff - 1.0]
            if not fresh:
                return current_status
            summaries = fresh
    # Check explicit terminal/idle markers in message stream first (OpenCode V2 emits an `idle` item).
    if summaries and summaries[-1].get("role") == "idle":
        return "completed" if any(m["role"] == "assistant" and m["text"] for m in summaries) else "idle"

    assistant_msgs = [m for m in summaries if m["role"] == "assistant"]
    if assistant_msgs:
        last = assistant_msgs[-1]
        if last.get("has_error"):
            return "failed"
        if last.get("finish") in ("stop", "end_turn", "completed", "length"):
            return "completed"
        if last.get("finish") in ("tool-calls", "tool_calls"):
            return "running"

    if isinstance(session_data, dict):
        sess = session_data.get("data") if isinstance(session_data.get("data"), dict) else session_data
        raw_st = sess.get("status")
        if isinstance(raw_st, dict):
            stype = str(raw_st.get("type") or "").strip().lower()
        else:
            stype = str(raw_st or "").strip().lower()
        if stype in ("busy", "running", "streaming"):
            return "running"
        if stype in ("error", "failed"):
            return "failed"
        if stype in ("idle", "completed", "done"):
            return "completed" if any(m["role"] == "assistant" and m["text"] for m in summaries) else "idle"

    if assistant_msgs:
        last = assistant_msgs[-1]
        if last.get("text") and not any(t.get("status") in ("running", "pending") for t in last.get("tools") or []):
            return "idle"
    return current_status


def handle_get(handler: Any, ctx: Any, path: str, query: dict[str, list[str]]) -> bool:
    if path == "/api/agent/status":
        directory = _default_directory(ctx, (query.get("directory", [""])[0] or ""))
        handler._send_json(_client(ctx).status(directory))
        return True

    if path == "/api/agent/agents":
        directory = _default_directory(ctx, (query.get("directory", [""])[0] or ""))
        client = _client(ctx)
        try:
            agents = client.list_agents(directory)
            handler._send_json({"connected": True, "total": len(agents), "agents": agents, "error": ""})
        except OpenCodeError as exc:
            handler._send_json({"connected": False, "total": 0, "agents": [], "error": str(exc)})
        return True

    if path == "/api/agent/events":
        relay = getattr(ctx, "agent_event_relay", None)
        product_id = (query.get("product_id", [""])[0] or "").strip()
        run_id = (query.get("run_id", [""])[0] or "").strip()
        handler.send_response(HTTPStatus.OK)
        handler.send_header("Content-Type", "text/event-stream; charset=utf-8")
        handler.send_header("Cache-Control", "no-cache, no-transform")
        handler.send_header("Connection", "keep-alive")
        handler.send_header("X-Accel-Buffering", "no")
        handler.end_headers()
        init_payload = json.dumps(
            {
                "type": "studio.connected",
                "upstream_connected": bool(relay.upstream_connected) if relay is not None else False,
                "product_id": product_id,
                "run_id": run_id,
            },
            ensure_ascii=False,
        )
        handler.wfile.write(f"event: studio.connected\ndata: {init_payload}\n\n".encode("utf-8"))
        handler.wfile.flush()
        if relay is None:
            return True
        sub = relay.subscribe(product_id=product_id, run_id=run_id)
        try:
            while True:
                try:
                    evt = sub.queue.get(timeout=20.0)
                except queue.Empty:
                    handler.wfile.write(b": heartbeat\n\n")
                    handler.wfile.flush()
                    continue
                if evt.get("type") == "relay.closed":
                    break
                etype = str(evt.get("type") or "message")
                body = json.dumps(evt, ensure_ascii=False)
                handler.wfile.write(f"event: {etype}\ndata: {body}\n\n".encode("utf-8"))
                handler.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            handler.close_connection = True
        finally:
            relay.unsubscribe(sub)
        return True

    if path == "/api/agent/runs":
        product_id = (query.get("product_id", [""])[0] or "").strip()
        screen_id = (query.get("screen_id", [""])[0] or "").strip()
        limit = int((query.get("limit", ["50"])[0] or "50").strip())
        runs = _run_store(ctx).list_runs(product_id=product_id, limit=limit)
        if screen_id:
            target_focus = f"screen:{screen_id}"
            runs = [r for r in runs if not r.focus or r.focus == target_focus]
        handler._send_json({"total": len(runs), "runs": [r.to_dict() for r in runs]})
        return True

    if path.startswith("/api/agent/runs/"):
        rest = path[len("/api/agent/runs/") :].strip("/")
        if not rest or "/" in rest:
            return False
        run_id = unquote(rest)
        rstore = _run_store(ctx)
        record = rstore.get_run(run_id)
        if record is None:
            raise FileNotFoundError(f"未找到 Agent 运行记录：{run_id}")

        messages: list[dict[str, Any]] = []
        live_synced = False
        sync_error = ""
        if record.opencode_session_id:
            client = _client(ctx)
            directory = _default_directory(ctx, record.directory)
            try:
                raw_messages = client.get_messages(record.opencode_session_id, directory, limit=30)
                messages = [_extract_message_summary(m) for m in raw_messages]
                # OpenCode V2 returns newest-first; sort chronologically so latest_reply is the final turn.
                if len(messages) >= 2 and messages[0].get("created_at") and messages[-1].get("created_at"):
                    if str(messages[0]["created_at"]) > str(messages[-1]["created_at"]):
                        messages.reverse()
                session_data: dict[str, Any] | None = None
                try:
                    session_data = client.get_session(record.opencode_session_id, directory)
                except OpenCodeError:
                    session_data = None
                assistant_texts = [m["text"] for m in messages if m["role"] == "assistant" and m["text"]]
                latest_reply = assistant_texts[-1] if assistant_texts else ""
                new_status = _derive_run_status(
                    record.status, session_data, messages, record.turn_started_at
                )
                extra_fields: dict[str, Any] = {}
                if (
                    new_status in ("completed", "failed", "interrupted")
                    and record.status not in ("completed", "failed", "interrupted")
                ):
                    try:
                        current_rev = _svc(ctx).get_project(record.product_id).rev if record.product_id else None
                        if current_rev is not None:
                            extra_fields["rev_after"] = current_rev
                            if (
                                record.read_only
                                and record.rev_before is not None
                                and current_rev != record.rev_before
                            ):
                                extra_fields["read_only_violation"] = True
                    except Exception:
                        pass
                if latest_reply != record.latest_reply or new_status != record.status or extra_fields:
                    prev_status = record.status
                    record = rstore.update_run(
                        record.run_id,
                        latest_reply=latest_reply,
                        status=new_status,
                        **extra_fields,
                    )
                    relay = getattr(ctx, "agent_event_relay", None)
                    if record.read_only_violation and prev_status not in ("completed", "failed", "interrupted"):
                        if relay is not None:
                            relay.publish(
                                "agent.read_only.violation",
                                {
                                    "product_id": record.product_id,
                                    "run_id": record.run_id,
                                    "rev_before": record.rev_before,
                                    "rev_after": record.rev_after,
                                },
                            )
                    if new_status in ("completed", "failed", "interrupted") and prev_status != new_status:
                        if record.owns_brief:
                            try:
                                _svc(ctx).reconcile_brief_for_agent_run(
                                    record.product_id,
                                    record.brief_id,
                                    run_id=record.run_id,
                                    run_status=new_status,
                                    expected_rev=record.expected_rev,
                                )
                            except Exception:
                                pass
                        if relay is not None:
                            relay.notify_run_event("agent.run.completed", record)
                            if record.product_id and not record.read_only:
                                relay.publish(
                                    "product.updated",
                                    {
                                        "product_id": record.product_id,
                                        "run_id": record.run_id,
                                        "brief_id": record.brief_id,
                                        "reason": f"agent_{new_status}",
                                    },
                                )
                live_synced = True
            except OpenCodeError as exc:
                sync_error = str(exc)

        payload = record.to_dict()
        payload["messages"] = messages
        payload["live_synced"] = live_synced
        if sync_error:
            payload["sync_error"] = sync_error
        handler._send_json(payload)
        return True

    return False


def handle_post(handler: Any, ctx: Any, path: str, body: dict[str, Any]) -> bool:
    if path == "/api/agent/dispatch":
        product_id = str(body.get("product_id") or "").strip()
        if not product_id:
            raise ValueError("product_id 不能为空")
        task_kind = str(body.get("task_kind") or "shape-product").strip().lower()
        screen_id = str(body.get("screen_id") or "").strip()
        focus = str(body.get("focus") or (f"screen:{screen_id}" if screen_id else "")).strip()
        brief_id = str(body.get("brief_id") or "").strip()
        user_note = str(body.get("note") or body.get("user_note") or "").strip()
        agent_override = str(body.get("agent_id") or body.get("agent") or "").strip()
        directory = _default_directory(ctx, str(body.get("directory") or ""))

        if task_kind not in TASK_KIND_TO_AGENT:
            raise ValueError(
                f"未知任务类型：{task_kind}（支持：{', '.join(sorted(TASK_KIND_TO_AGENT))}）"
            )
        allowed_agents = set(TASK_KIND_TO_AGENT.values()) | set(PROJECT_AGENT_IDS)
        if agent_override and agent_override not in allowed_agents:
            raise ValueError(f"未知 Agent：{agent_override}（支持：{', '.join(sorted(allowed_agents))}）")

        raw_read_only = body.get("read_only")
        read_only = (
            AgentRunRecord.requests_read_only(user_note) if raw_read_only is None else bool(raw_read_only)
        )
        if read_only and task_kind != "review-audit":
            raise ValueError("只读运行（read_only=true）仅支持 review-audit 审查任务；需要写入请显式关闭 read_only")

        svc = _svc(ctx)
        rstore = _run_store(ctx)
        project = svc.get_project(product_id)

        if brief_id and not read_only:
            active = rstore.list_active_for_brief(brief_id)
            if active:
                raise RevisionConflictError(
                    expected_rev=int(active[0].expected_rev or 0),
                    current_rev=project.rev,
                    target=f"brief:{brief_id} 已被运行 {active[0].run_id} 占用",
                )

        # 1) Persist the run before any brief mutation or OpenCode call so early events and
        #    failures are observable and a failed dispatch can be rolled back cleanly.
        pre_run = AgentRunRecord(
            product_id=product_id,
            task_kind=task_kind,
            agent=agent_override,
            focus=focus,
            brief_id=brief_id,
            user_note=user_note,
            directory=directory,
            status="starting",
            read_only=read_only,
            rev_before=project.rev,
        )
        rstore.upsert_run(pre_run)

        previous_brief: dict[str, Any] | None = None
        try:
            # 2) Claim the brief (only for write-owning runs) before compiling the prompt so the
            #    injected expected_rev reflects the post-transition revision.
            if pre_run.owns_brief and brief_id:
                proj = svc.get_project(product_id)
                brief = proj.get_brief(brief_id)
                if brief is not None:
                    previous_brief = {"status": brief.status, "provenance": brief.provenance.to_dict()}
                    prov = brief.provenance.to_dict()
                    prov["agent_run_id"] = pre_run.run_id
                    svc.patch_brief(
                        product_id,
                        brief.brief_id,
                        {"status": "in_progress", "provenance": prov},
                    )

            compiler = TaskPromptCompiler()
            compiled = compiler.compile(
                svc,
                product_id,
                task_kind=task_kind,
                focus=focus,
                brief_id=brief_id,
                user_note=user_note,
                agent=agent_override,
                read_only=read_only,
            )

            client = _client(ctx)
            session = client.create_session(directory, title=compiled["title"], agent=compiled["agent"])
            sess_inner = session.get("data") if isinstance(session.get("data"), dict) else session
            session_id = str(
                sess_inner.get("id") or sess_inner.get("sessionID") or sess_inner.get("session_id") or ""
            ).strip()
            if not session_id:
                raise OpenCodeError("OpenCode create_session 未返回有效的 session id")

            started = rstore.update_run(
                pre_run.run_id,
                task_kind=compiled["task_kind"],
                agent=compiled["agent"],
                focus=compiled["focus"],
                brief_id=compiled["brief_id"],
                title=compiled["title"],
                prompt=compiled["prompt"],
                opencode_session_id=session_id,
                status="running",
                expected_rev=compiled["expected_rev"],
                rev_before=(
                    compiled["expected_rev"] if compiled.get("expected_rev") is not None else project.rev
                ),
                turn_started_at=_now_iso(),
                force_status=True,
            )
            client.prompt_session(session_id, compiled["prompt"], directory)
            relay = getattr(ctx, "agent_event_relay", None)
            if relay is not None:
                relay.notify_run_event("agent.run.started", started)

            handler._send_json(started.to_dict(), HTTPStatus.CREATED)
            return True
        except Exception as exc:
            try:
                rstore.update_run(pre_run.run_id, status="failed", error=str(exc)[:500], force_status=True)
            except Exception:
                pass
            if previous_brief is not None:
                try:
                    svc.patch_brief(
                        product_id,
                        brief_id,
                        {"status": previous_brief["status"], "provenance": previous_brief["provenance"]},
                    )
                except Exception:
                    pass
            raise

    if path.startswith("/api/agent/runs/") and path.endswith("/reply"):
        inner = path[len("/api/agent/runs/") : -len("/reply")].strip("/")
        if not inner or "/" in inner:
            return False
        run_id = unquote(inner)
        text = str(body.get("text") or body.get("message") or "").strip()
        if not text:
            raise ValueError("回复内容 text 不能为空")
        rstore = _run_store(ctx)
        record = rstore.get_run(run_id)
        if record is None:
            raise FileNotFoundError(f"未找到 Agent 运行记录：{run_id}")
        if not record.opencode_session_id:
            raise ValueError(f"Agent 运行记录 {run_id} 缺少 opencode_session_id")
        directory = _default_directory(ctx, record.directory)
        _client(ctx).prompt_session(record.opencode_session_id, text, directory)
        updated = rstore.update_run(
            run_id,
            status="running",
            turn_started_at=_now_iso(),
            force_status=True,
        )
        handler._send_json(updated.to_dict())
        return True

    if path.startswith("/api/agent/runs/") and path.endswith("/interrupt"):
        inner = path[len("/api/agent/runs/") : -len("/interrupt")].strip("/")
        if not inner or "/" in inner:
            return False
        run_id = unquote(inner)
        rstore = _run_store(ctx)
        record = rstore.get_run(run_id)
        if record is None:
            raise FileNotFoundError(f"未找到 Agent 运行记录：{run_id}")
        if not record.opencode_session_id:
            raise ValueError(f"Agent 运行记录 {run_id} 缺少 opencode_session_id")
        directory = _default_directory(ctx, record.directory)
        _client(ctx).interrupt_session(record.opencode_session_id, directory)
        updated = rstore.update_run(run_id, status="interrupted", force_status=True)
        if updated.owns_brief:
            try:
                _svc(ctx).reconcile_brief_for_agent_run(
                    updated.product_id,
                    updated.brief_id,
                    run_id=updated.run_id,
                    run_status="interrupted",
                    expected_rev=updated.expected_rev,
                )
            except Exception:
                pass
        relay = getattr(ctx, "agent_event_relay", None)
        if relay is not None:
            relay.notify_run_event("agent.run.completed", updated)
            if updated.product_id and not updated.read_only:
                relay.publish(
                    "product.updated",
                    {
                        "product_id": updated.product_id,
                        "run_id": updated.run_id,
                        "brief_id": updated.brief_id,
                        "reason": "agent_interrupted",
                    },
                )
        handler._send_json(updated.to_dict())
        return True

    return False
