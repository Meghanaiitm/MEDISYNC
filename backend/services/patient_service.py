from datetime import date, datetime, timedelta
from pathlib import Path

from flask import current_app
from sqlalchemy.orm import joinedload

from backend.extensions import db
from backend.models import Appointment, Doctor, Patient, User
from backend.services.appointment_service import (
    auto_close_missed_appointments,
    book_appointment,
    cancel_patient_appointment,
    get_patient_history,
    get_patient_upcoming_appointments,
    reschedule_appointment,
)
from backend.services.cache_service import (
    delete,
    doctor_dashboard_cache_key,
    get,
    patient_dashboard_cache_key,
    patient_history_cache_key,
    set as cache_set,
)
from backend.services.catalog_service import get_departments, search_doctors
from backend.utils.email_service import send_email
from backend.utils.notifications import list_notifications, push_notification
from backend.utils.serializers import serialize_availability, serialize_patient
from backend.utils.validation import ValidationError, clean_string, parse_int, validate_email


def get_patient_by_user_id(user_id):
    patient = Patient.query.options(joinedload(Patient.user)).filter_by(user_id=user_id).first()
    if patient is None:
        raise ValidationError("Patient profile was not found.")
                                                                                    
    if patient.user and not patient.user.is_active:
        raise ValidationError("This patient account has been deactivated.")
    return patient


def get_dashboard(user_id):
    cache_key = patient_dashboard_cache_key(user_id)
    cached = get(cache_key)
    if cached is not None:
        print("CACHE HIT:", cache_key)
        return {**cached, "notifications": list_notifications(user_id)}
    print("DB HIT:", cache_key)
    patient = get_patient_by_user_id(user_id)
    auto_close_missed_appointments(patient_id=patient.id)
    data = {
        "profile": serialize_patient(patient),
        "upcoming_appointments": get_patient_upcoming_appointments(patient.id),
    }
    cache_set(cache_key, data)
    return {**data, "notifications": list_notifications(user_id)}


def list_departments():
    return get_departments()


def list_doctors(specialization=None, department_id=None):
    return search_doctors(specialization=specialization, department_id=department_id)


def get_doctor_availability(doctor_id):
                                                                               
    auto_close_missed_appointments(doctor_id=doctor_id)
    doctor = (
        Doctor.query.options(joinedload(Doctor.availabilities))
        .filter_by(id=doctor_id)
        .first()
    )
    if doctor is None:
        raise ValidationError("Doctor was not found.")

    start_date = date.today()
    end_date = start_date + timedelta(days=6)
    now = datetime.now()
                                                                                      
    booked_slots = {
        (appointment.date, appointment.time)
        for appointment in Appointment.query.filter(
            Appointment.doctor_id == doctor.id,
            Appointment.status == "Booked",
            Appointment.date >= start_date,
            Appointment.date <= end_date,
        ).all()
    }
    availabilities = sorted(
        doctor.availabilities,
        key=lambda availability: (availability.date, availability.start_time, availability.id or 0),
    )
    filtered = []
    seen_slots = set()
    for availability in availabilities:
        if not availability.is_available:
            continue
        if availability.date < start_date or availability.date > end_date:
            continue

        slot_end_dt = datetime.combine(availability.date, availability.end_time)
        if availability.date == start_date and slot_end_dt <= now:
            continue
        slot_key = (availability.date, availability.start_time, availability.end_time)
        if slot_key in seen_slots:
            continue
        if (availability.date, availability.start_time) in booked_slots:
            continue
                                                                                           
        seen_slots.add(slot_key)

        filtered.append(serialize_availability(availability))

    return filtered


