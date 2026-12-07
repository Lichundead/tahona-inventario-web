import { Button } from "@react-email/components"

type ButtonProps = React.PropsWithChildren & { href: string }

// El botón `default` tamaño `lg` del sistema de diseño: chocolate, 40px de alto
export const LinkButton = ({ children, href }: ButtonProps) => (
  <Button href={href} style={buttonStyle}>
    {children}
  </Button>
)

const buttonStyle = {
  backgroundColor: "#491a15",
  borderRadius: "8px",
  color: "#faf8f4",
  display: "inline-block",
  fontSize: "14px",
  fontWeight: "500",
  lineHeight: "20px",
  margin: "0 0 18px",
  padding: "10px 24px",
  textAlign: "center" as const,
  textDecoration: "none",
}
