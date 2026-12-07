import { Text } from "@react-email/components"
import { LinkButton } from "../ui/Button"
import { Callout, Detail } from "../ui/Callout"
import { Heading } from "../ui/Heading"
import { Layout } from "../ui/Layout"
import { Link } from "../ui/Link"

type ResetPasswordProps = {
  project_name: string
  username: string
  link: string
  valid_hours: string
}

export default function ResetPassword({
  project_name = "{{ project_name }}",
  username = "{{ username }}",
  link = "{{ link }}",
  valid_hours = "{{ valid_hours }}",
}: ResetPasswordProps) {
  return (
    <Layout
      title={`${project_name} - Recuperar la contraseña`}
      preview={`Cambia tu contraseña de ${project_name}`}
      reason="Recibes este correo porque alguien pidió cambiar la contraseña de esta cuenta."
    >
      <Heading>Cambia tu contraseña</Heading>
      <Text style={bodyTextStyle}>Hola, {username}:</Text>
      <Text style={bodyTextStyle}>
        Recibimos una solicitud para cambiar la contraseña de tu cuenta de{" "}
        {project_name}. Elige una nueva con el botón de abajo:
      </Text>
      <LinkButton href={link}>Cambiar la contraseña</LinkButton>
      <Text style={supportingTextStyle}>
        O copia y pega este enlace en tu navegador:
        <br />
        <Link href={link}>{link}</Link>
      </Text>
      <Callout>
        <Detail
          label="El enlace vence en"
          value={`${valid_hours} horas`}
          mono={false}
        />
      </Callout>
      <Text style={supportingTextStyle}>
        Si no pediste cambiar la contraseña, ignora este correo: tu contraseña
        actual sigue funcionando.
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
