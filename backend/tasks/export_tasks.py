import csv
import logging
from datetime import datetime

from celery import current_task
from flask import current_app
from sqlalchemy.orm import joinedload

from backend.celery_app import celery_app
from backend.models import Appointment, Doctor, Patient
from backend.utils.email_service import send_email
from backend.utils.notifications import push_notification


logger = logging.getLogger(__name__)


@celery_app.task(name="backend.tasks.export_tasks.export_patient_history_task")
def export_patient_history_task(patient_id, send_email_copy=True):
    task_id = getattr(current_task.request, "id", None)
    patient = Patient.query.options(joinedload(Patient.user)).filter_by(id=patient_id).first()
    if patient is None:
        return {"error": "Patient not found."}

    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.treatment),
        )
        .filter_by(patient_id=patient.id)
        .order_by(Appointment.date.desc(), Appointment.time.desc())
        .all()
    )

    timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
    export_path = current_app.config["EXPORT_DIR"] / f"patient_{patient.id}_history_{timestamp}.csv"

    with export_path.open("w", newline="", encoding="utf-8") as csv_file:
        writer = csv.writer(csv_file)
                                                                                           
        writer.writerow(
            [
                "Patient User ID",
                "Patient Username",
                "Appointment ID",
                "Doctor Name",
                "Department",
                "Appointment DateTime",
                "Status",
                "Diagnosis",
                "Prescription",
                "Notes",
                "Next Visit",
            ]
        )
        for appointment in appointments:
            writer.writerow(
                [
                    patient.user_id,
                    patient.user.username if patient.user else "",
                    appointment.id,
                    appointment.doctor.name,
                    appointment.doctor.department.name if appointment.doctor.department else "",
                    f"{appointment.date.isoformat()} {appointment.time.strftime('%H:%M')}",
                    appointment.status,
                    appointment.treatment.diagnosis if appointment.treatment else "",
                    appointment.treatment.prescription if appointment.treatment else "",
                    appointment.treatment.notes if appointment.treatment else "",
                    "TBD",
                ]
            )

    push_notification(
        patient.user_id,
        "History export ready",
        "Your patient history CSV export is ready.",
        "success",
        {"task_id": task_id, "filename": export_path.name, "send_email_copy": bool(send_email_copy)},
    )

                                                                                      
    recipient = patient.user.email if patient.user else None
    if send_email_copy and recipient:
        delivered = send_email(
            recipient,
            "Your Patient History CSV",
            "<p>Your CSV export is attached.</p>",
            attachments=[(export_path.name, "text/csv", export_path.read_bytes())],
        )
        if not delivered:
            logger.warning("Export notification email could not be delivered to %s", recipient)

    return {"path": str(export_path), "filename": export_path.name, "task_id": task_id}
