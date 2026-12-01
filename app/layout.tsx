import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = { title: "Compras del Hogar", description: "Lista de compras en vivo" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">{children}</body>
    </html>
  );
}
