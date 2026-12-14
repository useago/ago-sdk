import { createRoot } from "react-dom/client";
import "@fontsource-variable/ibm-plex-sans";
import { brand } from "./host";
import { SessionRoot } from "./Session";
import { language, t } from "./locale";
import "./portal.css";
const root = document.getElementById("ago-portal")!;
document.documentElement.lang = language;
document.title = brand.name + " · " + t("Portail client");
if (brand.color && CSS.supports("color", brand.color))
  root.style.setProperty("--ago-navy", brand.color);
createRoot(root).render(<SessionRoot />);
