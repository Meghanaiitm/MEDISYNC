from flask import Blueprint, request

from backend.services.bootstrap_service import reset_database
from backend.services.admin_service import (
    create_department,
    create_doctor,
    deactivate_patient,
    delete_department,
    delete_doctor,
    get_dashboard_stats,
    list_appointments,
    list_departments,
    list_doctors,
    list_users,
    search_records,
    toggle_blacklist,
    update_department,
    update_doctor,
)
from backend.utils.decorators import role_required
from backend.utils.responses import success_response


admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


def _payload():
    return request.get_json(silent=True) or {}


@admin_bp.get("/dashboard")
@role_required("admin")
def dashboard():
    return success_response(get_dashboard_stats(), message="Admin dashboard loaded.")


@admin_bp.get("/departments")
@role_required("admin")
def departments():
    return success_response(list_departments(), message="Departments loaded.")


@admin_bp.post("/departments")
@role_required("admin")
def create_department_route():
    return success_response(create_department(_payload()), message="Department created.", status=201)


@admin_bp.put("/departments/<int:department_id>")
@role_required("admin")
def update_department_route(department_id):
    return success_response(update_department(department_id, _payload()), message="Department updated.")


@admin_bp.delete("/departments/<int:department_id>")
@role_required("admin")
def delete_department_route(department_id):
    return success_response(delete_department(department_id), message="Department deleted.")


@admin_bp.get("/doctors")
@role_required("admin")
def doctors():
    return success_response(list_doctors(), message="Doctors loaded.")


@admin_bp.post("/doctors")
@role_required("admin")
def create_doctor_route():
    return success_response(create_doctor(_payload()), message="Doctor created.", status=201)


@admin_bp.put("/doctors/<int:doctor_id>")
@role_required("admin")
def update_doctor_route(doctor_id):
    return success_response(update_doctor(doctor_id, _payload()), message="Doctor updated.")


@admin_bp.delete("/doctors/<int:doctor_id>")
@role_required("admin")
def delete_doctor_route(doctor_id):
    return success_response(delete_doctor(doctor_id), message="Doctor deleted.")


@admin_bp.get("/appointments")
@role_required("admin")
def appointments():
    return success_response(list_appointments(), message="Appointments loaded.")


@admin_bp.get("/search")
@role_required("admin")
def search():
    query = request.args.get("query", "")
    target = request.args.get("target", "all")
    return success_response(search_records(query, target), message="Search completed.")


@admin_bp.get("/users")
@role_required("admin")
def users():
    return success_response(list_users(), message="Users loaded.")


@admin_bp.patch("/patients/<int:patient_id>/deactivate")
@role_required("admin")
def deactivate_patient_route(patient_id):
                                                                                    
    return success_response(
        deactivate_patient(patient_id),
        message="Patient deactivated.",
    )


@admin_bp.post("/users/<int:user_id>/blacklist")
@role_required("admin")
def blacklist_user(user_id):
    active = _payload().get("active", True)
    reason = _payload().get("reason")
    return success_response(toggle_blacklist(user_id, active, reason), message="User blacklist status updated.")


                                                                
@admin_bp.post("/reset")
@role_required("admin")
def reset_database_route():
    reset_database()
    return success_response(
        {"reset": True},
        message="Database reset completed. Please sign in again.",
    )