def update_profile(user_id, payload):
    patient = get_patient_by_user_id(user_id)

    if not payload:
        raise ValidationError("At least one profile field is required.")
    if not any(field in payload for field in ("name", "age", "contact", "email")):
        raise ValidationError("At least one valid profile field is required.")

    if "name" in payload:
        patient.name = clean_string(payload.get("name"), "name")
    if "age" in payload:
        patient.age = parse_int(payload.get("age"), "age", minimum=0)
    if "contact" in payload:
        patient.contact = clean_string(payload.get("contact"), "contact")
    if "email" in payload:
        email = _resolve_user_email(patient.user.username, payload.get("email"))
        duplicate = User.query.filter(User.email == email, User.id != patient.user_id).first()
        if duplicate:
            raise ValidationError("Email is already taken.")
                                                                        
        patient.user.email = email

                                                                     
    db.session.commit()
    _invalidate_patient_cache(user_id)
    return serialize_patient(patient)


def create_appointment(user_id, payload):
    patient = get_patient_by_user_id(user_id)
    appointment = book_appointment(
        patient.id,
        payload.get("doctor_id"),
        payload.get("date"),
        payload.get("time"),
    )
    _send_patient_appointment_email(
        patient,
        "Appointment Confirmed - MediSync",
        (
            "<h3>Appointment Confirmed</h3>"
            "<p>Your appointment has been successfully booked.</p>"
            f"<p><b>Doctor:</b> {appointment['doctor']['name'] if appointment.get('doctor') else '-'}</p>"
            f"<p><b>Date:</b> {appointment['date']}</p>"
            f"<p><b>Time:</b> {appointment['time']}</p>"
            "<hr>"
            "<p>Thank you,<br>MediSync</p>"
        ),
        "Booking confirmation",
    )
    push_notification(
        user_id,
        "Appointment booked",
        "Your appointment has been booked successfully.",
        "success",
        {"appointment_id": appointment["id"]},
    )
    _invalidate_patient_cache(user_id)
    if appointment.get("doctor") and appointment["doctor"].get("user_id"):
        _invalidate_doctor_dashboard_cache(appointment["doctor"]["user_id"])
    return appointment


def update_appointment(user_id, appointment_id, payload):
    patient = get_patient_by_user_id(user_id)
    appointment = reschedule_appointment(
        patient.id,
        appointment_id,
        payload.get("date"),
        payload.get("time"),
    )
    _send_patient_appointment_email(
        patient,
        "Appointment Rescheduled - MediSync",
        (
            "<h3>Appointment Rescheduled</h3>"
            "<p>Your appointment has been successfully rescheduled.</p>"
            f"<p><b>Doctor:</b> {appointment['doctor']['name'] if appointment.get('doctor') else '-'}</p>"
            f"<p><b>New Date:</b> {appointment['date']}</p>"
            f"<p><b>New Time:</b> {appointment['time']}</p>"
            "<hr>"
            "<p>Thank you,<br>MediSync</p>"
        ),
        "Reschedule confirmation",
    )
    push_notification(
        user_id,
        "Appointment rescheduled",
        "Your appointment has been moved to a new slot.",
        "info",
        {"appointment_id": appointment["id"]},
    )
    _invalidate_patient_cache(user_id)
    if appointment.get("doctor") and appointment["doctor"].get("user_id"):
        _invalidate_doctor_dashboard_cache(appointment["doctor"]["user_id"])
    return appointment


def cancel_appointment(user_id, appointment_id):
    patient = get_patient_by_user_id(user_id)
    appointment = cancel_patient_appointment(patient.id, appointment_id)
    _send_patient_appointment_email(
        patient,
        "Appointment Cancelled - MediSync",
        (
            "<h3>Appointment Cancelled</h3>"
            "<p>Your appointment has been cancelled successfully.</p>"
            f"<p><b>Doctor:</b> {appointment['doctor']['name'] if appointment.get('doctor') else '-'}</p>"
            f"<p><b>Date:</b> {appointment['date']}</p>"
            f"<p><b>Time:</b> {appointment['time']}</p>"
            "<hr>"
            "<p>If needed, you can book a new slot from your dashboard.</p>"
            "<p>Thank you,<br>MediSync</p>"
        ),
        "Cancellation confirmation",
    )
    push_notification(
        user_id,
        "Appointment cancelled",
        "Your appointment has been cancelled.",
        "warning",
        {"appointment_id": appointment["id"]},
    )
    _invalidate_patient_cache(user_id)
    if appointment.get("doctor") and appointment["doctor"].get("user_id"):
        _invalidate_doctor_dashboard_cache(appointment["doctor"]["user_id"])
    return appointment


