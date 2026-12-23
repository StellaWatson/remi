"""The signed-in user's own profile: read, edit, change password, delete the account."""

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import RefreshToken, User
from app.routers.auth import _issue_token_pair
from app.schemas import (
    AccountDeleteRequest,
    PasswordChangeRequest,
    ProfileUpdate,
    TokenPair,
    UserOut,
)
from app.security import hash_password, verify_password

logger = logging.getLogger("voicetodo.account")
router = APIRouter(prefix="/me", tags=["Profile"])


@router.get("", response_model=UserOut)
def read_profile(current_user: User = Depends(get_current_user)) -> UserOut:
    """Return the caller's profile."""
    return UserOut.model_validate(current_user)


@router.patch("", response_model=UserOut)
def update_profile(
    payload: ProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    """Update display name and/or timezone. Only fields present in the body change."""
    fields = payload.model_fields_set
    if "display_name" in fields:
        current_user.display_name = payload.display_name
    if "timezone" in fields:
        if payload.timezone is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Timezone cannot be empty",
            )
        current_user.timezone = payload.timezone
    if "birth_date" in fields:
        if payload.birth_date is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Birth date cannot be removed",
            )
        current_user.birth_date = payload.birth_date
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/password", response_model=TokenPair)
def change_password(
    payload: PasswordChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TokenPair:
    """Change the password, sign out every other session, and return fresh tokens for this one."""
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from the current one",
        )

    current_user.password_hash = hash_password(payload.new_password)
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == current_user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    tokens = _issue_token_pair(db, current_user.id)
    db.commit()
    return tokens


@router.post("/delete", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_account(
    payload: AccountDeleteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Permanently delete the account with all its tasks and sessions.

    Requires the password again. Tasks and refresh tokens are removed with the
    user (ORM cascade plus ON DELETE CASCADE), so nothing personal is left.
    """
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password is incorrect",
        )
    user_id = current_user.id
    db.delete(current_user)
    db.commit()
    logger.info("account_deleted user_id=%s", user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
