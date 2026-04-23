from celery import Celery, Task
from celery.schedules import crontab
from backend.app import create_app

flask_app = create_app()
celery_app = Celery("medisync")


def _configure_celery():
    celery_app.conf.update(
        broker_url=flask_app.config["REDIS_URL"],
        result_backend=flask_app.config["REDIS_URL"],
        timezone=flask_app.config["CELERY_TIMEZONE"],
        broker_connection_retry_on_startup=True,
        task_serializer="json",
        result_serializer="json",
        accept_content=["json"],
        beat_schedule={
    "send-daily-reminders": {
        "task": "backend.tasks.scheduled_tasks.send_daily_reminders_task",
        "schedule": crontab(hour=22, minute=50),
    },
    "monthly-doctor-reports": {
        "task": "backend.tasks.scheduled_tasks.generate_monthly_reports_task",
        "schedule": crontab(day_of_month=9, hour=22, minute=50),
    },
        },
    )

    class FlaskTask(Task):
        def __call__(self, *args, **kwargs):
            with flask_app.app_context():
                return self.run(*args, **kwargs)

    celery_app.Task = FlaskTask


_configure_celery()

import backend.tasks.export_tasks
import backend.tasks.scheduled_tasks

                    
celery_app.autodiscover_tasks(["backend"])

__all__ = ("celery_app", "flask_app")
