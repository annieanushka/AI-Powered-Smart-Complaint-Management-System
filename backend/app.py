from pathlib import Path
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import boto3
import uuid
import re
from datetime import datetime, timezone
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError
from boto3.dynamodb.conditions import Attr

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

app = Flask(__name__)
CORS(app)

AWS_REGION = "ap-south-1"
TABLE_NAME = "complaints"
STAFF_TABLE_NAME = "staff"
STAFF_TABLE_PRIMARY_KEY = "staffId"
COLLEGE_DOMAIN = "bvrithyderabad.edu.in"
DEPARTMENTS = [
    "Academic",
    "Hostel",
    "Transport",
    "Library",
    "Canteen",
    "Infrastructure"
]
STATUS_FLOW = ["Open", "In Progress", "Resolved"]

dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
table = dynamodb.Table(TABLE_NAME)
staff_table = dynamodb.Table(STAFF_TABLE_NAME)

STUDENT_EMAIL_PATTERN = re.compile(
    rf"^\d{{2}}[A-Za-z]{{2}}\d[A-Za-z]\d{{4}}@{re.escape(COLLEGE_DOMAIN)}$",
    re.IGNORECASE
)
STAFF_EMAIL_PATTERN = re.compile(
    rf"^(academic|hostel|transport|library|canteen|infrastructure|it)\.staff@{re.escape(COLLEGE_DOMAIN)}$",
    re.IGNORECASE
)
ADMIN_EMAIL_PATTERN = re.compile(
    rf"^admin@{re.escape(COLLEGE_DOMAIN)}$",
    re.IGNORECASE
)
STAFF_FIXED_PASSWORD = "Admin@123"
ADMIN_FIXED_PASSWORD = "admin@123"


def get_item_value(item, *preferred_keys):
    for key in preferred_keys:
        value = item.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
        if value not in (None, ""):
            return value

    normalized_lookup = {
        re.sub(r"[^a-z0-9]", "", str(key).lower()): value
        for key, value in item.items()
    }

    for key in preferred_keys:
        normalized_key = re.sub(r"[^a-z0-9]", "", key.lower())
        value = normalized_lookup.get(normalized_key)
        if isinstance(value, str) and value.strip():
            return value.strip()
        if value not in (None, ""):
            return value

    return ""


def categorize(text):
    text = (text or "").lower()

    if re.search(r"wifi|internet|network|lab|system", text):
        return "Infrastructure"
    if re.search(r"food|canteen|mess", text):
        return "Canteen"
    if re.search(r"book|library", text):
        return "Library"
    if re.search(r"bus|transport", text):
        return "Transport"
    if re.search(r"exam|faculty|teacher|classroom|attendance", text):
        return "Academic"
    if re.search(r"room|hostel|water|warden", text):
        return "Hostel"
    return "General"


def priority(text):
    text = (text or "").lower()

    high_keywords = [
        "urgent", "emergency", "critical", "serious",
        "not working", "breakdown", "down", "broken",
        "no internet", "wifi issue", "wifi not working"
    ]
    medium_keywords = [
        "important", "issue", "problem", "slow", "delay",
        "not working properly", "bad"
    ]

    for word in high_keywords:
        if word in text:
            return "High"

    for word in medium_keywords:
        if word in text:
            return "Medium"

    return "Low"


def normalize_student_email(identifier):
    value = (identifier or "").strip().lower()
    if STUDENT_EMAIL_PATTERN.fullmatch(value):
        return value
    return None


def normalize_staff_email(identifier):
    value = (identifier or "").strip().lower()
    match = STAFF_EMAIL_PATTERN.fullmatch(value)
    if not match:
        return None, None

    department_key = match.group(1).lower()
    if department_key == "it":
        department_key = "infrastructure"

    department = department_key.capitalize()
    return value, department


def normalize_department_name(value):
    cleaned = (value or "").strip().lower()
    if not cleaned:
        return ""

    aliases = {
        "it": "Infrastructure",
        "infrastructure": "Infrastructure",
        "academic": "Academic",
        "hostel": "Hostel",
        "transport": "Transport",
        "library": "Library",
        "canteen": "Canteen"
    }
    return aliases.get(cleaned, cleaned.capitalize())


