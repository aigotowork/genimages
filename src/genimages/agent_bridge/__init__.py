"""OpenCode V2 Client, SSE Event Relay, Task Prompt Compiler, and Agent Run Store (T-92 · ADR-025)."""

from .event_relay import OpenCodeEventRelay
from .opencode_client import PROJECT_AGENT_IDS, OpenCodeClient, OpenCodeError
from .prompt_compiler import TASK_KIND_TO_AGENT, TaskPromptCompiler
from .run_store import AgentRunRecord, AgentRunStore

__all__ = [
    "AgentRunRecord",
    "AgentRunStore",
    "OpenCodeClient",
    "OpenCodeError",
    "OpenCodeEventRelay",
    "PROJECT_AGENT_IDS",
    "TASK_KIND_TO_AGENT",
    "TaskPromptCompiler",
]
