from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_mail import Mail
from flask_sqlalchemy import SQLAlchemy
from redis import Redis


db = SQLAlchemy()
jwt = JWTManager()
cors = CORS()
mail = Mail()


class RedisStore:
    def __init__(self):
        self.client = None

    def init_app(self, app):
        self.client = Redis.from_url(app.config["REDIS_URL"], decode_responses=True)
        app.extensions["redis_client"] = self.client

    def get_client(self):
        if self.client is None:
            raise RuntimeError("Redis has not been initialized.")
        return self.client


redis_store = RedisStore()