def get_staff_record(email):
    normalized_email = (email or "").strip().lower()
    if not normalized_email:
        return None

    try:
        response = staff_table.get_item(Key={STAFF_TABLE_PRIMARY_KEY: normalized_email})
        item = response.get("Item")
        if item:
            return item
    except ClientError:
        pass

    scan_kwargs = {}
    while True:
        try:
            response = staff_table.scan(**scan_kwargs)
        except ClientError:
            break

        items = response.get("Items", [])
        for item in items:
            candidate_values = [
                (item.get("staffId") or "").strip().lower(),
                (item.get("email") or "").strip().lower(),
                (item.get("staffEmail") or "").strip().lower(),
                (item.get("staff_id") or "").strip().lower()
            ]
            if normalized_email in candidate_values:
                return item

        last_key = response.get("LastEvaluatedKey")
        if not last_key:
            break

        scan_kwargs["ExclusiveStartKey"] = last_key

    return None


def serialize_staff(item):
    email = str(get_item_value(
        item,
        "email",
        "staffEmail",
        "staff_id",
        "staffId"
    )).strip().lower()

    department = normalize_department_name(str(get_item_value(
        item,
        "department",
        "assignedDepartment"
    )))

    name = str(get_item_value(
        item,
        "name",
        "staffName"
    ) or email.split("@")[0]).strip()

    return {
        "email": email,
        "name": name,
        "department": department
    }


def scan_staff():
    staff_members = []
    seen = set()

    scan_kwargs = {}
    while True:
        response = staff_table.scan(**scan_kwargs)

        for item in response.get("Items", []):
            staff_member = serialize_staff(item)
            email = staff_member["email"]
            department = staff_member["department"]

            if not email or department not in DEPARTMENTS or email in seen:
                continue

            seen.add(email)
            staff_members.append(staff_member)

        last_key = response.get("LastEvaluatedKey")
        if not last_key:
            break

        scan_kwargs["ExclusiveStartKey"] = last_key

    return sorted(staff_members, key=lambda member: (member["department"], member["name"], member["email"]))


def validate_staff_login(email, expected_department, password):
    record = get_staff_record(email)
    if not record:
        return None, "Staff account not found in DynamoDB staff table."

    stored_email = str(get_item_value(
        record,
        "email",
        "staffEmail",
        "staff_id",
        "staffId"
    )).strip().lower()

    if stored_email != email:
        return None, "Staff email mismatch in staff table."

    record_department = normalize_department_name(str(get_item_value(
        record,
        "department",
        "assignedDepartment"
    )))

    if record_department and record_department != expected_department:
        return None, "Staff department does not match the login email."

    staff_name = str(get_item_value(
        record,
        "name",
        "staffName"
    ) or email.split("@")[0])

    return {
        "email": stored_email,
        "name": staff_name,
        "department": record_department or expected_department
    }, None


def normalize_admin_email(identifier):
    value = (identifier or "").strip().lower()
    if ADMIN_EMAIL_PATTERN.fullmatch(value):
        return value
    return None


def get_student_roll_from_email(email):
    normalized_email = normalize_student_email(email)
    if not normalized_email:
        return None
    return normalized_email.split("@")[0]


def serialize_complaint(item):
    return {
        "complaintId": item.get("complaintId", ""),
        "studentName": item.get("studentName", ""),
        "email": item.get("email", ""),
        "title": item.get("title", ""),
        "description": item.get("description", ""),
        "department": item.get("department", ""),
        "category": item.get("category", "General"),
        "priority": item.get("priority", "Low"),
        "status": item.get("status", "Open"),
        "assignedDepartment": item.get("assignedDepartment", ""),
        "assignedTo": item.get("assignedTo", ""),
        "assignedStaffName": item.get("assignedStaffName", ""),
        "createdAt": item.get("createdAt", "")
    }


def scan_complaints():
    complaints = []
    scan_kwargs = {}

    while True:
        response = table.scan(**scan_kwargs)
        complaints.extend(
            serialize_complaint(item) for item in response.get("Items", [])
        )

        last_key = response.get("LastEvaluatedKey")
        if not last_key:
            break

        scan_kwargs["ExclusiveStartKey"] = last_key

    return complaints


def get_complaint(cid):
    response = table.get_item(Key={"complaintId": cid})
    return response.get("Item")


