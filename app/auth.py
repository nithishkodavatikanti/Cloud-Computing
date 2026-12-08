"""AWS Cognito JWT verification and role-based access control.

The frontend must send a Cognito *access token* in the Authorization header:
    Authorization: Bearer <access-token>

Cognito group names in this repository are lowercase: ``admin`` and ``customer``.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from jwt.exceptions import InvalidTokenError, PyJWKClientConnectionError, PyJWKClientError

from .config import settings

_bearer_scheme = HTTPBearer(auto_error=False)


def _cognito_values() -> tuple[str, str, str]:
    """Configured Cognito values; ``replace...`` placeholders count as empty."""
    values = (settings.cognito_region, settings.cognito_user_pool_id, settings.cognito_app_client_id)
    region, user_pool_id, client_id = ("" if v.strip().lower().startswith("replace") else v.strip() for v in values)
    return region, user_pool_id, client_id


def _dev_user(token: str) -> dict[str, Any] | None:
    """Claims for a local demo token ``demo:<user-id>:<role>``, if that mode is on."""
    _, user_pool_id, client_id = _cognito_values()
    if not settings.dev_auth or settings.environment != "local" or user_pool_id or client_id:
        return None
    parts = token.split(":")
    if len(parts) != 3 or parts[0] != "demo" or not 0 < len(parts[1]) <= 64 or parts[2] not in {"admin", "customer"}:
        return None
    return {"sub": parts[1], "username": parts[1], "cognito:groups": [parts[2]]}


def _cognito_configuration() -> tuple[str, str, str]:
    region, user_pool_id, client_id = _cognito_values()
    if not region or not user_pool_id or not client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Cognito authentication is not configured on this server",
        )
    issuer = f"https://cognito-idp.{region}.amazonaws.com/{user_pool_id}"
    return issuer, f"{issuer}/.well-known/jwks.json", client_id


@lru_cache(maxsize=8)
def _jwks_client(jwks_url: str) -> PyJWKClient:
    """Reuse the JWKS client so signing keys are cached between requests."""
    return PyJWKClient(jwks_url, cache_keys=True, timeout=5)


def verify_cognito_access_token(token: str) -> dict[str, Any]:
    """Verify signature, issuer, expiry, token type and Cognito app client."""
    issuer, jwks_url, client_id = _cognito_configuration()
    try:
        signing_key = _jwks_client(jwks_url).get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=issuer,
            options={
                "verify_aud": False,  # Cognito access tokens use client_id, not aud.
                "require": ["exp", "iat", "iss", "sub", "token_use"],
            },
        )
    except PyJWKClientConnectionError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve Cognito signing keys",
        ) from exc
    except (InvalidTokenError, PyJWKClientError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    if claims.get("token_use") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A Cognito access token is required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if claims.get("client_id") != client_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token was issued to a different application",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return claims


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> dict[str, Any]:
    """Return verified Cognito claims for the request's bearer token."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _dev_user(credentials.credentials) or verify_cognito_access_token(credentials.credentials)


def _groups(user: dict[str, Any]) -> set[str]:
    raw_groups = user.get("cognito:groups", [])
    if not isinstance(raw_groups, list):
        return set()
    return {str(group).strip().lower() for group in raw_groups}


def get_user_role(user: dict[str, Any]) -> str:
    """Map Cognito group membership to this project's application role."""
    groups = _groups(user)
    if "admin" in groups:
        return "admin"
    if "customer" in groups:
        return "customer"
    return "unassigned"


def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Allow only users assigned to the Cognito ``admin`` group."""
    if get_user_role(user) != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return user


def require_customer_or_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Allow members of the Cognito ``customer`` or ``admin`` group.

    New sign-ups are put into ``customer`` by the Cognito post-confirmation
    Lambda (terraform/modules/auth). A token without either group is refused.
    """
    if get_user_role(user) not in {"customer", "admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Customer access required")
    return user
