import { Text } from "@react-email/components"
import { Callout, Detail } from "../ui/Callout"
import { Heading } from "../ui/Heading"
import { Layout } from "../ui/Layout"

type TestEmailProps = {
  project_name: string
  email: string
}

export default function TestEmail({
  project_name = "{{ project_name }}",
  email = "{{ email }}",
}: TestEmailProps) {
  return (
    <Layout
      title={`${project_name} - Correo de prueba`}
      preview={`El envío de correos de ${project_name} funciona`}
      reason="Lo envió un administrador desde la app para comprobar el servidor de correo."
    >
      <Heading>Correo de prueba</Heading>
      <Text style={bodyTextStyle}>Hola:</Text>
      <Text style={bodyTextStyle}>
        Este es un correo de prueba de {project_name}. Si lo estás leyendo, el
        envío de correos está bien configurado.
      </Text>
      <Callout>
        <Detail label="Enviado a" value={email} />
      </Callout>
      <Text style={supportingTextStyle}>
        Si no esperabas este correo, puedes ignorarlo.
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
