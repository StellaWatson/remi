"""Task CRUD, completion, snooze, and timezone-aware filter endpoints under /api/v1/tasks."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.assistant.rules import subject_category
from app.db import get_db
from app.deps import get_current_user
from app.models import Task, TaskStatus, User
from app.schemas import TaskCreate, TaskOut, TaskSnoozeRequest, TaskUpdate

router = APIRouter(prefix="/tasks", tags=["Tasks"])

TaskFilter = Literal["all", "today", "upcoming", "overdue", "done"]
_ACTIVE_STATUSES = (TaskStatus.PENDING.value, TaskStatus.SNOOZED.value)


def _get_task_or_404(db: Session, task_id: uuid.UUID, user_id: uuid.UUID) -> Task:
    """Fetch a task owned by `user_id` or raise 404 without leaking existence."""
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == user_id))
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found",
        )
    return task


def _set_completion(task: Task, new_status: str) -> None:
    """Change status and keep ``completed_at_utc`` in step with it."""
    if new_status == TaskStatus.DONE.value:
        if task.status != TaskStatus.DONE.value or task.completed_at_utc is None:
            task.completed_at_utc = datetime.now(UTC)
    else:
        task.completed_at_utc = None
    task.status = new_status


def _local_day_utc_bounds(now_utc: datetime, user_timezone: str) -> tuple[datetime, datetime]:
    """Compute [local_midnight, next_local_midnight) converted to UTC."""
    tz = ZoneInfo(user_timezone)
    local_now = now_utc.astimezone(tz)
    local_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    local_end = local_start + timedelta(days=1)
    return local_start.astimezone(UTC), local_end.astimezone(UTC)


def _apply_filter(
    stmt: Select[tuple[Task]],
    filter_name: TaskFilter,
    now_utc: datetime,
    user_timezone: str,
) -> Select[tuple[Task]]:
    """Apply list filter criteria against UTC timestamps."""
    if filter_name == "today":
        day_start_utc, day_end_utc = _local_day_utc_bounds(now_utc, user_timezone)
        return stmt.where(
            Task.status.in_(_ACTIVE_STATUSES),
            Task.due_at_utc.is_not(None),
            Task.due_at_utc >= day_start_utc,
            Task.due_at_utc < day_end_utc,
        )
    if filter_name == "upcoming":
        return stmt.where(
            Task.status.in_(_ACTIVE_STATUSES),
            Task.due_at_utc.is_not(None),
            Task.due_at_utc >= now_utc,
        )
    if filter_name == "overdue":
        return stmt.where(
            Task.status.in_(_ACTIVE_STATUSES),
            Task.due_at_utc.is_not(None),
            Task.due_at_utc < now_utc,
        )
    if filter_name == "done":
        return stmt.where(Task.status == TaskStatus.DONE.value)
    return stmt


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Task:
    """Create a new task owned by the authenticated user."""
    task = Task(
        user_id=current_user.id,
        title=payload.title,
        notes=payload.notes,
        due_at_utc=payload.due_at,
        repeat_rule=payload.repeat_rule,
        source=payload.source.value,
        original_utterance=payload.original_utterance,
        parse_confidence=payload.parse_confidence,
        category=payload.category or subject_category(payload.title),
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.get("", response_model=list[TaskOut])
def list_tasks(
    filter: TaskFilter = Query(default="all"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Task]:
    """List tasks for the authenticated user filtered by today, upcoming, overdue, or done."""
    now_utc = datetime.now(UTC)
    base_stmt = select(Task).where(Task.user_id == current_user.id)
    stmt = _apply_filter(base_stmt, filter, now_utc, current_user.timezone).order_by(
        Task.due_at_utc.asc().nulls_last(),
        Task.created_at.desc(),
    )
    return list(db.scalars(stmt).all())


@router.get("/{task_id}", response_model=TaskOut)
def get_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Task:
    """Retrieve a single task belonging to the authenticated user."""
    return _get_task_or_404(db, task_id, current_user.id)


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Task:
    """Partially update a task belonging to the authenticated user."""
    task = _get_task_or_404(db, task_id, current_user.id)
    updates = payload.model_dump(exclude_unset=True)

    if "due_at" in updates:
        task.due_at_utc = updates.pop("due_at")
    if "status" in updates and updates["status"] is not None:
        updates["status"] = updates["status"].value
        _set_completion(task, updates.pop("status"))

    for field_name, value in updates.items():
        setattr(task, field_name, value)

    db.commit()
    db.refresh(task)
    return task


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Delete a task belonging to the authenticated user."""
    task = _get_task_or_404(db, task_id, current_user.id)
    db.delete(task)
    db.commit()


@router.post("/{task_id}/complete", response_model=TaskOut)
def complete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Task:
    """Mark an owned task as completed."""
    task = _get_task_or_404(db, task_id, current_user.id)
    _set_completion(task, TaskStatus.DONE.value)
    db.commit()
    db.refresh(task)
    return task


@router.post("/{task_id}/snooze", response_model=TaskOut)
def snooze_task(
    task_id: uuid.UUID,
    payload: TaskSnoozeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Task:
    """Snooze an owned task by relative minutes from now or until a UTC timestamp."""
    task = _get_task_or_404(db, task_id, current_user.id)
    if payload.until is not None:
        new_due = payload.until
    else:
        assert payload.minutes is not None
        new_due = datetime.now(UTC) + timedelta(minutes=payload.minutes)

    task.due_at_utc = new_due
    _set_completion(task, TaskStatus.SNOOZED.value)
    db.commit()
    db.refresh(task)
    return task
