import logging
import smtplib
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from emails.backend.response import SMTPResponse
from fastapi import HTTPException, Request
from fastapi.security import OAuth2PasswordRequestForm
from fastapi.testclient import TestClient
from pwdlib.hashers.bcrypt import BcryptHasher
from sqlmodel import Session

from app.api.routes import login
from app.core.config import settings
from app.core.security import (
    clave_de,
    create_access_token,
    get_password_hash,
    verify_password,
)
from app.crud import create_user, get_user_by_email
from app.main import FRONTEND_DIR, es_ruta_de_escaner, limpiar_peticion
from app.models import User, UserCreate
from app.utils import generate_password_reset_token, send_email
from tests.utils.user import create_random_user, user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def test_get_access_token(client: TestClient) -> None:
    login_data = {
        "username": settings.FIRST_SUPERUSER,
        "password": settings.FIRST_SUPERUSER_PASSWORD,
    }
    r = client.post(f"{settings.API_V1_STR}/login/access-token", data=login_data)
    tokens = r.json()
    assert r.status_code == 200
    assert "access_token" in tokens
    assert tokens["access_token"]


def test_get_access_token_incorrect_password(client: TestClient) -> None:
    login_data = {
        "username": settings.FIRST_SUPERUSER,
        "password": "incorrect",
    }
    r = client.post(f"{settings.API_V1_STR}/login/access-token", data=login_data)
    assert r.status_code == 400


