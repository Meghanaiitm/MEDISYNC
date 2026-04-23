import logging
from datetime import date, datetime, timedelta

from flask import current_app
from sqlalchemy.orm import joinedload

from backend.celery_app import celery_app
from backend.models import Appointment, Doctor, Patient
from backend.services.cache_service import is_user_blacklisted
from backend.utils.email_service import send_email
from backend.utils.notifications import list_notifications, push_notification


logger = logging.getLogger(__name__)


@celery_app.task(name="backend.tasks.scheduled_tasks.send_daily_reminders_task")
def send_daily_reminders_task():
    now = datetime.now()
    next_24_hours = now + timedelta(hours=24)
    appointments = (
        Appointment.query.options(
            joinedload(Appointment.doctor).joinedload(Doctor.department),
            joinedload(Appointment.doctor).joinedload(Doctor.user),
            joinedload(Appointment.patient).joinedload(Patient.user),
        )
        .filter(
            Appointment.status == "Booked",
            Appointment.date >= now.date(),
            Appointment.date <= next_24_hours.date(),
        )
        .order_by(Appointment.date.asc(), Appointment.time.asc())
        .all()
    )

    grouped = {}
    for appointment in appointments:
        grouped.setdefault(appointment.patient_id, []).append(appointment)

    sent = 0
    for patient_appointments in grouped.values():
        patient = patient_appointments[0].patient
        if patient is None or patient.user is None:
            continue
        if not patient.user.is_active:
            logger.info("Skipping reminder email for inactive patient %s.", patient.id)
            continue
        sent_notifications = list_notifications(patient.user_id, limit=50)
        reminded_appointment_ids = {
            notification.get("metadata", {}).get("appointment_id")
            for notification in sent_notifications
            if notification.get("title") == "Appointment reminder"
            and notification.get("metadata", {}).get("appointment_id") is not None
        }
        upcoming_appointments = []
        for appointment in patient_appointments:
            appointment_datetime = datetime.combine(appointment.date, appointment.time)
            if now < appointment_datetime <= next_24_hours and appointment.id not in reminded_appointment_ids:
                upcoming_appointments.append(appointment)
        if not upcoming_appointments:
            logger.info(
                "Skipping reminder email for patient %s because no unnotified appointment is scheduled in the next 24 hours.",
                patient.id,
            )
            continue
                                                                    
        recipient = patient.user.email
        if not recipient:
            logger.info("Skipping reminder email for patient %s because no email is set.", patient.id)
            continue

        rows = "".join(
            [
                (
                    f"<tr><td>{appointment.date.isoformat()}</td>"
                    f"<td>{appointment.time.strftime('%H:%M')}</td>"
                    f"<td>{appointment.doctor.name}</td>"
                    f"<td>{appointment.doctor.department.name if appointment.doctor.department else ''}</td></tr>"
                )
                for appointment in upcoming_appointments
            ]
        )

        html = (
            "<h2>MediSync Appointment Reminder</h2>"
            f"<p>Dear {patient.name}, you have {len(upcoming_appointments)} appointment(s) scheduled in the next 24 hours.</p>"
            "<table border='1' cellpadding='8' cellspacing='0'>"
            "<tr><th>Date</th><th>Time</th><th>Doctor</th><th>Department</th></tr>"
            f"{rows}</table>"
        )

        try:
                                                                                        
            delivered = send_email(
                recipient,
                "MediSync appointments in the next 24 hours",
                html,
            )
            if not delivered:
                logger.warning("Reminder email could not be delivered to %s", recipient)
                continue
        except Exception as error:
                                                                                                 
            logger.exception("Failed to send daily reminder email to %s: %s", recipient, error)
            continue

        for appointment in upcoming_appointments:
            push_notification(
                patient.user_id,
                "Appointment reminder",
                "Your appointment reminder has been sent.",
                "reminder",
                {"appointment_id": appointment.id},
            )

        sent += len(upcoming_appointments)

    logger.info("Daily reminder task notified %s appointments.", sent)
    return {"patients_notified": sent}


