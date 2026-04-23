from sqlalchemy.orm import joinedload

from backend.models import Department, Doctor
from backend.services.cache_service import delete_pattern, get_json, set_json
from backend.utils.serializers import serialize_department, serialize_doctor


DOCTORS_CACHE_KEY = "catalog:doctors"
DEPARTMENTS_CACHE_KEY = "catalog:departments"


def get_departments():
    cached = get_json(DEPARTMENTS_CACHE_KEY)
    if cached is not None:
        return cached

    departments = Department.query.order_by(Department.name).all()
    payload = [serialize_department(department) for department in departments]
    set_json(DEPARTMENTS_CACHE_KEY, payload)
    return payload


def get_doctors():
    cached = get_json(DOCTORS_CACHE_KEY)
    if cached is not None:
        return cached

    doctors = (
        Doctor.query.options(joinedload(Doctor.user), joinedload(Doctor.department))
        .order_by(Doctor.name)
        .all()
    )
    payload = [serialize_doctor(doctor) for doctor in doctors]
    set_json(DOCTORS_CACHE_KEY, payload)
    return payload


def search_doctors(specialization=None, department_id=None):
    specialization = (specialization or "").strip().lower()
    department_id = int(department_id) if department_id not in (None, "", "null") else None
    results = get_doctors()

    if specialization:
        results = [
            doctor
            for doctor in results
            if specialization in doctor["specialization"].lower() or specialization in doctor["name"].lower()
        ]
    if department_id:
        results = [doctor for doctor in results if doctor["department_id"] == department_id]
    return results


def invalidate_doctor_cache():
    delete_pattern("catalog:doctors*")


def invalidate_department_cache():
    delete_pattern("catalog:departments*")