def check_database_connection():
    try:
        status = table.table_status
        staff_status = staff_table.table_status
        return {
            "connected": True,
            "service": "dynamodb",
            "region": AWS_REGION,
            "table": TABLE_NAME,
            "staffTable": STAFF_TABLE_NAME,
            "tableStatus": status,
            "staffTableStatus": staff_status,
            "message": "DynamoDB connection is working."
        }, 200
    except NoCredentialsError:
        return {
            "connected": False,
            "service": "dynamodb",
            "region": AWS_REGION,
            "table": TABLE_NAME,
            "error": "missing_credentials",
            "message": "AWS credentials not found. Configure AWS credentials on this machine."
        }, 500
    except ClientError as err:
        error_code = err.response.get("Error", {}).get("Code", "client_error")
        message = err.response.get("Error", {}).get("Message", str(err))
        return {
            "connected": False,
            "service": "dynamodb",
            "region": AWS_REGION,
            "table": TABLE_NAME,
            "error": error_code,
            "message": message
        }, 500
    except BotoCoreError as err:
        return {
            "connected": False,
            "service": "dynamodb",
            "region": AWS_REGION,
            "table": TABLE_NAME,
            "error": "boto_error",
            "message": str(err)
        }, 500


@app.route("/")
def frontend_home():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/assets/<path:filename>")
def frontend_assets(filename):
    return send_from_directory(FRONTEND_DIR, filename)


@app.route("/status")
def home():
    db_status, status_code = check_database_connection()
    return jsonify({
        "message": "Backend Running",
        "database": db_status
    }), status_code


@app.route("/health", methods=["GET"])
def health():
    db_status, status_code = check_database_connection()
    return jsonify({
        "backend": "ok" if db_status["connected"] else "degraded",
        "database": db_status
    }), status_code


@app.route("/meta", methods=["GET"])
def meta():
    return jsonify({
        "departments": DEPARTMENTS,
        "statuses": STATUS_FLOW,
        "collegeDomain": COLLEGE_DOMAIN
    })


@app.route("/staff", methods=["GET"])
def get_staff():
    try:
        return jsonify(scan_staff())
    except (ClientError, BotoCoreError) as err:
        return jsonify({
            "message": "Unable to load staff records from DynamoDB.",
            "error": str(err)
        }), 500


@app.route("/login", methods=["POST"])
def login():
    data = request.json or {}
    role = (data.get("role") or "").strip().lower()
    identifier = data.get("identifier", "")
    password = (data.get("password") or "").strip()

    if role not in {"student", "staff", "admin"}:
        return jsonify({
            "success": False,
            "message": "Select a valid role."
        }), 400

    if role == "student":
        email = normalize_student_email(identifier)
        if not email:
            return jsonify({
                "success": False,
                "message": "Please enter a valid student login ID."
            }), 400

        expected_password = get_student_roll_from_email(email)
        if password.lower() != expected_password:
            return jsonify({
                "success": False,
                "message": "Incorrect password. Please enter your roll number as the password."
            }), 400

        return jsonify({
            "success": True,
            "role": "student",
            "email": email,
            "name": email.split("@")[0],
            "message": "Student login successful."
        })

    if role == "staff":
        email, department = normalize_staff_email(identifier)
        if not email:
            return jsonify({
                "success": False,
                "message": "Please enter a valid staff login ID."
            }), 400

        if password != STAFF_FIXED_PASSWORD:
            return jsonify({
                "success": False,
                "message": "Incorrect password. Please enter the authorized staff password."
            }), 400

        staff_user, error_message = validate_staff_login(email, department, password)
        if error_message:
            return jsonify({
                "success": False,
                "message": error_message
            }), 400

        return jsonify({
            "success": True,
            "role": "staff",
            "email": staff_user["email"],
            "name": staff_user["name"],
            "department": staff_user["department"],
            "message": "Staff login successful."
        })

    email = normalize_admin_email(identifier)
    if not email:
        return jsonify({
            "success": False,
            "message": "Please enter a valid administrator login ID."
        }), 400

    if password != ADMIN_FIXED_PASSWORD:
        return jsonify({
            "success": False,
            "message": "Incorrect password. Please enter the authorized admin password."
        }), 400

    return jsonify({
        "success": True,
        "role": "admin",
        "email": email,
        "name": "admin",
        "message": "Admin login successful."
    })


