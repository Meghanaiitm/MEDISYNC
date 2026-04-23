from datetime import date, datetime

from sqlalchemy import and_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import joinedload

from backend.extensions import db
from backend.models import Appointment, Doctor, DoctorAvailability, Patient, Treatment
from backend.services.cache_service import (
    delete,
    doctor_dashboard_cache_key,
    patient_dashboard_cache_key,
    patient_history_cache_key,
)
from backend.utils.serializers import serialize_appointment
from backend.utils.validation import (
    ValidationError,
    clean_string,
    parse_date,
    parse_time,
    validate_status_transition,
)


def get_patient_history(patient_id):
    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
            joinedload(Appointment.treatment),
        )
        .filter_by(patient_id=patient_id)
        .order_by(Appointment.date.desc(), Appointment.time.desc())
        .all()
    )
    return [serialize_appointment(appointment) for appointment in appointments]


def get_patient_upcoming_appointments(patient_id):
    auto_close_missed_appointments(patient_id=patient_id)
    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
            joinedload(Appointment.treatment),
        )
        .filter(
            Appointment.patient_id == patient_id,
            Appointment.status == "Booked",
            Appointment.date >= date.today(),
        )
        .order_by(Appointment.date.asc(), Appointment.time.asc())
        .all()
    )
    return [serialize_appointment(appointment) for appointment in appointments]


def get_doctor_appointments(doctor_id):
    auto_close_missed_appointments(doctor_id=doctor_id)
    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
            joinedload(Appointment.treatment),
        )
        .filter_by(doctor_id=doctor_id)
        .order_by(Appointment.date.asc(), Appointment.time.asc())
        .all()
    )
    return [serialize_appointment(appointment) for appointment in appointments]


def book_appointment(patient_id, doctor_id, appointment_date, appointment_time):
    auto_close_missed_appointments()
    doctor = db.session.get(Doctor, int(doctor_id)) if doctor_id not in (None, "") else None
    if doctor is None:
        raise ValidationError("Selected doctor does not exist.")

    parsed_date = parse_date(appointment_date)
    parsed_time = parse_time(appointment_time)
    appointment_datetime = datetime.combine(parsed_date, parsed_time)
    current_datetime = datetime.now()
                                                                                       
    if appointment_datetime < current_datetime:
        raise ValidationError("Cannot book appointment in the past.")
    availability = _ensure_available_slot(doctor.id, parsed_date, parsed_time)

    appointment = Appointment(
        patient_id=patient_id,
        doctor_id=doctor.id,
        date=parsed_date,
        time=parsed_time,
        status="Booked",
    )
    db.session.add(appointment)
    try:
                                                                                   
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise ValidationError("Slot already booked.")

    booked_appointment = _load_appointment(appointment.id)
    _invalidate_appointment_caches(booked_appointment)
    return serialize_appointment(booked_appointment)


def reschedule_appointment(patient_id, appointment_id, appointment_date, appointment_time):
    auto_close_missed_appointments()
    appointment = _load_appointment(appointment_id)
    if appointment.patient_id != patient_id:
        raise ValidationError("You can only reschedule your own appointments.")
    if appointment.status not in {"Booked", "Cancelled"}:
        raise ValidationError("Only booked or cancelled appointments can be rescheduled.")

    parsed_date = parse_date(appointment_date)
    parsed_time = parse_time(appointment_time)
    appointment_datetime = datetime.combine(parsed_date, parsed_time)
    current_datetime = datetime.now()
                                                                          
    if appointment_datetime < current_datetime:
        raise ValidationError("Cannot book appointment in the past.")
    availability = _ensure_available_slot(
        appointment.doctor_id,
        parsed_date,
        parsed_time,
        exclude_appointment_id=appointment.id,
    )

    appointment.date = parsed_date
    appointment.time = parsed_time
    if appointment.status == "Cancelled":
                                                                                 
        appointment.status = "Booked"
        appointment.result = None
    try:
                                                                           
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise ValidationError("Slot already booked.")
    updated_appointment = _load_appointment(appointment.id)
    _invalidate_appointment_caches(updated_appointment)
    return serialize_appointment(updated_appointment)


def cancel_patient_appointment(patient_id, appointment_id):
    appointment = _load_appointment(appointment_id)
    if appointment.patient_id != patient_id:
        raise ValidationError("You can only cancel your own appointments.")
    return _set_appointment_status(appointment, "Cancelled")


def doctor_update_status(doctor_id, appointment_id, new_status):
    appointment = _load_appointment(appointment_id)
    if appointment.doctor_id != doctor_id:
        raise ValidationError("You can only update your own appointments.")
    new_status = str(new_status).strip().capitalize()
    if new_status not in {"Completed", "Cancelled"}:
        raise ValidationError("Doctors can only mark appointments as Completed or Cancelled.")
    return _set_appointment_status(appointment, new_status)