def get_history(user_id):
    cache_key = patient_history_cache_key(user_id)
    cached = get(cache_key)
    if cached is not None:
        print("CACHE HIT:", cache_key)
        return cached
    print("DB HIT:", cache_key)
    patient = get_patient_by_user_id(user_id)
    data = get_patient_history(patient.id)
    cache_set(cache_key, data)
    return data


def request_history_export(user_id, send_email_copy=True):
    patient = get_patient_by_user_id(user_id)
    from backend.tasks.export_tasks import export_patient_history_task

    queued_at = datetime.utcnow().isoformat(timespec="seconds")
    task = export_patient_history_task.delay(patient.id, send_email_copy)
    push_notification(
        user_id,
        "Export queued",
        "Your patient history export has been queued for background processing." if send_email_copy else "Your download export has been queued for background processing.",
        "info",
        {"task_id": task.id, "send_email_copy": bool(send_email_copy), "queued_at": queued_at},
    )
    return {"task_id": task.id, "queued_at": queued_at}


def get_history_export_status(user_id, task_id, queued_at=None):
    patient = get_patient_by_user_id(user_id)
    from backend.celery_app import celery_app

    result = celery_app.AsyncResult(task_id)
    latest_filename = _latest_history_export_filename(patient.id, queued_at)
    if result.state == "SUCCESS":
        payload = result.result or {}
        filename = payload.get("filename") or Path(payload.get("path") or "").name
        expected_prefix = f"patient_{patient.id}_history_"
        if filename and filename.startswith(expected_prefix):
            return {"task_id": task_id, "state": result.state, "ready": True, "filename": filename}
        if latest_filename:
            return {"task_id": task_id, "state": result.state, "ready": True, "filename": latest_filename}
        return {"task_id": task_id, "state": result.state, "ready": False}
    if result.state == "FAILURE":
        return {"task_id": task_id, "state": result.state, "ready": bool(latest_filename), "filename": latest_filename}
    return {"task_id": task_id, "state": result.state, "ready": bool(latest_filename), "filename": latest_filename}


def get_user_notifications(user_id):
    return list_notifications(user_id)


def _resolve_user_email(username, email):
    if email not in (None, ""):
        return validate_email(email, "email")
    return f"{username}@gmail.com"


def _invalidate_patient_cache(user_id):
    dashboard_key = patient_dashboard_cache_key(user_id)
    history_key = patient_history_cache_key(user_id)
    delete(dashboard_key)
    print("CACHE INVALIDATED:", dashboard_key)
    delete(history_key)
    print("CACHE INVALIDATED:", history_key)


def _invalidate_doctor_dashboard_cache(user_id):
    dashboard_key = doctor_dashboard_cache_key(user_id)
    delete(dashboard_key)
    print("CACHE INVALIDATED:", dashboard_key)


def _latest_history_export_filename(patient_id, queued_at=None):
    from flask import current_app

    export_dir = current_app.config["EXPORT_DIR"]
    threshold = None
    if queued_at:
        try:
            threshold = datetime.fromisoformat(queued_at)
        except ValueError:
            threshold = None

    candidates = []
    for export_path in export_dir.glob(f"patient_{patient_id}_history_*.csv"):
        modified_at = datetime.utcfromtimestamp(export_path.stat().st_mtime)
        if threshold and modified_at < threshold:
            continue
        candidates.append((modified_at, export_path.name))

    candidates.sort(reverse=True)
    return candidates[0][1] if candidates else ""


def _send_patient_appointment_email(patient, subject, body, context_label):
    if not patient or not patient.user or not patient.user.email:
        return

    try:
        send_email(patient.user.email, subject, body)
    except Exception as error:
        print(f"{context_label} email failed: {error}")
