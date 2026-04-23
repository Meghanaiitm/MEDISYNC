import json

from flask import current_app

from backend.extensions import db, redis_store
from backend.models import User


BLACKLIST_SET_KEY = "security:blacklisted_users"


def get(key):
    return get_json(key)


def get_json(key):
    raw_value = redis_store.get_client().get(key)
    return json.loads(raw_value) if raw_value else None


def set(key, value, ttl=None):
    set_json(key, value, ttl=ttl)


def set_json(key, value, ttl=None):
    redis_store.get_client().setex(
        key,
        ttl or current_app.config["CACHE_TTL_SECONDS"],
        json.dumps(value),
    )


def delete(key):
    redis_store.get_client().delete(key)


def delete_pattern(pattern):
    client = redis_store.get_client()
    keys = list(client.scan_iter(match=pattern))
    if keys:
        client.delete(*keys)


def is_user_blacklisted(user_id):
    client = redis_store.get_client()
    if client.sismember(BLACKLIST_SET_KEY, str(user_id)):
        return True

    user = db.session.get(User, user_id)
    return bool(user and user.blacklist_reason)


def set_user_blacklist(user_id, active):
    client = redis_store.get_client()
    if active:
        client.sadd(BLACKLIST_SET_KEY, str(user_id))
    else:
        client.srem(BLACKLIST_SET_KEY, str(user_id))


def list_blacklisted_user_ids():
    redis_blacklisted = {int(user_id) for user_id in redis_store.get_client().smembers(BLACKLIST_SET_KEY)}
    database_blacklisted = {
        user.id
        for user in User.query.filter(User.blacklist_reason.isnot(None)).all()
        if user.blacklist_reason
    }
    return redis_blacklisted | database_blacklisted


def doctor_dashboard_cache_key(user_id):
    return f"doctor_dashboard:{user_id}"


def doctor_availability_cache_key(user_id):
    return f"doctor_availability:{user_id}"


def patient_dashboard_cache_key(user_id):
    return f"patient_dashboard:{user_id}"


def patient_history_cache_key(user_id):
    return f"patient_history:{user_id}"
