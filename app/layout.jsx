import "./globals.css";

export const metadata = {
  title: "Social Butterfly | Social planner",
  description: "Draft, batch, and schedule your social posts in one workspace.",
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
