from flask import Blueprint, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from backend.services.auth_service import (
    authenticate_user,
    build_login_payload,
    get_authenticated_user,
    register_patient,
)
from backend.utils.responses import success_response


auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _payload():
    return request.get_json(silent=True) or {}


                     
@auth_bp.post("/login")
def login():
    payload = _payload()

    username = payload.get("username")
    password = payload.get("password")

    for role in ["admin", "doctor", "patient"]:
        try:
            user = authenticate_user(username, password, role)
            return success_response(
                build_login_payload(user),
                message=f"{role.capitalize()} login successful.",
            )
        except Exception:
            continue

    return success_response(
        None,
        message="Invalid credentials.",
        status=401
    )


@auth_bp.post("/patient/register")
def patient_register():
    user = register_patient(_payload())
    return success_response(
        build_login_payload(user),
        message="Patient account created successfully.",
        status=201
    )


@auth_bp.get("/me")
@jwt_required()
def current_user():
    user = get_authenticated_user(int(get_jwt_identity()))
    return success_response(
        {"user": build_login_payload(user)["user"]},
        message="Authenticated user fetched."
    )