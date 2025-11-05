export const metadata = {
  title: "Automation Builder",
  description: "Create simple HTTP automations that run manually or on intervals.",
};

import "./globals.css";
import React from "react";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  );
}
