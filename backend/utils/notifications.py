import json
from datetime import datetime
from uuid import uuid4

from backend.extensions import redis_store


def push_notification(user_id, title, message, notification_type="info", metadata=None):
    payload = {
        "id": uuid4().hex,
        "title": title,
        "message": message,
        "type": notification_type,
        "metadata": metadata or {},
        "created_at": datetime.utcnow().isoformat(timespec="seconds"),
    }
    client = redis_store.get_client()
    key = _notification_key(user_id)
    client.lpush(key, json.dumps(payload))
    client.ltrim(key, 0, 49)
    return payload


def list_notifications(user_id, limit=20):
    client = redis_store.get_client()
    items = client.lrange(_notification_key(user_id), 0, max(limit - 1, 0))
    return [json.loads(item) for item in items]


def _notification_key(user_id):
    return f"notifications:{user_id}"