def add_or_update_treatment(doctor_id, appointment_id, payload):
    appointment = _load_appointment(appointment_id)
    if appointment.doctor_id != doctor_id:
        raise ValidationError("You can only add treatment for your own appointments.")
    if appointment.status == "Cancelled":
        raise ValidationError("Treatment cannot be added to cancelled appointments.")

    diagnosis = clean_string(payload.get("diagnosis"), "diagnosis")
    prescription = clean_string(payload.get("prescription"), "prescription")
    notes = clean_string(payload.get("notes"), "notes")

    treatment = appointment.treatment or Treatment(appointment=appointment)
    treatment.diagnosis = diagnosis
    treatment.prescription = prescription
    treatment.notes = notes
    appointment.status = "Completed"
    appointment.result = "successful"

    db.session.add(treatment)
    db.session.add(appointment)
    db.session.commit()
    updated_appointment = _load_appointment(appointment.id)
    _invalidate_appointment_caches(updated_appointment)
    return serialize_appointment(updated_appointment)


def _set_appointment_status(appointment, new_status):
    validate_status_transition(appointment.status, new_status)
    appointment.status = new_status
    if new_status == "Cancelled":
        appointment.result = "cancelled"
                                                                                                              
        appointment.time = appointment.time.replace(second=59, microsecond=appointment.id % 1000000)
    db.session.commit()
    updated_appointment = _load_appointment(appointment.id)
    _invalidate_appointment_caches(updated_appointment)
    return serialize_appointment(updated_appointment)


def _ensure_available_slot(doctor_id, appointment_date, appointment_time, exclude_appointment_id=None):
    availability = (
        DoctorAvailability.query.filter(
            DoctorAvailability.doctor_id == doctor_id,
            DoctorAvailability.date == appointment_date,
            DoctorAvailability.is_available.is_(True),
            DoctorAvailability.start_time <= appointment_time,
            DoctorAvailability.end_time > appointment_time,
        )
        .order_by(DoctorAvailability.start_time.asc())
        .first()
    )
    if availability is None:
        raise ValidationError("The selected doctor is not available at that date and time.")

    filters = [
        Appointment.doctor_id == doctor_id,
        Appointment.date == appointment_date,
        Appointment.time == appointment_time,
    ]
    if exclude_appointment_id is not None:
        filters.append(Appointment.id != exclude_appointment_id)

    existing = Appointment.query.filter(
        and_(
            *filters,
            Appointment.status == "Booked",
        )
    ).first()
    if existing:
        raise ValidationError("That appointment slot is already booked.")
    return availability


def auto_close_missed_appointments(doctor_id=None, patient_id=None):
    filters = [Appointment.status == "Booked"]
    if doctor_id is not None:
        filters.append(Appointment.doctor_id == doctor_id)
    if patient_id is not None:
        filters.append(Appointment.patient_id == patient_id)

    appointments = Appointment.query.filter(and_(*filters)).all()
    updated = False
    now = datetime.now()
    for appointment in appointments:
        availability = (
            DoctorAvailability.query.filter(
                DoctorAvailability.doctor_id == appointment.doctor_id,
                DoctorAvailability.date == appointment.date,
                DoctorAvailability.is_available.is_(True),
                DoctorAvailability.start_time <= appointment.time,
                DoctorAvailability.end_time > appointment.time,
            )
            .order_by(DoctorAvailability.end_time.asc())
            .first()
        )
        slot_end_time = availability.end_time if availability else appointment.time
        appointment_end = datetime.combine(appointment.date, slot_end_time)
        if appointment_end <= now:
            appointment.status = "Completed"
            appointment.result = "unsuccessful"
            updated = True

    if updated:
        db.session.commit()
        for appointment in appointments:
            if appointment.status == "Completed" and appointment.result == "unsuccessful":
                _invalidate_appointment_caches(appointment)


def _load_appointment(appointment_id):
    appointment = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
            joinedload(Appointment.treatment),
        )
        .filter_by(id=appointment_id)
        .first()
    )
    if appointment is None:
        raise ValidationError("Appointment was not found.")
    return appointment


def _invalidate_appointment_caches(appointment):
    if appointment.patient and appointment.patient.user:
        patient_dashboard_key = patient_dashboard_cache_key(appointment.patient.user_id)
        patient_history_key = patient_history_cache_key(appointment.patient.user_id)
        delete(patient_dashboard_key)
        print("CACHE INVALIDATED:", patient_dashboard_key)
        delete(patient_history_key)
        print("CACHE INVALIDATED:", patient_history_key)
    if appointment.doctor and appointment.doctor.user:
        doctor_dashboard_key = doctor_dashboard_cache_key(appointment.doctor.user_id)
        delete(doctor_dashboard_key)
        print("CACHE INVALIDATED:", doctor_dashboard_key)
