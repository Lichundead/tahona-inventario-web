import {
  Body,
  Column,
  Container,
  Head,
  Html,
  Img,
  Preview,
  Row,
  Section,
  Text,
} from "react-email"

type LayoutProps = React.PropsWithChildren & {
  title: string
  preview?: string
  // Por qué le llega el correo a esta persona: va en el pie
  reason: string
}

export const Layout = ({ title, preview, reason, children }: LayoutProps) => {
  return (
    <Html lang="es" dir="ltr">
      <Head>
        <title>{title}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      {/* Por defecto, Preview añade otro <title> y Body marca el correo como inglés */}
      {preview ? <Preview useTitleTag={false}>{preview}</Preview> : null}
      <Body lang="es" style={bodyStyle}>
        <Container style={containerStyle}>
          <Section style={headerStyle}>
            <Row>
              <Column>
                {/* Va adjunta en el correo (send_email): una URL de la app la bloquea el WAF solo-CO y despierta la réplica */}
                <Img
                  src="cid:tahona-logo.png"
                  alt="Tahona Pastelería"
                  width="90"
                  height="44"
                  style={logoStyle}
                />
              </Column>
              <Column align="right">
                <Text style={tagStyle}>Inventario de bodega</Text>
              </Column>
            </Row>
          </Section>
          <Section style={contentStyle}>{children}</Section>
        </Container>
        <Text style={footerStyle}>
          Tahona Pastelería · Inventario de bodega
          <br />
          {reason}
        </Text>
      </Body>
    </Html>
  )
}

const fontFamily =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif'

const bodyStyle = {
  backgroundColor: "#f1ece3",
  color: "#491a15",
  fontFamily,
  margin: "0",
  padding: "48px 12px",
}

const containerStyle = {
  backgroundColor: "#ffffff",
  border: "1px solid #e7e0d5",
  borderRadius: "14px",
  boxSizing: "border-box" as const,
  margin: "0 auto",
  maxWidth: "560px",
  width: "100%",
}

const headerStyle = {
  borderBottom: "1px solid #e7e0d5",
  padding: "24px 36px 20px",
}

const logoStyle = {
  display: "block",
}

const tagStyle = {
  color: "#75594f",
  fontSize: "12px",
  fontWeight: "500",
  lineHeight: "16px",
  margin: "0",
}

// El último bloque del contenido deja 18px abajo: 14 + 18 = los 32 de arriba
const contentStyle = {
  padding: "32px 36px 14px",
}

const footerStyle = {
  color: "#75594f",
  fontSize: "12px",
  lineHeight: "18px",
  margin: "20px auto 0",
  maxWidth: "560px",
  textAlign: "center" as const,
}
