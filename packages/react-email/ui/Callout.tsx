import { Section, Text } from "@react-email/components"

type CalloutProps = React.PropsWithChildren

export const Callout = ({ children }: CalloutProps) => (
  <Section style={calloutStyle}>{children}</Section>
)

// mono para lo que se copia tal cual (un usuario, un correo)
type DetailProps = { label: string; value: string; mono?: boolean }

export const Detail = ({ label, value, mono = true }: DetailProps) => (
  <Text style={detailStyle}>
    <span style={labelStyle}>{label}</span>
    <br />
    <span style={mono ? monoValueStyle : valueStyle}>{value}</span>
  </Text>
)

const calloutStyle = {
  backgroundColor: "#f1ece3",
  borderRadius: "10px",
  margin: "0 0 18px",
  padding: "14px 18px",
}

const detailStyle = {
  margin: "0",
}

const labelStyle = {
  color: "#75594f",
  fontSize: "11px",
  fontWeight: "600",
  letterSpacing: "0.9px",
  lineHeight: "20px",
  textTransform: "uppercase" as const,
}

const valueStyle = {
  color: "#491a15",
  fontSize: "15px",
  fontWeight: "600",
  lineHeight: "22px",
}

const monoValueStyle = {
  ...valueStyle,
  fontFamily: 'ui-monospace, Menlo, Consolas, "Courier New", monospace',
  wordBreak: "break-all" as const,
}
