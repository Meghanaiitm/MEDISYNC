def serialize_department(department):
    return {
        "id": department.id,
        "name": department.name,
        "description": department.description,
    }


def serialize_doctor(doctor):
    return {
        "id": doctor.id,
        "user_id": doctor.user_id,
        "username": doctor.user.username if doctor.user else None,
                                                                              
        "email": doctor.user.email if doctor.user else None,
        "name": doctor.name,
        "department_id": doctor.department_id,
        "department": serialize_department(doctor.department) if doctor.department else None,
        "specialization": doctor.specialization,
        "experience_years": doctor.experience_years,
    }


def serialize_patient(patient):
    return {
        "id": patient.id,
        "user_id": patient.user_id,
        "username": patient.user.username if patient.user else None,
                                                                               
        "email": patient.user.email if patient.user else None,
        "name": patient.name,
        "age": patient.age,
        "contact": patient.contact,
    }


def serialize_availability(availability):
    return {
        "id": availability.id,
        "doctor_id": availability.doctor_id,
        "date": availability.date.isoformat(),
        "start_time": availability.start_time.strftime("%H:%M"),
        "end_time": availability.end_time.strftime("%H:%M"),
        "is_available": availability.is_available,
    }


def serialize_treatment(treatment):
    if not treatment:
        return None
    return {
        "id": treatment.id,
        "appointment_id": treatment.appointment_id,
        "diagnosis": treatment.diagnosis,
        "prescription": treatment.prescription,
        "notes": treatment.notes,
    }


def serialize_appointment(appointment):
    return {
        "id": appointment.id,
        "patient_id": appointment.patient_id,
        "doctor_id": appointment.doctor_id,
        "date": appointment.date.isoformat(),
        "time": appointment.time.strftime("%H:%M"),
        "status": appointment.status,
        "result": appointment.result,
        "doctor": serialize_doctor(appointment.doctor) if appointment.doctor else None,
        "patient": serialize_patient(appointment.patient) if appointment.patient else None,
        "treatment": serialize_treatment(appointment.treatment),
    }


def serialize_user(user):
    payload = {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
                                                                                         
        "is_active": user.is_active,
        "blacklist_reason": user.blacklist_reason,
    }
    if user.role == "doctor" and user.doctor_profile:
        payload["profile"] = serialize_doctor(user.doctor_profile)
    if user.role == "patient" and user.patient_profile:
        payload["profile"] = serialize_patient(user.patient_profile)
    return payload
