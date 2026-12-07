import { Text } from "@react-email/components"
import { LinkButton } from "../ui/Button"
import { Callout, Detail } from "../ui/Callout"
import { Heading } from "../ui/Heading"
import { Layout } from "../ui/Layout"
import { Link } from "../ui/Link"

type NewAccountProps = {
  project_name: string
  username: string
  link: string
}

export default function NewAccount({
  project_name = "{{ project_name }}",
  username = "{{ username }}",
  link = "{{ link }}",
}: NewAccountProps) {
  return (
    <Layout
      title={`${project_name} - Nueva cuenta`}
      preview={`Tu cuenta de ${project_name} está lista`}
      reason="Recibes este correo porque la administración creó una cuenta con esta dirección."
    >
      <Heading>Te damos la bienvenida a {project_name}</Heading>
      <Text style={bodyTextStyle}>Hola:</Text>
      <Text style={bodyTextStyle}>
        Ya tienes cuenta en {project_name}, donde el equipo registra lo que
        entra y sale de la bodega. Tu usuario es:
      </Text>
      <Callout>
        <Detail label="Usuario" value={username} />
      </Callout>
      {/* La contraseña no va en el correo: la entrega la administración */}
      <Text style={bodyTextStyle}>
        La contraseña te la da la administración. Para empezar, inicia sesión:
      </Text>
      <LinkButton href={link}>Ir a Tahona Inventario</LinkButton>
      <Text style={supportingTextStyle}>
        O copia y pega este enlace en tu navegador:
        <br />
        <Link href={link}>{link}</Link>
      </Text>
      <Text style={supportingTextStyle}>
        Por seguridad, cambia tu contraseña después de iniciar sesión por
        primera vez.
      </Text>
    </Layout>
  )
}

const bodyTextStyle = {
  color: "#491a15",
  fontSize: "15px",
  lineHeight: "24px",
  margin: "0 0 18px",
}

const supportingTextStyle = {
  color: "#75594f",
  fontSize: "13px",
  lineHeight: "20px",
  margin: "0 0 18px",
}
