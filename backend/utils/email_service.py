import logging

from flask_mail import Message

from backend.extensions import mail


logger = logging.getLogger(__name__)


def send_email(to, subject, body, attachments=None):
    try:
        msg = Message(
            subject=subject,
            recipients=[to]
        )

        msg.body = body
        if "<" in body and ">" in body:
            msg.html = body

                                  
        if attachments:
            for filename, content_type, data in attachments:
                msg.attach(filename, content_type, data)

        mail.send(msg)
        return True

    except Exception as e:
        print("Email error:", str(e))
        logger.exception("Email error")
        return False
