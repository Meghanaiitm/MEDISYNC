from sqlalchemy import inspect, or_, text

from backend.extensions import db
from backend.models import Department, User


DEFAULT_DEPARTMENTS = [
    {
        "name": "Cardiology",
        "description": "Cardiac diagnostics, consultation, and long-term heart care.",
    },
    {
        "name": "Neurology",
        "description": "Diagnosis and treatment planning for neurological conditions.",
    },
    {
        "name": "Orthopedics",
        "description": "Bone, joint, muscle, and mobility care services.",
    },
    {
        "name": "Pediatrics",
        "description": "Primary and specialty care for infants, children, and adolescents.",
    },
    {
        "name": "General Medicine",
        "description": "Day-to-day consultations, preventive care, and routine health follow-up.",
    },
]


def bootstrap_database():
    db.create_all()
                                                                   
    _ensure_user_email_column()
                                                                      
    _ensure_user_is_active_column()
    _ensure_user_blacklist_reason_column()
    _ensure_appointment_result_column()
    _backfill_user_emails()
    _seed_admin()
    _seed_departments()


def reset_database():
    db.session.execute(text("DELETE FROM treatments"))
    db.session.execute(text("DELETE FROM appointments"))
    db.session.execute(text("DELETE FROM doctor_availabilities"))
    db.session.execute(text("DELETE FROM doctors"))
    db.session.execute(text("DELETE FROM patients"))
    db.session.execute(text("DELETE FROM users"))

    sqlite_sequence_exists = db.session.execute(
        text("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'"),
    ).scalar()
    if sqlite_sequence_exists:
        for table_name in (
            "users",
            "doctors",
            "patients",
            "appointments",
            "doctor_availabilities",
            "treatments",
        ):
            db.session.execute(
                text("DELETE FROM sqlite_sequence WHERE name = :table_name"),
                {"table_name": table_name},
            )

    Department.query.filter(~Department.name.in_(["Cardiology", "Oncology", "General"])).delete(
        synchronize_session=False,
    )
    db.session.commit()

    _seed_admin(password="admin")
    _seed_departments(
        [
            {
                "name": "Cardiology",
                "description": "Cardiac diagnostics, consultation, and long-term heart care.",
            },
            {
                "name": "Oncology",
                "description": "Cancer screening, treatment planning, and coordinated oncology care.",
            },
            {
                "name": "General",
                "description": "Primary consultations, routine care, and day-to-day medical follow-up.",
            },
        ]
    )


def _ensure_user_blacklist_reason_column():
    inspector = inspect(db.engine)
    column_names = {column["name"] for column in inspector.get_columns("users")}
    if "blacklist_reason" in column_names:
        return

    db.session.execute(text("ALTER TABLE users ADD COLUMN blacklist_reason VARCHAR"))
    db.session.commit()


def _ensure_user_email_column():
    inspector = inspect(db.engine)
    column_names = {column["name"] for column in inspector.get_columns("users")}
    if "email" in column_names:
        return

                                                                   
    db.session.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR(120)"))
    db.session.commit()


def _ensure_user_is_active_column():
    inspector = inspect(db.engine)
    column_names = {column["name"] for column in inspector.get_columns("users")}
    if "is_active" in column_names:
        return

                                                                                  
    db.session.execute(text("ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT 1"))
    db.session.commit()


def _ensure_appointment_result_column():
    inspector = inspect(db.engine)
    column_names = {column["name"] for column in inspector.get_columns("appointments")}
    if "result" in column_names:
        return

    db.session.execute(text("ALTER TABLE appointments ADD COLUMN result VARCHAR"))
    db.session.commit()


def _seed_admin(password="123"):
    admin = User.query.filter_by(username="admin").first()
    if admin:
        if not admin.email:
                                                                                     
            admin.email = _default_email(admin.username)
            db.session.commit()
        return

                                                                          
    admin = User(username="admin", email=_default_email("admin"), role="admin")
    admin.set_password(password)
    db.session.add(admin)
    db.session.commit()


def _seed_departments(departments=None):
    departments = departments or DEFAULT_DEPARTMENTS
    existing_names = {department.name for department in Department.query.all()}
    created = False

    for item in departments:
        if item["name"] in existing_names:
            continue
        db.session.add(Department(**item))
        created = True

    if created:
        db.session.commit()


def _backfill_user_emails():
    users = User.query.filter(
        or_(User.email.is_(None), User.email == "")
    ).all()

    if not users:
        return

    for user in users:
                                                                                     
        user.email = _default_email(user.username)

    db.session.commit()


def _default_email(username):
    return f"{username}@gmail.com"