@celery_app.task(name="backend.tasks.scheduled_tasks.generate_monthly_reports_task")
def generate_monthly_reports_task():
    today = date.today()
    previous_month_start = today.replace(day=1)
    previous_month_end = today

    doctors = Doctor.query.options(joinedload(Doctor.user), joinedload(Doctor.department)).all()
    generated = 0

    for doctor in doctors:
        if doctor.user is None:
            logger.info("Skipping monthly report for doctor %s because no user account is linked.", doctor.id)
            continue
        if is_user_blacklisted(doctor.user_id):
            logger.info("Skipping monthly report for blacklisted doctor %s.", doctor.id)
            continue

        appointments = (
            Appointment.query.options(
                joinedload(Appointment.patient).joinedload(Patient.user),
                joinedload(Appointment.treatment),
            ).filter(
                Appointment.doctor_id == doctor.id,
                Appointment.date >= previous_month_start,
                Appointment.date <= previous_month_end,
            )
            .order_by(Appointment.date.asc(), Appointment.time.asc())
            .all()
        )

        if not appointments:
            continue

        booked_count = sum(1 for a in appointments if a.status == "Booked")
        completed_count = sum(1 for a in appointments if a.status == "Completed")
        cancelled_count = sum(1 for a in appointments if a.status == "Cancelled")

        rows = "".join(
            [
                (
                    f"<tr><td>{a.date.isoformat()}</td>"
                    f"<td>{a.time.strftime('%H:%M')}</td>"
                    f"<td>{a.patient.name if a.patient else ''}</td>"
                    f"<td>{a.status}</td>"
                    f"<td>{a.treatment.diagnosis if a.treatment else ''}</td>"
                    f"<td>{a.treatment.prescription if a.treatment else ''}</td>"
                    f"<td>{a.treatment.notes if a.treatment else ''}</td></tr>"
                )
                for a in appointments
            ]
        )

                                                                                                   
        html = (
            "<html><body style='font-family: Arial, sans-serif;'>"
            f"<h1>MediSync Monthly Report: {doctor.name}</h1>"
            f"<p><strong>Department:</strong> {doctor.department.name if doctor.department else ''}</p>"
            f"<p><strong>Reporting period:</strong> {previous_month_start} to {previous_month_end}</p>"
            f"<p><strong>Total appointments:</strong> {len(appointments)}</p>"
            f"<p><strong>Booked:</strong> {booked_count} | <strong>Completed:</strong> {completed_count} | <strong>Cancelled:</strong> {cancelled_count}</p>"
            "<table border='1' cellpadding='8' cellspacing='0' style='border-collapse: collapse; width: 100%;'>"
            "<tr><th>Date</th><th>Time</th><th>Patient</th><th>Status</th><th>Diagnosis</th><th>Prescription</th><th>Notes</th></tr>"
            f"{rows}</table>"
            "</body></html>"
        )

        report_path = current_app.config["EXPORT_DIR"] / (
            f"doctor_{doctor.id}_monthly_report_{previous_month_start.strftime('%Y_%m')}.html"
        )

        if is_user_blacklisted(doctor.user_id):
            logger.info("Skipping monthly report file generation for blacklisted doctor %s.", doctor.id)
            continue

        report_path.write_text(html, encoding="utf-8")

        recipient = doctor.user.email
        if is_user_blacklisted(doctor.user_id):
            logger.info("Skipping monthly report delivery for blacklisted doctor %s.", doctor.id)
            continue
        if not doctor.user.is_active:
            logger.info("Skipping monthly report email for inactive doctor %s.", doctor.id)
            continue
        if not recipient:
            logger.info("Skipping monthly report email for doctor %s because no email is set.", doctor.id)
            continue

        try:
                                                                                        
            delivered = send_email(
                recipient,
                "MediSync monthly doctor report",
                html,
            )
            if not delivered:
                logger.warning("Monthly report email could not be delivered to %s", recipient)
                continue
        except Exception as error:
                                                                             
            logger.exception("Failed to send monthly report email to %s: %s", recipient, error)
            continue

        push_notification(
            doctor.user_id,
            "Monthly report generated",
            "Your monthly doctor report has been generated and delivered.",
            "info",
            {"path": str(report_path)},
        )

        generated += 1

    return {"reports_generated": generated}
