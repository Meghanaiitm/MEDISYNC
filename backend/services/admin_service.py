from sqlalchemy import or_
from sqlalchemy.orm import joinedload

from backend.extensions import db
from backend.models import Appointment, Department, Doctor, DoctorAvailability, Patient, User
from backend.services.cache_service import list_blacklisted_user_ids, set_user_blacklist
from backend.services.catalog_service import (
    get_departments,
    get_doctors,
    invalidate_department_cache,
    invalidate_doctor_cache,
)
from backend.utils.serializers import (
    serialize_appointment,
    serialize_department,
    serialize_doctor,
    serialize_patient,
    serialize_user,
)
from backend.utils.validation import ValidationError, clean_string, parse_bool, parse_int, validate_email


def get_dashboard_stats():
    return {
        "doctors": Doctor.query.count(),
        "patients": Patient.query.count(),
        "departments": Department.query.count(),
        "appointments": Appointment.query.count(),
        "booked_appointments": Appointment.query.filter_by(status="Booked").count(),
        "completed_appointments": Appointment.query.filter_by(status="Completed").count(),
        "cancelled_appointments": Appointment.query.filter_by(status="Cancelled").count(),
    }


def list_departments():
    return get_departments()


def create_department(payload):
    name = clean_string(payload.get("name"), "name")
    description = clean_string(payload.get("description"), "description")

    if Department.query.filter(Department.name.ilike(name)).first():
        raise ValidationError("A department with that name already exists.")

    department = Department(name=name, description=description)
    db.session.add(department)
    db.session.commit()
    invalidate_department_cache()
    return serialize_department(department)


def update_department(department_id, payload):
    department = db.session.get(Department, department_id)
    if department is None:
        raise ValidationError("Department was not found.")

    if "name" in payload:
        name = clean_string(payload.get("name"), "name")
        duplicate = Department.query.filter(Department.name.ilike(name), Department.id != department.id).first()
        if duplicate:
            raise ValidationError("A department with that name already exists.")
        department.name = name

    if "description" in payload:
        department.description = clean_string(payload.get("description"), "description")

    db.session.commit()
    invalidate_department_cache()
    invalidate_doctor_cache()
    return serialize_department(department)


def delete_department(department_id):
    department = db.session.get(Department, department_id)
    if department is None:
        raise ValidationError("Department was not found.")
    if Doctor.query.filter_by(department_id=department.id).count():
        raise ValidationError("Departments with linked doctors cannot be deleted.")

    db.session.delete(department)
    db.session.commit()
    invalidate_department_cache()
    return {"deleted": True}


def list_doctors():
    return get_doctors()


def create_doctor(payload):
    required = ["username", "password", "name", "department_id", "specialization", "experience_years"]
    for field in required:
        if payload.get(field) in (None, ""):
            raise ValidationError(f"{field} is required.")

    username = clean_string(payload["username"], "username")
    password = clean_string(payload["password"], "password")
    name = clean_string(payload["name"], "name")
    department_id = parse_int(payload["department_id"], "department_id", minimum=1)
    specialization = clean_string(payload["specialization"], "specialization")
    experience_years = parse_int(payload["experience_years"], "experience_years", minimum=0)
                                                                                              
    email = _resolve_user_email(username, payload.get("email"))

    if User.query.filter_by(username=username).first():
        raise ValidationError("Username is already taken.")
    if User.query.filter_by(email=email).first():
        raise ValidationError("Email is already taken.")

    department = db.session.get(Department, department_id)
    if department is None:
        raise ValidationError("Department was not found.")

    user = User(username=username, email=email, role="doctor")
    user.set_password(password)
    doctor = Doctor(
        user=user,
        name=name,
        department_id=department.id,
        specialization=specialization,
        experience_years=experience_years,
    )

    db.session.add(user)
    db.session.add(doctor)
    db.session.commit()
    invalidate_doctor_cache()
    return serialize_doctor(doctor)


