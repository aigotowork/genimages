"""OpenCode V2 Client, Task Prompt Compiler, and Agent Run Store (T-92 · ADR-025)."""

from .opencode_client import PROJECT_AGENT_IDS, OpenCodeClient, OpenCodeError
from .prompt_compiler import TASK_KIND_TO_AGENT, TaskPromptCompiler
from .run_store import AgentRunRecord, AgentRunStore

__all__ = [
    "AgentRunRecord",
    "AgentRunStore",
    "OpenCodeClient",
    "OpenCodeError",
    "PROJECT_AGENT_IDS",
    "TASK_KIND_TO_AGENT",
    "TaskPromptCompiler",
]
