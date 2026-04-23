from flask import Blueprint, g, request

from backend.services.doctor_service import (
    get_availability,
    get_dashboard,
    get_patient_history,
    list_appointments,
    save_treatment,
    update_appointment_status,
    update_availability,
)
from backend.utils.decorators import role_required
from backend.utils.responses import success_response


doctor_bp = Blueprint("doctor", __name__, url_prefix="/api/doctor")


def _payload():
    return request.get_json(silent=True) or {}


@doctor_bp.get("/dashboard")
@role_required("doctor")
def dashboard():
    data = get_dashboard(g.current_user.id)

    return success_response(
        {
            "profile": data.get("profile"),
            "appointments": data.get("appointments", []),
            "availability": data.get("availability", []),
        },
        message="Doctor dashboard loaded."
    )


@doctor_bp.get("/appointments")
@role_required("doctor")
def appointments():
    return success_response(
        list_appointments(g.current_user.id),
        message="Doctor appointments loaded."
    )


@doctor_bp.get("/availability")
@role_required("doctor")
def availability():
    return success_response(
        get_availability(g.current_user.id),
        message="Availability loaded."
    )


@doctor_bp.put("/availability")
@role_required("doctor")
def update_availability_route():
    slots = _payload().get("slots", [])
    return success_response(
        update_availability(g.current_user.id, slots),
        message="Availability updated."
    )


@doctor_bp.patch("/appointments/<int:appointment_id>/status")
@role_required("doctor")
def update_status_route(appointment_id):
    status = _payload().get("status")
    return success_response(
        update_appointment_status(g.current_user.id, appointment_id, status),
        message="Appointment status updated.",
    )


@doctor_bp.post("/appointments/<int:appointment_id>/treatment")
@role_required("doctor")
def save_treatment_route(appointment_id):
    return success_response(
        save_treatment(g.current_user.id, appointment_id, _payload()),
        message="Treatment saved.",
    )


@doctor_bp.get("/patients/<int:patient_id>/history")
@role_required("doctor")
def patient_history_route(patient_id):
                                                                                                    
    return success_response(
        get_patient_history(g.current_user.id, patient_id),
        message="Patient history loaded.",
    )
