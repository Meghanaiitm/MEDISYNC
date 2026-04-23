from pathlib import Path

from flask import Blueprint, current_app, g, request, send_from_directory

from backend.services.patient_service import (
    cancel_appointment,
    create_appointment,
    get_dashboard,
    get_doctor_availability,
    get_history_export_status,
    get_history,
    get_patient_by_user_id,
    get_user_notifications,
    list_departments,
    list_doctors,
    request_history_export,
    update_profile,
    update_appointment,
)
from backend.utils.decorators import role_required
from backend.utils.responses import error_response, success_response


patient_bp = Blueprint("patient", __name__, url_prefix="/api/patient")


def _payload():
    return request.get_json(silent=True) or {}


@patient_bp.get("/dashboard")
@role_required("patient")
def dashboard():
    data = get_dashboard(g.current_user.id)

    return success_response(
        {
            "profile": data.get("profile"),
            "upcoming_appointments": data.get("upcoming_appointments", []),
            "notifications": data.get("notifications", []),
        },
        message="Patient dashboard loaded."
    )


@patient_bp.put("/profile")
@patient_bp.patch("/profile")
@role_required("patient")
def update_profile_route():
                                                                            
    return success_response(
        update_profile(g.current_user.id, _payload()),
        message="Patient profile updated.",
    )


@patient_bp.get("/departments")
@role_required("patient")
def departments():
    return success_response(list_departments(), message="Departments loaded.")


@patient_bp.get("/doctors")
@role_required("patient")
def doctors():
    return success_response(
        list_doctors(
            specialization=request.args.get("specialization"),
            department_id=request.args.get("department_id"),
        ),
        message="Doctors loaded.",
    )


@patient_bp.get("/doctors/<int:doctor_id>/availability")
@role_required("patient")
def doctor_availability(doctor_id):
    return success_response(
        {"availability": get_doctor_availability(doctor_id)},
        message="Doctor availability loaded.",
    )


@patient_bp.post("/appointments")
@role_required("patient")
def create_appointment_route():
    return success_response(
        create_appointment(g.current_user.id, _payload()),
        message="Appointment booked.",
        status=201,
    )


@patient_bp.put("/appointments/<int:appointment_id>/reschedule")
@role_required("patient")
def reschedule_appointment_route(appointment_id):
    return success_response(
        update_appointment(g.current_user.id, appointment_id, _payload()),
        message="Appointment rescheduled.",
    )


@patient_bp.patch("/appointments/<int:appointment_id>/cancel")
@role_required("patient")
def cancel_appointment_route(appointment_id):
    return success_response(
        cancel_appointment(g.current_user.id, appointment_id),
        message="Appointment cancelled.",
    )


@patient_bp.get("/appointments/history")
@role_required("patient")
def history():
    return success_response(get_history(g.current_user.id), message="Appointment history loaded.")


@patient_bp.post("/exports/history")
@role_required("patient")
def export_history():
                                                                                     
    task_info = request_history_export(g.current_user.id, send_email_copy=True)

    return success_response(
        task_info,
        message="Export started",
        status=202
    )


@patient_bp.post("/exports/history/download")
@role_required("patient")
def export_history_for_download():
    task_info = request_history_export(g.current_user.id, send_email_copy=False)

    return success_response(
        task_info,
        message="Download export started",
        status=202
    )


@patient_bp.get("/exports/history/status/<string:task_id>")
@role_required("patient")
def export_history_status(task_id):
    return success_response(
        get_history_export_status(g.current_user.id, task_id, request.args.get("queued_at")),
        message="Export status loaded.",
    )


@patient_bp.get("/exports/history/download/<path:filename>")
@role_required("patient")
def download_history_export(filename):
    patient = get_patient_by_user_id(g.current_user.id)
    safe_name = Path(filename).name
    expected_prefix = f"patient_{patient.id}_history_"
    if not safe_name.startswith(expected_prefix):
        return error_response("You do not have permission to download this export.", status=403)

    export_dir = current_app.config["EXPORT_DIR"]
    export_path = export_dir / safe_name
    if not export_path.exists():
        return error_response("Export file was not found.", status=404)

    return send_from_directory(export_dir, safe_name, as_attachment=True)


@patient_bp.get("/notifications")
@role_required("patient")
def notifications():
    return success_response(
        get_user_notifications(g.current_user.id),
        message="Notifications loaded."
    )
