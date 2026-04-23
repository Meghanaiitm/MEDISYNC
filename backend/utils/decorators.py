from functools import wraps

from flask import g
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required

from backend.extensions import db
from backend.models import User
from backend.services.cache_service import is_user_blacklisted
from backend.utils.responses import error_response


def role_required(*roles):
    def decorator(func):
        @wraps(func)
        @jwt_required()
        def wrapped(*args, **kwargs):
            claims = get_jwt()
            user_id = int(get_jwt_identity())
            if claims.get("role") not in roles:
                return error_response("You do not have permission to perform this action.", status=403)
            if is_user_blacklisted(user_id):
                return error_response("This account has been blacklisted by the admin.", status=403)

            user = db.session.get(User, user_id)
            if user is None:
                return error_response("User account no longer exists.", status=404)
                                                                                            
            if not user.is_active:
                return error_response("This account has been deactivated by the admin.", status=403)

            g.current_user = user
            return func(*args, **kwargs)

        return wrapped

    return decorator
