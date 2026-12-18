import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import emails
import jwt
from jinja2 import Template
from jwt.exceptions import InvalidTokenError
from sqlmodel import Session

from app import crud
from app.core import security
from app.core.config import settings
from app.models import User

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

EMAIL_LOGO = Path(__file__).parent / "email-assets" / "tahona-logo.png"


@dataclass
class EmailData:
    html_content: str
    subject: str


def render_email_template(*, template_name: str, context: dict[str, Any]) -> str:
    template_str = (
        Path(__file__).parent / "email-templates" / template_name
    ).read_text()
    template: Template = Template(template_str)
    html_content = template.render(context)
    return html_content


def send_email(
    *,
    email_to: str,
    subject: str = "",
    html_content: str = "",
) -> None:
    assert settings.emails_enabled, "no provided configuration for email variables"
    assert settings.EMAILS_FROM_EMAIL  # For type checker
    message = emails.message.Message(
        subject=subject,
        html=html_content,
        mail_from=(settings.EMAILS_FROM_NAME, settings.EMAILS_FROM_EMAIL),
    )
    # Las plantillas lo piden como cid:tahona-logo.png. Va adjunto porque, si
    # Gmail lo bajara de la app, el WAF (solo CO) lo bloquearía y la réplica despertaría
    message.attach(
        data=EMAIL_LOGO.read_bytes(),
        filename=EMAIL_LOGO.name,
        content_disposition="inline",
    )
    smtp_options = {"host": settings.SMTP_HOST, "port": settings.SMTP_PORT}
    if settings.SMTP_TLS:
        smtp_options["tls"] = True
    elif settings.SMTP_SSL:
        smtp_options["ssl"] = True
    if settings.SMTP_USER:
        smtp_options["user"] = settings.SMTP_USER
    if settings.SMTP_PASSWORD:
        smtp_options["password"] = settings.SMTP_PASSWORD
    response = message.send(to=email_to, smtp=smtp_options)
    # La librería no lanza excepción si el SMTP falla (fail_silently): sin este
    # error, Sentry (WARNING o más) no se entera, por ejemplo, de que Gmail
    # revocó la contraseña de aplicación
    if not response.success:
        logger.error("No se pudo enviar el correo: %s %s", response, response.error)
    else:
        logger.info(f"send email result: {response}")


def generate_test_email(email_to: str) -> EmailData:
    project_name = settings.PROJECT_NAME
    subject = f"{project_name} - Correo de prueba"
    html_content = render_email_template(
        template_name="test_email.html",
        context={"project_name": settings.PROJECT_NAME, "email": email_to},
    )
    return EmailData(html_content=html_content, subject=subject)


def generate_reset_password_email(email_to: str, email: str, token: str) -> EmailData:
    project_name = settings.PROJECT_NAME
    subject = f"{project_name} - Recuperar la contraseña de {email}"
    link = f"{settings.FRONTEND_HOST}/reset-password?token={token}"
    html_content = render_email_template(
        template_name="reset_password.html",
        context={
            "project_name": settings.PROJECT_NAME,
            "username": email,
            "email": email_to,
            "valid_hours": settings.EMAIL_RESET_TOKEN_EXPIRE_HOURS,
            "link": link,
        },
    )
    return EmailData(html_content=html_content, subject=subject)


# No lleva la contraseña: un correo puede reenviarse o quedar guardado en muchos
# sitios. La entrega la administración.
def generate_new_account_email(email_to: str, username: str) -> EmailData:
    project_name = settings.PROJECT_NAME
    subject = f"{project_name} - Nueva cuenta para {username}"
    html_content = render_email_template(
        template_name="new_account.html",
        context={
            "project_name": settings.PROJECT_NAME,
            "username": username,
            "email": email_to,
            "link": settings.FRONTEND_HOST,
        },
    )
    return EmailData(html_content=html_content, subject=subject)


def generate_password_reset_token(user: User) -> str:
    delta = timedelta(hours=settings.EMAIL_RESET_TOKEN_EXPIRE_HOURS)
    now = datetime.now(UTC)
    expires = now + delta
    exp = expires.timestamp()
    encoded_jwt = jwt.encode(
        {"exp": exp, "nbf": now, "sub": user.email},
        # Misma clave que la sesión (security.clave_de): al cambiar la contraseña
        # el enlace deja de valer, así no se usa dos veces ni sirve si quedó en
        # los logs. No se confunde con un token de sesión: aquí sub es el correo
        # y allí el id
        security.clave_de(user.hashed_password, user.version_sesion),
        algorithm=security.ALGORITHM,
    )
    return encoded_jwt


def verify_password_reset_token(*, session: Session, token: str) -> User | None:
    try:
        # Primero se lee el correo sin verificar, para saber con qué clave verificar
        email = jwt.decode(token, options={"verify_signature": False})["sub"]
        user = crud.get_user_by_email(session=session, email=str(email))
        if not user:
            return None
        jwt.decode(
            token,
            security.clave_de(user.hashed_password, user.version_sesion),
            algorithms=[security.ALGORITHM],
        )
        return user
    except InvalidTokenError, KeyError:
        return None
