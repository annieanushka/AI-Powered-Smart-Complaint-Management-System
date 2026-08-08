# AI-Powered Complaint Management System

A web-based application for automating and improving complaint handling in organizations.

## Features

- **User Registration & Tracking**: Users can submit complaints and track their status in real-time.
- **AI-Powered Categorization**: Automatically categorizes complaints into Academic, Facilities, IT Support, Financial, or General.
- **Priority Prediction**: Predicts priority based on keywords (High, Medium, Low).
- **Smart Assignment**: Assigns complaints to appropriate staff based on category.
- **Multi-Role Dashboard**: Separate interfaces for Students, Staff, and Admins.
- **Real-Time Updates**: Status updates reflect immediately across the system.

## Tech Stack

- **Backend**: Flask (Python)
- **Database**: AWS DynamoDB
- **Frontend**: HTML, CSS, JavaScript
- **AI**: Keyword-based classification (can be extended with ML models)

## Setup

1. Install dependencies:
   ```
   pip install -r backend/requirements.txt
   ```

2. Configure AWS credentials for DynamoDB access.

3. Create a DynamoDB table named 'complaints' with primary key 'complaintId' (String).

4. Run the backend:
   ```
   cd backend
   python app.py
   ```

5. Open the application in your browser:
   ```
   http://127.0.0.1:5000
   ```

6. The application will be running at:
   - App: http://127.0.0.1:5000
   - Backend status endpoint: http://127.0.0.1:5000/status

## Login Credentials

- **Admin**
  - Email: `admin@bvrithyderabad.edu.in`
  - Password: `PortalAdmin@123`
- **Staff**
  - Use a valid staff email from the DynamoDB `staff` table
  - Password: `Admin@123`
- **Student**
  - Use a valid student email in the format `24wh5a0504@bvrithyderabad.edu.in`
  - Password: your roll number part before `@`

## Important Note

- Do not open `frontend/index.html` directly with `file:///...`
- The frontend is now served by Flask, so running `backend/app.py` is enough

## Usage

- **Students**: Login as student, submit complaints, track status.
- **Staff**: Login as staff, view assigned complaints, update status.
- **Admins**: Login as admin, view all complaints, manage statuses.

## Future Enhancements

- Integrate with actual AI/ML models for better categorization.
- Add user authentication with AWS Cognito.
- Implement notifications via email/SMS.
- Add analytics dashboard.
