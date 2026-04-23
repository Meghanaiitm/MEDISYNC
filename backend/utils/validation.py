from datetime import date, datetime, time, timedelta


class ValidationError(ValueError):
    pass


def require_fields(payload, fields):
    missing = [field for field in fields if payload.get(field) in (None, "", [])]
    if missing:
        raise ValidationError(f"Missing required fields: {', '.join(missing)}.")


def clean_string(value, field_name):
    if value is None:
        raise ValidationError(f"{field_name} is required.")
    cleaned = str(value).strip()
    if not cleaned:
        raise ValidationError(f"{field_name} is required.")
    return cleaned


def validate_email(value, field_name="email"):
    cleaned = clean_string(value, field_name)
    if "@" not in cleaned:
        raise ValidationError(f"{field_name} must contain @.")
    return cleaned.lower()


def parse_date(value, field_name="date"):
    if isinstance(value, date):
        return value
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").date()
    except (TypeError, ValueError):
        raise ValidationError(f"{field_name} must be in YYYY-MM-DD format.")


def parse_time(value, field_name="time"):
    if isinstance(value, time):
        return value
    try:
        return datetime.strptime(str(value), "%H:%M").time()
    except (TypeError, ValueError):
        raise ValidationError(f"{field_name} must be in HH:MM format.")


def parse_int(value, field_name, minimum=None):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise ValidationError(f"{field_name} must be a whole number.")
    if minimum is not None and parsed < minimum:
        raise ValidationError(f"{field_name} must be at least {minimum}.")
    return parsed


def parse_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "1", "yes"}:
            return True
        if lowered in {"false", "0", "no"}:
            return False
    return bool(value)


def ensure_future_appointment(date_value, time_value, end_time_value=None):
    appointment_start = datetime.combine(date_value, time_value)
                                                                                               
    if appointment_start <= datetime.now():
        raise ValidationError("Appointments must be scheduled in the future.")


def ensure_next_seven_days(date_value):
    today = date.today()
    latest = today + timedelta(days=6)
    if date_value < today or date_value > latest:
        raise ValidationError("Availability can only be updated for the next 7 days.")


def validate_status_transition(current_status, next_status):
    transitions = {
        "Booked": {"Completed", "Cancelled"},
        "Completed": set(),
        "Cancelled": set(),
    }
    allowed = transitions.get(current_status, set())
    if next_status not in allowed:
        raise ValidationError(f"Cannot change appointment status from {current_status} to {next_status}.")