def update_doctor(doctor_id, payload):
    doctor = (
        Doctor.query.options(joinedload(Doctor.user), joinedload(Doctor.department))
        .filter_by(id=doctor_id)
        .first()
    )
    if doctor is None:
        raise ValidationError("Doctor was not found.")

    next_username = doctor.user.username
    if "username" in payload:
        username = clean_string(payload.get("username"), "username")
        duplicate = User.query.filter(User.username == username, User.id != doctor.user_id).first()
        if duplicate:
            raise ValidationError("Username is already taken.")
        doctor.user.username = username
        next_username = username

    if "email" in payload:
        email = _resolve_user_email(next_username, payload.get("email"))
        duplicate = User.query.filter(User.email == email, User.id != doctor.user_id).first()
        if duplicate:
            raise ValidationError("Email is already taken.")
        doctor.user.email = email
    elif not doctor.user.email:
                                                                                
        doctor.user.email = _resolve_user_email(next_username, None)

    if payload.get("password"):
        doctor.user.set_password(clean_string(payload["password"], "password"))

    if "name" in payload:
        doctor.name = clean_string(payload.get("name"), "name")
    if "department_id" in payload:
        department_id = parse_int(payload["department_id"], "department_id", minimum=1)
        department = db.session.get(Department, department_id)
        if department is None:
            raise ValidationError("Department was not found.")
        doctor.department_id = department.id
    if "specialization" in payload:
        doctor.specialization = clean_string(payload.get("specialization"), "specialization")
    if "experience_years" in payload:
        doctor.experience_years = parse_int(payload["experience_years"], "experience_years", minimum=0)

    db.session.commit()
    invalidate_doctor_cache()
    return serialize_doctor(doctor)


def delete_doctor(doctor_id):
    doctor = db.session.get(Doctor, doctor_id)
    if doctor is None:
        raise ValidationError("Doctor was not found.")
    if Appointment.query.filter_by(doctor_id=doctor.id).count():
        raise ValidationError("Doctors with appointment history cannot be deleted.")

    db.session.delete(doctor.user)
    db.session.commit()
    invalidate_doctor_cache()
    return {"deleted": True}


def list_appointments():
    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
            joinedload(Appointment.treatment),
        )
        .order_by(Appointment.date.desc(), Appointment.time.desc())
        .all()
    )
    return [serialize_appointment(appointment) for appointment in appointments]


def search_records(query, target="all"):
    term = clean_string(query, "query")
    results = {}
    patient_id_search = int(term) if term.isdigit() else None

    if target in {"all", "doctor"}:
        doctors = (
            Doctor.query.join(User).join(Department)
            .options(joinedload(Doctor.user), joinedload(Doctor.department))
            .filter(
                or_(
                    Doctor.name.ilike(f"%{term}%"),
                    Doctor.specialization.ilike(f"%{term}%"),
                    User.username.ilike(f"%{term}%"),
                    Department.name.ilike(f"%{term}%"),
                )
            )
            .order_by(Doctor.name.asc())
            .all()
        )
        results["doctors"] = [serialize_doctor(doctor) for doctor in doctors]

    if target in {"all", "patient"}:
        patient_filters = [
            Patient.name.ilike(f"%{term}%"),
            Patient.contact.ilike(f"%{term}%"),
            User.username.ilike(f"%{term}%"),
        ]
        if patient_id_search is not None:
                                                                                        
            patient_filters.append(Patient.id == patient_id_search)
        patients = (
            Patient.query.join(User)
            .options(joinedload(Patient.user))
            .filter(
                                                                                      
                User.is_active.is_(True),
                or_(*patient_filters)
            )
            .order_by(Patient.name.asc())
            .all()
        )
        results["patients"] = [serialize_patient(patient) for patient in patients]

    return results


def deactivate_patient(patient_id):
    patient = (
        Patient.query.options(joinedload(Patient.user))
        .filter_by(id=patient_id)
        .first()
    )
    if patient is None:
        raise ValidationError("Patient was not found.")
    if patient.user is None:
        raise ValidationError("Patient user account was not found.")
    if not patient.user.is_active:
        raise ValidationError("Patient is already inactive.")

    booked_appointments = Appointment.query.filter_by(patient_id=patient.id, status="Booked").all()
    for appointment in booked_appointments:
                                                                                     
        appointment.status = "Cancelled"
        appointment.result = "cancelled"
                                                                                             
        appointment.time = appointment.time.replace(second=59, microsecond=appointment.id % 1000000)

                                                                                
    patient.user.is_active = False
    db.session.commit()
    return {"deactivated": True, "patient_id": patient.id}


def list_users():
    blacklisted = list_blacklisted_user_ids()
    users = User.query.order_by(User.role.asc(), User.username.asc()).all()
    payload = []
    for user in users:
        data = serialize_user(user)
        data["is_blacklisted"] = user.id in blacklisted
        payload.append(data)
    return payload


def toggle_blacklist(user_id, active, reason=None):
    user = db.session.get(User, user_id)
    if user is None:
        raise ValidationError("User was not found.")
    if user.role == "admin":
        raise ValidationError("Admin users cannot be blacklisted.")

    active = parse_bool(active)
    if active:
        user.blacklist_reason = clean_string(reason, "reason")
    else:
        user.blacklist_reason = None

    db.session.commit()
    set_user_blacklist(user.id, active)
    payload = serialize_user(user)
    payload["is_blacklisted"] = active
    return payload


def _resolve_user_email(username, email):
    if email not in (None, ""):
        return validate_email(email, "email")
    return f"{username}@gmail.com"
