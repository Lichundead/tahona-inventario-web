from sqlmodel import Session, create_engine, select

from app import crud
from app.core.config import settings
from app.models import User, UserCreate

# El dashboard lanza 6 peticiones a la vez (/users/me + 5 consultas). Con el
# pool_size=5 por defecto, la 6.ª abría y cerraba una conexión TLS extra contra
# Neon en cada visita. Con 8 caben las 6 calientes y el tope por réplica baja de
# 15 (5+10) a 12 (8+4). Sin pool_recycle: cerraría conexiones sanas por su edad, y
# de las que Neon corta por inactividad ya se ocupa pool_pre_ping.
engine = create_engine(
    str(settings.DATABASE_URL),
    pool_pre_ping=True,
    pool_size=8,
    max_overflow=4,
)


# make sure all SQLModel models are imported (app.models) before initializing DB
# otherwise, SQLModel might fail to initialize relationships properly
# for more details: https://github.com/fastapi/full-stack-fastapi-template/issues/28


def init_db(session: Session) -> None:
    crud.limpiar_cache_caducidad()
    # Tables should be created with Alembic migrations
    # But if you don't want to use migrations, create
    # the tables un-commenting the next lines
    # from sqlmodel import SQLModel

    # This works because the models are already imported and registered from app.models
    # SQLModel.metadata.create_all(engine)

    # Solo en una base vacía. Si se buscara por el correo, cada despliegue
    # volvería a crear el superusuario inicial, con la contraseña de arranque,
    # después de que alguien lo borrara o le cambiara el correo
    if session.exec(select(User).limit(1)).first() is None:
        user_in = UserCreate(
            email=settings.FIRST_SUPERUSER,
            password=settings.FIRST_SUPERUSER_PASSWORD,
            is_superuser=True,
        )
        crud.create_user(session=session, user_create=user_in)
