"""Authentication-related API routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from .auth import get_current_user, get_user_role

router = APIRouter(prefix="/auth", tags=["authentication"])


@router.get("/me")
def get_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Return the signed-in user's identity and application role."""
    return {
        "authenticated": True,
        "user_id": user.get("sub"),
        "username": user.get("username"),
        "email": user.get("email"),
        "groups": user.get("cognito:groups", []),
        "role": get_user_role(user),
    }