def test_use_access_token(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    r = client.post(
        f"{settings.API_V1_STR}/login/test-token",
        headers=superuser_token_headers,
    )
    result = r.json()
    assert r.status_code == 200
    assert "email" in result


def test_recovery_password(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    with (
        patch("app.core.config.settings.SMTP_HOST", "smtp.example.com"),
        patch("app.core.config.settings.SMTP_USER", "admin@example.com"),
    ):
        email = "test@example.com"
        r = client.post(
            f"{settings.API_V1_STR}/password-recovery/{email}",
            headers=normal_user_token_headers,
        )
        assert r.status_code == 200
        assert r.json() == {
            "message": "Si ese correo está registrado, enviamos un enlace para recuperar la contraseña"
        }


def test_recovery_password_user_not_exits(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    email = "jVgQr@example.com"
    r = client.post(
        f"{settings.API_V1_STR}/password-recovery/{email}",
        headers=normal_user_token_headers,
    )
    # Should return 200 with generic message to prevent email enumeration attacks
    assert r.status_code == 200
    assert r.json() == {
        "message": "Si ese correo está registrado, enviamos un enlace para recuperar la contraseña"
    }


def test_recovery_password_sin_smtp_responde_503(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    # Sin correo configurado, avisar en vez de fallar con un 500
    with patch("app.core.config.settings.SMTP_HOST", None):
        r = client.post(
            f"{settings.API_V1_STR}/password-recovery/{settings.EMAIL_TEST_USER}",
            headers=normal_user_token_headers,
        )
    assert r.status_code == 503


def test_reset_password(client: TestClient, db: Session) -> None:
    email = random_email()
    password = random_lower_string()
    new_password = random_lower_string()

    user_create = UserCreate(
        email=email,
        full_name="Test User",
        password=password,
        is_active=True,
        is_superuser=False,
    )
    user = create_user(session=db, user_create=user_create)
    token = generate_password_reset_token(user=user)
    headers = user_authentication_headers(client=client, email=email, password=password)
    data = {"new_password": new_password, "token": token}

    r = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        headers=headers,
        json=data,
    )

    assert r.status_code == 200
    assert r.json() == {"message": "Contraseña actualizada"}

    db.refresh(user)
    verified, _ = verify_password(new_password, user.hashed_password)
    assert verified

    # El enlace deja de valer en cuanto cambia la contraseña: no se reutiliza
    r = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        json={"new_password": random_lower_string(), "token": token},
    )
    assert r.status_code == 400


def test_login_ignora_mayusculas_del_correo(client: TestClient, db: Session) -> None:
    email = f"Ana.{random_lower_string()}@example.com"
    password = random_lower_string()
    create_user(session=db, user_create=UserCreate(email=email, password=password))
    r = client.post(
        f"{settings.API_V1_STR}/login/access-token",
        data={"username": email.lower(), "password": password},
    )
    assert r.status_code == 200
    # Con la misma búsqueda, users.create_user rechaza el correo repetido
    assert get_user_by_email(session=db, email=email.upper())


def test_reset_password_invalid_token(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    data = {"new_password": "changethis", "token": "invalid"}
    r = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        headers=superuser_token_headers,
        json=data,
    )
    response = r.json()

    assert "detail" in response
    assert r.status_code == 400
    assert response["detail"] == "El enlace no es válido o ya venció"


def test_login_with_bcrypt_password_upgrades_to_argon2(
    client: TestClient, db: Session
) -> None:
    """Test that logging in with a bcrypt password hash upgrades it to argon2."""
    email = random_email()
    password = random_lower_string()

    # Create a bcrypt hash directly (simulating legacy password)
    bcrypt_hasher = BcryptHasher()
    bcrypt_hash = bcrypt_hasher.hash(password)
    assert bcrypt_hash.startswith("$2")  # bcrypt hashes start with $2

    user = User(email=email, hashed_password=bcrypt_hash, is_active=True)
    db.add(user)
    db.commit()
    db.refresh(user)

    assert user.hashed_password.startswith("$2")

    login_data = {"username": email, "password": password}
    r = client.post(f"{settings.API_V1_STR}/login/access-token", data=login_data)
    assert r.status_code == 200
    tokens = r.json()
    assert "access_token" in tokens

    db.refresh(user)

    # Verify the hash was upgraded to argon2
    assert user.hashed_password.startswith("$argon2")

    verified, updated_hash = verify_password(password, user.hashed_password)
    assert verified
    # Should not need another update since it's already argon2
    assert updated_hash is None


def test_login_with_argon2_password_keeps_hash(client: TestClient, db: Session) -> None:
    """Test that logging in with an argon2 password hash does not update it."""
    email = random_email()
    password = random_lower_string()

    # Create an argon2 hash (current default)
    argon2_hash = get_password_hash(password)
    assert argon2_hash.startswith("$argon2")

    # Create user with argon2 hash
    user = User(email=email, hashed_password=argon2_hash, is_active=True)
    db.add(user)
    db.commit()
    db.refresh(user)

    original_hash = user.hashed_password

    login_data = {"username": email, "password": password}
    r = client.post(f"{settings.API_V1_STR}/login/access-token", data=login_data)
    assert r.status_code == 200
    tokens = r.json()
    assert "access_token" in tokens

    db.refresh(user)

    assert user.hashed_password == original_hash
    assert user.hashed_password.startswith("$argon2")


# Un token que ya no sirve (inválido, usuario borrado o desactivado) responde 401,
# el único código con el que el frontend cierra la sesión; 403 queda para permisos
def test_token_que_ya_no_sirve_responde_401(client: TestClient, db: Session) -> None:
    inactivo = create_random_user(db)
    inactivo.is_active = False
    db.add(inactivo)
    db.commit()
    minutos = timedelta(minutes=5)
    for token in (
        "no-es-un-jwt",
        create_access_token("no-es-un-uuid", "x", minutos),
        create_access_token(uuid4(), "x", minutos),
        create_access_token(
            inactivo.id,
            clave_de(inactivo.hashed_password, inactivo.version_sesion),
            minutos,
        ),
        # Firmado sin el hash de la contraseña, como antes de este cambio
        create_access_token(inactivo.id, settings.SECRET_KEY, minutos),
        # Firmado sin la versión de sesión, como antes de poder revocarlas
        create_access_token(
            inactivo.id, settings.SECRET_KEY + inactivo.hashed_password, minutos
        ),
    ):
        r = client.post(
            f"{settings.API_V1_STR}/login/test-token",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert r.status_code == 401, r.json()


def test_enlace_de_recuperacion_y_sesion_no_se_intercambian(
    client: TestClient, db: Session
) -> None:
    # Los dos se firman con la misma clave (security.clave_de) y solo los separa
    # lo que llevan en sub: el correo en el enlace, el id en la sesión. Si eso
    # cambiara, un enlace de un correo serviría para entrar sin contraseña
    password = random_lower_string()
    user = create_user(
        session=db, user_create=UserCreate(email=random_email(), password=password)
    )
    enlace = generate_password_reset_token(user=user)
    r = client.get(
        f"{settings.API_V1_STR}/users/me",
        headers={"Authorization": f"Bearer {enlace}"},
    )
    assert r.status_code == 401, r.json()

    sesion = create_access_token(
        user.id,
        clave_de(user.hashed_password, user.version_sesion),
        timedelta(minutes=5),
    )
    r = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        json={"token": sesion, "new_password": random_lower_string()},
    )
    assert r.status_code == 400, r.json()
    db.refresh(user)
    assert verify_password(password, user.hashed_password)[0]


def test_login_bloquea_tras_varios_fallos(client: TestClient, db: Session) -> None:
    # Fuerza bruta: tras 5 contraseñas incorrectas, ni la correcta entra un rato
    password = random_lower_string()
    user = create_user(
        session=db, user_create=UserCreate(email=random_email(), password=password)
    )
    url = f"{settings.API_V1_STR}/login/access-token"
    for _ in range(5):
        r = client.post(url, data={"username": user.email, "password": "mala"})
        assert r.status_code == 400
    r = client.post(url, data={"username": user.email, "password": password})
    assert r.status_code == 429


def _intentar_login(correo: str, ip: str = "10.0.0.1") -> int:
    """Llama a la ruta de login desde esa IP y devuelve el código de estado."""
    form = OAuth2PasswordRequestForm(username=correo, password="mala")
    request = Request({"type": "http", "headers": [(b"cf-connecting-ip", ip.encode())]})
    try:
        login.login_access_token(request=request, session=None, form_data=form)  # type: ignore[arg-type]
    except HTTPException as e:
        return e.status_code
    return 200


def test_login_en_paralelo_no_salta_el_limite() -> None:
    # Con la contraseña aún comprobándose, los intentos en paralelo cuentan igual
    def lento(**_: object) -> None:
        time.sleep(0.2)

    correo = random_email()
    with (
        patch("app.api.routes.login.crud.authenticate", side_effect=lento),
        ThreadPoolExecutor(max_workers=20) as pool,
    ):
        codigos = list(pool.map(_intentar_login, [correo] * 20))
    assert codigos.count(400) == login.MAX_FALLOS
    assert codigos.count(429) == 20 - login.MAX_FALLOS


def test_muchos_correos_no_desbloquean_uno_bloqueado() -> None:
    victima, caducado = random_email(), random_email()
    login._fallos[(caducado, "*")] = [time.monotonic() - login.VENTANA_FALLOS - 1]
    with patch("app.api.routes.login.crud.authenticate", return_value=None):
        for _ in range(login.MAX_FALLOS):
            assert _intentar_login(victima) == 400
        for i in range(10_001):
            _intentar_login(f"relleno{i}@example.com")
        assert _intentar_login(victima) == 429
    # El tope de memoria solo borra lo caducado
    assert (caducado, "*") not in login._fallos
    login._fallos.clear()


def test_bloqueo_desde_otra_ip_no_deja_fuera_al_dueno() -> None:
    correo = random_email()
    with patch("app.api.routes.login.crud.authenticate", return_value=None):
        for _ in range(login.MAX_FALLOS):
            assert _intentar_login(correo, ip="10.6.6.6") == 400
        assert _intentar_login(correo, ip="10.6.6.6") == 429
        # Desde su propia IP el dueño sigue pudiendo intentarlo
        assert _intentar_login(correo, ip="10.1.1.1") == 400


def test_muchas_ip_no_saltan_el_tope_por_correo() -> None:
    # Con la IP falsificada o un ataque desde muchas IP, el correo se cierra igual
    correo = random_email()
    with patch("app.api.routes.login.crud.authenticate", return_value=None):
        codigos = [
            _intentar_login(correo, ip=f"10.9.{i // 250}.{i % 250}")
            for i in range(login.MAX_FALLOS_CORREO + 1)
        ]
    assert codigos.count(400) == login.MAX_FALLOS_CORREO
    assert codigos[-1] == 429


def test_recuperar_contrasena_quita_el_bloqueo(client: TestClient, db: Session) -> None:
    user = create_random_user(db)
    url = f"{settings.API_V1_STR}/login/access-token"
    for _ in range(login.MAX_FALLOS):
        client.post(url, data={"username": user.email, "password": "mala"})
    nueva = random_lower_string()
    r = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        json={"token": generate_password_reset_token(user=user), "new_password": nueva},
    )
    assert r.status_code == 200
    r = client.post(url, data={"username": user.email, "password": nueva})
    assert r.status_code == 200


def _pedir_recuperacion(
    client: TestClient, emails: list[str], *, una_ip_cada_uno: bool = False
) -> int:
    """Pide recuperación para cada correo y devuelve cuántos correos se enviaron."""
    with (
        patch("app.core.config.settings.SMTP_HOST", "smtp.example.com"),
        patch("app.api.routes.login.send_email") as send_email,
    ):
        for i, email in enumerate(emails):
            ip = f"10.2.0.{i}" if una_ip_cada_uno else "10.2.1.1"
            r = client.post(
                f"{settings.API_V1_STR}/password-recovery/{email}",
                headers={"CF-Connecting-IP": ip},
            )
            # Siempre la misma respuesta, con o sin límite
            assert r.status_code == 200
    return send_email.call_count


def test_recovery_password_limita_por_correo(client: TestClient, db: Session) -> None:
    login._envios.clear()
    user = create_user(
        session=db,
        user_create=UserCreate(email=random_email(), password=random_lower_string()),
    )
    assert _pedir_recuperacion(client, [user.email] * 5) == login.MAX_ENVIOS_CORREO


def test_recovery_password_limita_en_total(client: TestClient, db: Session) -> None:
    login._envios.clear()
    emails = [
        create_user(
            session=db,
            user_create=UserCreate(
                email=random_email(), password=random_lower_string()
            ),
        ).email
        for _ in range(login.MAX_ENVIOS_TOTAL + 2)
    ]
    assert (
        _pedir_recuperacion(client, emails, una_ip_cada_uno=True)
        == login.MAX_ENVIOS_TOTAL
    )


def test_recovery_password_limita_por_ip(client: TestClient, db: Session) -> None:
    # Una sola IP no gasta el cupo de todos
    login._envios.clear()
    emails = [create_random_user(db).email for _ in range(login.MAX_ENVIOS_IP + 2)]
    assert _pedir_recuperacion(client, emails) == login.MAX_ENVIOS_IP


def test_cabeceras_de_seguridad(client: TestClient) -> None:
    r = client.get(f"{settings.API_V1_STR}/utils/health-check/")
    assert r.headers["X-Frame-Options"] == "DENY"
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    csp = r.headers["Content-Security-Policy"]
    assert "default-src 'self'" in csp
    # El nonce cambia en cada respuesta: si se repitiera, un script inyectado
    # podría reutilizarlo
    otro = client.get(f"{settings.API_V1_STR}/utils/health-check/")
    assert "'nonce-" in csp and csp != otro.headers["Content-Security-Policy"]
    # Swagger carga desde un CDN: /docs queda sin CSP para que funcione
    assert "Content-Security-Policy" not in client.get("/docs").headers


def test_assets_con_hash_se_cachean(client: TestClient) -> None:
    # En CI no hay build del frontend: se crea un asset falso y se borra al final
    assets = FRONTEND_DIR / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    falso = assets / "prueba-Abc123.js"
    falso.write_text("//")
    try:
        r = client.get("/assets/prueba-Abc123.js")
        assert r.headers["Cache-Control"] == "public, max-age=31536000, immutable"
    finally:
        falso.unlink()
    # index.html y la plantilla cambian sin cambiar de nombre: el navegador tiene
    # que preguntar siempre, o tras un despliegue muestra la versión vieja
    for archivo, url in (
        (
            assets / "plantilla_carga_inicial.xlsx",
            "/assets/plantilla_carga_inicial.xlsx",
        ),
        (FRONTEND_DIR / "index.html", "/productos"),
    ):
        creado = not archivo.exists()  # no pisar el del build local
        if creado:
            archivo.write_text("<!doctype html>")
        try:
            r = client.get(url, headers={"Accept": "text/html"})
            assert r.status_code == 200, url
            assert r.headers["Cache-Control"] == "no-cache", url
        finally:
            if creado:
                archivo.unlink()
    # Un hash que ya no existe cae en index.html (o 404) y no se cachea
    r = client.get("/assets/viejo-Zzz999.js")
    assert "immutable" not in r.headers.get("Cache-Control", "")


def test_rutas_de_escaner_responden_404(client: TestClient) -> None:
    # Con Accept: text/html, como un navegador: antes recibían index.html y un 200
    html = {"Accept": "text/html"}
    for ruta in ("/wp-login.php", "/wp-admin/", "/.env", "/.git/config", "/xmlrpc.php"):
        r = client.get(ruta, headers=html)
        assert r.status_code == 404, ruta
        assert r.headers["X-Content-Type-Options"] == "nosniff"
    # La API sí puede llevar un punto: el correo de la recuperación de contraseña
    assert not es_ruta_de_escaner(
        f"{settings.API_V1_STR}/password-recovery/ana.perez@example.com",
        desarrollo=False,
    )
    assert client.get(f"{settings.API_V1_STR}/utils/health-check/").status_code == 200


def test_robots_txt_cierra_el_rastreo(client: TestClient) -> None:
    r = client.get("/robots.txt")
    assert r.status_code == 200
    assert "Disallow: /" in r.text


def test_docs_y_esquema_solo_en_desarrollo() -> None:
    for ruta in ("/docs", "/redoc", f"{settings.API_V1_STR}/openapi.json"):
        assert es_ruta_de_escaner(ruta, desarrollo=False), ruta
        assert not es_ruta_de_escaner(ruta, desarrollo=True), ruta
    for ruta in ("/", "/login", "/productos", "/assets/index-abc123.js"):
        assert not es_ruta_de_escaner(ruta, desarrollo=False), ruta


def test_correo_fallido_se_registra_como_error(caplog) -> None:
    # La librería no lanza excepción al fallar el SMTP: tiene que quedar un ERROR
    # para que llegue a Sentry
    fallo = SMTPResponse(exception=smtplib.SMTPAuthenticationError(535, b"mala"))
    with (
        patch("emails.message.Message.send", return_value=fallo),
        patch("app.core.config.settings.SMTP_HOST", "smtp.example.com"),
        patch("app.core.config.settings.EMAILS_FROM_EMAIL", "app@example.com"),
        caplog.at_level(logging.INFO, logger="app.utils"),
    ):
        send_email(email_to="ana@example.com", subject="x", html_content="x")
    assert [r.levelno for r in caplog.records] == [logging.ERROR]


def test_cambiar_contrasena_invalida_los_tokens_anteriores(
    client: TestClient, db: Session
) -> None:
    # Un token robado no debe sobrevivir al cambio de contraseña
    password = random_lower_string()
    user = create_user(
        session=db, user_create=UserCreate(email=random_email(), password=password)
    )
    viejo = user_authentication_headers(
        client=client, email=user.email, password=password
    )
    nueva = random_lower_string()
    r = client.patch(
        f"{settings.API_V1_STR}/users/me/password",
        headers=viejo,
        json={"current_password": password, "new_password": nueva},
    )
    assert r.status_code == 200
    me = f"{settings.API_V1_STR}/users/me"
    assert client.get(me, headers=viejo).status_code == 401
    nuevo = user_authentication_headers(client=client, email=user.email, password=nueva)
    assert client.get(me, headers=nuevo).status_code == 200


def test_sentry_no_guarda_token_ni_correo_de_la_url() -> None:
    evento = {
        "request": {
            "url": "https://app.tahona.date/api/v1/password-recovery/ana@example.com",
            "query_string": "token=secreto",
        }
    }
    limpio = limpiar_peticion(evento, None)
    assert "query_string" not in limpio["request"]
    assert "ana@example.com" not in limpio["request"]["url"]
    assert limpiar_peticion({"message": "sin petición"}, None) == {
        "message": "sin petición"
    }


def test_recovery_password_no_genera_el_correo_antes_de_responder(
    client: TestClient, db: Session
) -> None:
    # Token y plantilla van en la tarea de fondo: la respuesta tarda lo mismo
    # exista o no el correo
    user = create_random_user(db)
    login._envios.clear()
    with (
        patch("app.core.config.settings.SMTP_HOST", "smtp.example.com"),
        patch("fastapi.BackgroundTasks.add_task") as add_task,
        patch("app.api.routes.login.generate_password_reset_token") as token,
    ):
        r = client.post(f"{settings.API_V1_STR}/password-recovery/{user.email}")
    assert r.status_code == 200
    token.assert_not_called()
    assert add_task.call_args.args[0] is login._enviar_recuperacion


def test_cerrar_sesion_invalida_el_token(client: TestClient, db: Session) -> None:
    # Cerrar sesión no solo borra el token del navegador: el servidor deja de
    # aceptarlo, también el de otros dispositivos del mismo usuario
    password = random_lower_string()
    user = create_user(
        session=db, user_create=UserCreate(email=random_email(), password=password)
    )
    headers = user_authentication_headers(
        client=client, email=user.email, password=password
    )
    otro = user_authentication_headers(
        client=client, email=user.email, password=password
    )
    url = f"{settings.API_V1_STR}/login/test-token"
    assert client.post(url, headers=headers).status_code == 200
    assert (
        client.post(f"{settings.API_V1_STR}/logout", headers=headers).status_code == 200
    )
    assert client.post(url, headers=headers).status_code == 401
    assert client.post(url, headers=otro).status_code == 401
    # Y se puede volver a entrar
    nuevo = user_authentication_headers(
        client=client, email=user.email, password=password
    )
    assert client.post(url, headers=nuevo).status_code == 200


def test_reactivar_no_revive_tokens_viejos(
    client: TestClient, db: Session, superuser_token_headers: dict[str, str]
) -> None:
    password = random_lower_string()
    user = create_user(
        session=db, user_create=UserCreate(email=random_email(), password=password)
    )
    headers = user_authentication_headers(
        client=client, email=user.email, password=password
    )
    enlace = generate_password_reset_token(user=user)
    admin = f"{settings.API_V1_STR}/users/{user.id}"
    for activo in (False, True):
        r = client.patch(
            admin, headers=superuser_token_headers, json={"is_active": activo}
        )
        assert r.status_code == 200
    r = client.post(f"{settings.API_V1_STR}/login/test-token", headers=headers)
    assert r.status_code == 401
    r = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        json={"token": enlace, "new_password": random_lower_string()},
    )
    assert r.status_code == 400
