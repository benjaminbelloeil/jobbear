from fastapi import APIRouter, HTTPException, status

from app.config import settings
from app.schemas.auth import LoginRequest, TokenResponse
from app.services.auth import authenticate, create_access_token

router = APIRouter(prefix="/auth", tags=["auth"])

INVALID_CREDENTIALS = "Incorrect email or password"


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest) -> TokenResponse:
    """Exchange the admin email + password for a JWT.

    - The email must match `settings.admin_email` and the password must verify against
      `settings.admin_password_hash` (pwdlib, argon2). An empty or invalid hash never matches.
    - On success, return a JWT signed with `settings.jwt_secret` whose `sub` is the admin
      email and whose `exp` is now + `settings.jwt_expire_minutes`.
    - On failure, return 401 with the same message whether the email or the password was
      wrong, so the response never confirms which email is the account.

    Request format: JSON (`{"email": ..., "password": ...}`), not OAuth2 form data. The
    frontend sends JSON like every other endpoint, and `LoginRequest` validates the body
    (bad or missing fields give 422). Trade-off: the **Authorize** button in `/docs` sends
    form data, so it won't work here; get a token with curl or the frontend instead.
    """
    if not authenticate(payload.email, payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=INVALID_CREDENTIALS,
            headers={"WWW-Authenticate": "Bearer"},
        )
    return TokenResponse(access_token=create_access_token(str(settings.admin_email)))