@app.route("/submit", methods=["POST"])
def submit():
    data = request.json or {}

    title = (data.get("title") or "").strip()
    desc = (data.get("description") or "").strip()
    student_name = (data.get("studentName") or "").strip()
    department = (data.get("department") or "").strip()
    normalized_email = normalize_student_email(data.get("email", ""))

    if not normalized_email:
        return jsonify({"message": "A valid student email is required."}), 400

    if not title or not desc or not student_name:
        return jsonify({"message": "Title, description, and roll number are required."}), 400

    complaint_department = department if department in DEPARTMENTS else categorize(f"{title} {desc}")

    item = {
        "complaintId": str(uuid.uuid4()),
        "studentName": student_name,
        "email": normalized_email,
        "title": title,
        "description": desc,
        "department": complaint_department,
        "category": categorize(f"{title} {desc}"),
        "priority": priority(f"{title} {desc}"),
        "status": "Open",
        "assignedDepartment": "",
        "assignedTo": "",
        "assignedStaffName": "",
        "createdAt": datetime.now(timezone.utc).isoformat()
    }

    try:
        table.put_item(Item=item)
    except (ClientError, BotoCoreError) as err:
        return jsonify({
            "message": "Unable to submit complaint to DynamoDB.",
            "error": str(err)
        }), 500

    return jsonify({
        "message": "Complaint submitted",
        "complaintId": item["complaintId"]
    })


@app.route("/complaints", methods=["GET"])
def get_complaints():
    try:
        return jsonify(scan_complaints())
    except (ClientError, BotoCoreError) as err:
        return jsonify({
            "message": "Unable to load complaints from DynamoDB.",
            "error": str(err)
        }), 500


@app.route("/assign/<cid>", methods=["PUT"])
def assign(cid):
    data = request.json or {}
    department = (data.get("assignedDepartment") or "").strip()
    assigned_to = (data.get("assignedTo") or "").strip().lower()

    if department not in DEPARTMENTS:
        return jsonify({"message": "Choose a valid department."}), 400

    if not assigned_to:
        return jsonify({"message": "Choose a staff member for the complaint."}), 400

    try:
        complaint = get_complaint(cid)
    except (ClientError, BotoCoreError) as err:
        return jsonify({
            "message": "Unable to load complaint from DynamoDB.",
            "error": str(err)
        }), 500

    if not complaint:
        return jsonify({"message": "Complaint not found."}), 404

    staff_record = get_staff_record(assigned_to)
    if not staff_record:
        return jsonify({"message": "Selected staff member was not found."}), 400

    staff_member = serialize_staff(staff_record)
    if staff_member["department"] != department:
        return jsonify({"message": "Selected staff member does not belong to that department."}), 400

    try:
        table.update_item(
            Key={"complaintId": cid},
            UpdateExpression="SET assignedDepartment = :dept, assignedTo = :assigned, assignedStaffName = :staff_name",
            ExpressionAttributeValues={
                ":dept": department,
                ":assigned": staff_member["email"],
                ":staff_name": staff_member["name"]
            },
            ConditionExpression=Attr("complaintId").exists()
        )
    except ClientError as err:
        if err.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return jsonify({"message": "Complaint not found."}), 404
        return jsonify({
            "message": "Unable to assign complaint.",
            "error": str(err)
        }), 500
    except BotoCoreError as err:
        return jsonify({
            "message": "Unable to assign complaint.",
            "error": str(err)
        }), 500

    return jsonify({"message": "Complaint assigned successfully."})


@app.route("/update/<cid>", methods=["PUT"])
def update(cid):
    data = request.json or {}
    status = (data.get("status") or "").strip()

    if status not in STATUS_FLOW:
        return jsonify({"message": "Choose a valid status."}), 400

    try:
        table.update_item(
            Key={"complaintId": cid},
            UpdateExpression="SET #status = :status",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={":status": status},
            ConditionExpression=Attr("complaintId").exists()
        )
    except ClientError as err:
        if err.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return jsonify({"message": "Complaint not found."}), 404
        return jsonify({
            "message": "Unable to update complaint status.",
            "error": str(err)
        }), 500
    except BotoCoreError as err:
        return jsonify({
            "message": "Unable to update complaint status.",
            "error": str(err)
        }), 500

    return jsonify({"message": "Updated"})


if __name__ == "__main__":
    app.run(debug=True)
