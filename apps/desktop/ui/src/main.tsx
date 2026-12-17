import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { ThemeProvider, applyStoredTheme } from "./theme";
import App from "./App";
import { DesktopUpdateBanner } from "./components/DesktopUpdateBanner";

applyStoredTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
      <DesktopUpdateBanner />
    </ThemeProvider>
  </StrictMode>,
);
