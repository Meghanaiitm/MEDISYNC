from pathlib import Path

from flask import Flask, jsonify, render_template
from flask_jwt_extended.exceptions import JWTExtendedException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from backend.config import Config
from backend.extensions import cors, db, jwt, mail, redis_store
from backend.routes.admin_routes import admin_bp
from backend.routes.auth_routes import auth_bp
from backend.routes.doctor_routes import doctor_bp
from backend.routes.patient_routes import patient_bp
from backend.services.bootstrap_service import bootstrap_database
from backend.utils.responses import error_response
from backend.utils.validation import ValidationError


def create_app():
    frontend_dir = Path(__file__).resolve().parent.parent / "frontend"
    app = Flask(
        __name__,
        template_folder=str(frontend_dir / "templates"),
        static_folder=str(frontend_dir / "static"),
        static_url_path="/static",
    )
    app.config.from_object(Config)
    _ensure_runtime_dirs(app)

    db.init_app(app)
    jwt.init_app(app)
    mail.init_app(app)
    cors.init_app(app, resources={r"/api/*": {"origins": "*"}})
    redis_store.init_app(app)

    _register_blueprints(app)
    _register_error_handlers(app)
    _register_jwt_handlers()
    _register_health_route(app)
    _register_frontend_routes(app)

    with app.app_context():
        bootstrap_database()
                   
                                     
                                                                           
                              

    return app


def _ensure_runtime_dirs(app):
    for key in ("DATA_DIR", "EXPORT_DIR", "MAIL_OUTPUT_DIR"):
        app.config[key].mkdir(parents=True, exist_ok=True)


def _register_blueprints(app):
    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(doctor_bp)
    app.register_blueprint(patient_bp)


def _register_error_handlers(app):
    @app.errorhandler(ValidationError)
    def handle_validation_error(error):
        return error_response(str(error), status=400)

    @app.errorhandler(IntegrityError)
    def handle_integrity_error(error):
        db.session.rollback()
        return error_response("The requested change conflicts with existing data.", status=409)

    @app.errorhandler(SQLAlchemyError)
    def handle_database_error(error):
        db.session.rollback()
        return error_response("A database error occurred while processing the request.", status=500)

    @app.errorhandler(JWTExtendedException)
    def handle_jwt_error(error):
        return error_response(str(error), status=401)


def _register_jwt_handlers():
    @jwt.unauthorized_loader
    def unauthorized_callback(message):
        return jsonify({"message": message, "errors": []}), 401

    @jwt.invalid_token_loader
    def invalid_token_callback(message):
        return jsonify({"message": message, "errors": []}), 401

    @jwt.expired_token_loader
    def expired_token_callback(_header, _payload):
        return jsonify({"message": "Token has expired.", "errors": []}), 401


def _register_health_route(app):
    @app.get("/api/health")
    def health():
        redis_status = "connected"
        try:
            redis_store.get_client().ping()
        except Exception:
            redis_status = "unavailable"

        db.session.execute(text("SELECT 1"))
        return jsonify(
            {
                "message": "MediSync backend is healthy.",
                "data": {
                    "database": "connected",
                    "redis": redis_status,
                },
            }
        )


def _register_frontend_routes(app):
                                                     
    @app.get("/")
    @app.get("/register")
    @app.get("/admin")
    @app.get("/doctor")
    @app.get("/patient")
    @app.get("/booking")
    @app.get("/history")
    def serve_frontend():
        return render_template("index.html")


app = create_app()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
