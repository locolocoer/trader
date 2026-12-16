import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@trader/ui/styles.css";
import "./desktop.css";
import { ThemeProvider, applyStoredTheme } from "@trader/ui";
import App from "./App";

applyStoredTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
