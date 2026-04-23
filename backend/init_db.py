from backend.app import create_app
from backend.services.bootstrap_service import bootstrap_database


app = create_app()


if __name__ == "__main__":
    with app.app_context():
        bootstrap_database()
    print("MediSync database initialized with default admin and departments.")
