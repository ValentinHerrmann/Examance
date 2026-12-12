"""Models package — import all for Alembic autogenerate discovery."""
from app.models.account_deletion_request import AccountDeletionRequest
from app.models.agent_token import AgentToken
from app.models.allowed_email_domain import AllowedEmailDomain
from app.models.audit_log import AuditLog
from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.criterion_sheet import CriterionSheet
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_statistics import ExamStatistics
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_group import ExerciseGroup
from app.models.exercise_resource import ExerciseResource
from app.models.exercise_score import ExerciseScore
from app.models.gradebook import GradeEntry, GradeItem
from app.models.grading_review import GradingReview
from app.models.key_envelope import KeyEnvelope
from app.models.layout_report import LayoutReport, LayoutReportFile
from app.models.logo import ExamLogo, TeacherLogo
from app.models.maintenance_window import MaintenanceWindow
from app.models.mfa_credential import MfaBackupCode, MfaCredential
from app.models.omr_template_pin import OmrTemplatePin
from app.models.omr_training_sample import OmrTrainingSample
from app.models.participation import ParticipationNote
from app.models.password_reset_token import PasswordResetToken
from app.models.refresh_token import RefreshToken
from app.models.registration_request import RegistrationRequest
from app.models.result_delivery import ResultDelivery
from app.models.result_share import ResultShare, ResultShareReview
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.models.team_signup import (
    TeamSignupClaim,
    TeamSignupCode,
    TeamSignupLink,
    TeamSignupSubmission,
)
from app.models.trash_item import TrashItem
from app.models.webauthn_credential import WebAuthnCredential

__all__ = [
    "CriterionSheet",
    "Teacher",
    "AgentToken",
    "PasswordResetToken",
    "RegistrationRequest",
    "AccountDeletionRequest",
    "AllowedEmailDomain",
    "RefreshToken",
    "Exam",
    "Course",
    "CourseEnrolment",
    "RosterStudent",
    "ResultShare",
    "ResultShareReview",
    "ResultDelivery",
    "Exercise",
    "ExerciseGroup",
    "ExamContribution",
    "ExerciseContribution",
    "ExerciseContributionResource",
    "ExerciseResource",
    "ExerciseScore",
    "GradeItem",
    "GradeEntry",
    "ParticipationNote",
    "GradingReview",
    "KeyEnvelope",
    "TeacherLogo",
    "ExamLogo",
    "MfaCredential",
    "MfaBackupCode",
    "ExamExercise",
    "ExamMcGroup",
    "StudentIdentity",
    "ScanSubmission",
    "AuditLog",
    "WebAuthnCredential",
    "OmrTemplatePin",
    "ExamStatistics",
    "ExamVersion",
    "OmrTrainingSample",
    "MaintenanceWindow",
    "LayoutReport",
    "LayoutReportFile",
    "TrashItem",
    "TeamSignupLink",
    "TeamSignupClaim",
    "TeamSignupCode",
    "TeamSignupSubmission",
]
