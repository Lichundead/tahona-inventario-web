import { Heading as BaseHeading } from "@react-email/components"

type HeadingProps = React.PropsWithChildren

export const Heading = ({ children }: HeadingProps) => (
  <BaseHeading as="h1" style={headingStyle}>
    {children}
  </BaseHeading>
)

const headingStyle = {
  color: "#491a15",
  fontSize: "24px",
  fontWeight: "600",
  letterSpacing: "-0.2px",
  lineHeight: "32px",
  margin: "0 0 18px",
}
