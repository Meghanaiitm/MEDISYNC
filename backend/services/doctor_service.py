from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import joinedload

from backend.extensions import db
from backend.models import Appointment, Doctor, DoctorAvailability, Patient
from backend.services.appointment_service import add_or_update_treatment, doctor_update_status, get_doctor_appointments
from backend.services.cache_service import (
    delete,
    doctor_availability_cache_key,
    doctor_dashboard_cache_key,
    get,
    set as cache_set,
)
from backend.utils.serializers import serialize_appointment, serialize_availability, serialize_doctor
from backend.utils.validation import ValidationError, ensure_next_seven_days, parse_bool, parse_date, parse_time


def get_doctor_by_user_id(user_id):
    doctor = (
        Doctor.query.options(joinedload(Doctor.user), joinedload(Doctor.department))
        .filter_by(user_id=user_id)
        .first()
    )
    if doctor is None:
        raise ValidationError("Doctor profile was not found.")
    return doctor


def get_dashboard(user_id):
    cache_key = doctor_dashboard_cache_key(user_id)
    cached = get(cache_key)
    if cached is not None:
        print("CACHE HIT:", cache_key)
        return cached
    print("DB HIT:", cache_key)
    doctor = get_doctor_by_user_id(user_id)
    data = {
        "profile": serialize_doctor(doctor),
        "appointments": get_doctor_appointments(doctor.id),
        "availability": get_availability(user_id),
    }
    cache_set(cache_key, data)
    return data


def get_availability(user_id):
    cache_key = doctor_availability_cache_key(user_id)
    cached = get(cache_key)
    if cached is not None:
        print("CACHE HIT:", cache_key)
        return cached
    print("DB HIT:", cache_key)
    doctor = get_doctor_by_user_id(user_id)
    records = (
        DoctorAvailability.query.filter(
            DoctorAvailability.doctor_id == doctor.id,
            DoctorAvailability.date >= date.today(),
            DoctorAvailability.date <= date.today() + timedelta(days=6),
        )
        .order_by(DoctorAvailability.date.asc(), DoctorAvailability.start_time.asc(), DoctorAvailability.id.asc())
        .all()
    )
    payload = [serialize_availability(record) for record in records]
    cache_set(cache_key, payload)
    return payload


def update_availability(user_id, slots):
    if not isinstance(slots, list):
        raise ValidationError("Availability payload must be a list.")

    doctor = get_doctor_by_user_id(user_id)
    start_date = date.today()
    end_date = start_date + timedelta(days=6)

    existing_records = DoctorAvailability.query.filter(
        DoctorAvailability.doctor_id == doctor.id,
        DoctorAvailability.date >= start_date,
        DoctorAvailability.date <= end_date,
    ).all()

    for record in existing_records:
        db.session.delete(record)

    seen_slots = set()
    for slot in slots:
        selected_date = slot.get("date")
        slot_date = parse_date(selected_date)
        ensure_next_seven_days(slot_date)
        is_available = parse_bool(slot.get("is_available"))
        current_datetime = datetime.now()

        if is_available:
            selected_time = slot.get("start_time")
            start_time = parse_time(selected_time, "start_time")
            end_time = parse_time(slot.get("end_time"), "end_time")
            print("Selected date:", selected_date)
            print("Selected time:", selected_time)
            slot_datetime = datetime.combine(slot_date, start_time)
            if start_time >= end_time:
                raise ValidationError("Availability end time must be later than start time.")
                                                                                                       
            if slot_datetime < current_datetime:
                continue
            slot_key = (slot_date, start_time, end_time)
            if slot_key in seen_slots:
                raise ValidationError("Duplicate availability slots are not allowed.")
                                                                                            
            seen_slots.add(slot_key)
        else:
            start_time = time(0, 0)
            end_time = time(0, 0)

        availability = DoctorAvailability(
            doctor_id=doctor.id,
            date=slot_date,
            start_time=start_time,
            end_time=end_time,
            is_available=is_available,
        )
        db.session.add(availability)

    db.session.commit()
    dashboard_key = doctor_dashboard_cache_key(user_id)
    availability_key = doctor_availability_cache_key(user_id)
    delete(dashboard_key)
    print("CACHE INVALIDATED:", dashboard_key)
    delete(availability_key)
    print("CACHE INVALIDATED:", availability_key)
    return get_availability(user_id)


def list_appointments(user_id):
    doctor = get_doctor_by_user_id(user_id)
    return get_doctor_appointments(doctor.id)


def update_appointment_status(user_id, appointment_id, status):
    doctor = get_doctor_by_user_id(user_id)
    return doctor_update_status(doctor.id, appointment_id, status)


def save_treatment(user_id, appointment_id, payload):
    doctor = get_doctor_by_user_id(user_id)
    return add_or_update_treatment(doctor.id, appointment_id, payload)


def get_patient_history(user_id, patient_id):
    doctor = get_doctor_by_user_id(user_id)
    patient = Patient.query.options(joinedload(Patient.user)).filter_by(id=patient_id).first()
    if patient is None:
        raise ValidationError("Patient was not found.")

    assigned = Appointment.query.filter_by(doctor_id=doctor.id, patient_id=patient.id).first()
    if assigned is None:
        raise ValidationError("You can only view history for assigned patients.")

    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
            joinedload(Appointment.treatment),
        )
        .filter(Appointment.patient_id == patient.id)
        .order_by(Appointment.date.desc(), Appointment.time.desc())
        .all()
    )
                                                                                   
    return [serialize_appointment(appointment) for appointment in appointments]
