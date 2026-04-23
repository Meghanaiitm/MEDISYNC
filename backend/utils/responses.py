from flask import jsonify


def success_response(data=None, message="Success", status=200):
    return jsonify({"message": message, "data": data}), status


def error_response(message, status=400, errors=None):
    return jsonify({"message": message, "errors": errors or []}), status
