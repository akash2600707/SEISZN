import "./style.css";
export const metadata = {
  title: "SEISZN — Women's clothing, measured by hand",
  description:
    "Shop women's tops, tunics and sets by garment measurements. Discover your fit with SEISZN.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
