from flask_jwt_extended import create_access_token

from backend.extensions import db
from backend.models import Patient, User
from backend.services.cache_service import is_user_blacklisted
from backend.utils.serializers import serialize_user
from backend.utils.validation import ValidationError, clean_string, parse_int, require_fields, validate_email


def authenticate_user(username, password, role):
    username = clean_string(username, "username")
    password = clean_string(password, "password")
    user = User.query.filter_by(username=username, role=role).first()
    if user is None or not user.check_password(password):
        raise ValidationError("Invalid credentials.")
                                                                  
    if not user.is_active:
        raise ValidationError("This account has been deactivated by the admin.")
    if is_user_blacklisted(user.id):
        raise ValidationError("This account has been blacklisted by the admin.")
    return user


def build_login_payload(user):
    token = create_access_token(
        identity=str(user.id),
        additional_claims={"role": user.role, "username": user.username},
    )
    return {
        "access_token": token,
        "user": serialize_user(user),
    }


def register_patient(payload):
    require_fields(payload, ["username", "password", "name", "age", "contact"])

    username = clean_string(payload["username"], "username")
    password = clean_string(payload["password"], "password")
    name = clean_string(payload["name"], "name")
    age = parse_int(payload["age"], "age", minimum=0)
    contact = clean_string(payload["contact"], "contact")
                                                                                            
    email = _resolve_user_email(username, payload.get("email"))

    if User.query.filter_by(username=username).first():
        raise ValidationError("Username is already taken.")
    if User.query.filter_by(email=email).first():
        raise ValidationError("Email is already taken.")

    user = User(username=username, email=email, role="patient")
    user.set_password(password)
    patient = Patient(user=user, name=name, age=age, contact=contact)

    db.session.add(user)
    db.session.add(patient)
    db.session.commit()
    return user


def get_authenticated_user(user_id):
    user = db.session.get(User, user_id)
    if user is None:
        raise ValidationError("User account no longer exists.")
                                                                   
    if not user.is_active:
        raise ValidationError("This account has been deactivated by the admin.")
    if is_user_blacklisted(user.id):
        raise ValidationError("This account has been blacklisted by the admin.")
    return user


def _resolve_user_email(username, email):
    if email not in (None, ""):
        return validate_email(email, "email")
    return f"{username}@gmail.com"
