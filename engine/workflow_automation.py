import logging
from dataclasses import dataclass, field
from typing import Callable, Mapping

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class WorkflowEvent:
    event_type: str
    event_id: str
    payload: Mapping[str, object]


@dataclass(frozen=True)
class WorkflowDefinition:
    name: str
    trigger: str
    action: str
    filters: Mapping[str, object] = field(default_factory=dict)
    enabled: bool = True


@dataclass(frozen=True)
class WorkflowExecution:
    workflow_name: str
    succeeded: bool
    result: object | None = None
    error: str | None = None


ActionHandler = Callable[[WorkflowEvent], object]


class WorkflowEngine:
    """Stateless trigger/action dispatcher; persistence and deduplication belong to the event source."""

    def __init__(self) -> None:
        self._actions: dict[str, ActionHandler] = {}
        self._workflows: list[WorkflowDefinition] = []

    def register_action(self, name: str, handler: ActionHandler) -> None:
        if not name or name in self._actions:
            raise ValueError(f"Action name is empty or already registered: {name!r}")
        self._actions[name] = handler

    def register_workflow(self, workflow: WorkflowDefinition) -> None:
        if not workflow.name or any(
            existing.name == workflow.name for existing in self._workflows
        ):
            raise ValueError(f"Workflow name is empty or already registered: {workflow.name!r}")
        if workflow.action not in self._actions:
            raise ValueError(f"Workflow references an unknown action: {workflow.action!r}")
        self._workflows.append(workflow)

    def dispatch(self, event: WorkflowEvent) -> tuple[WorkflowExecution, ...]:
        executions = []
        for workflow in self._workflows:
            if not workflow.enabled or workflow.trigger != event.event_type:
                continue
            if any(event.payload.get(key) != value for key, value in workflow.filters.items()):
                continue

            try:
                result = self._actions[workflow.action](event)
            except Exception as exc:
                logger.error(
                    "Workflow %s failed for event %s (%s)",
                    workflow.name,
                    event.event_id,
                    type(exc).__name__,
                )
                executions.append(
                    WorkflowExecution(
                        workflow_name=workflow.name,
                        succeeded=False,
                        error=f"Action failed ({type(exc).__name__}).",
                    )
                )
            else:
                executions.append(
                    WorkflowExecution(
                        workflow_name=workflow.name,
                        succeeded=True,
                        result=result,
                    )
                )
        return tuple(executions)