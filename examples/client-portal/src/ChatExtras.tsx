import { t } from "./locale";
import type { AgoMessage } from "@useago/sdk";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Failure } from "./ui";
const fileTypes = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/tiff",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-word.document.macroenabled.12",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
  "application/json",
  "application/xml",
  "text/xml",
  "text/html",
  "application/epub+zip",
];
export const accept = fileTypes.join(",");
export function invalidFiles(files: File[]) {
  if (files.length > 5) return t("Vous pouvez joindre 5 fichiers maximum.");
  for (const f of files) {
    if (!fileTypes.includes(f.type.toLowerCase()))
      return f.name + " · " + t("Format de fichier non pris en charge.");
    if (f.size > 10 * 1024 * 1024)
      return f.name + " · " + t("Chaque fichier est limité à 10 Mo.");
  }
  return "";
}
export function FilePreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file.type.startsWith("image/")) {
      setUrl("");
      return;
    }
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return url ? <img className="thumb" src={url} alt="" /> : null;
}
export function Marker({
  marker,
}: {
  marker: NonNullable<AgoMessage["marker"]>;
}) {
  let text: string;
  switch (marker.event) {
    case "handoff_requested":
      text = marker.available
        ? t("Conseiller demandé")
        : t("Aucun conseiller disponible");
      break;
    case "handoff_accepted":
      text =
        (marker.agentName || t("Un conseiller")) +
        t(" a rejoint la conversation.");
      break;
    case "handoff_transferred":
      text = t("Transfert vers ") + (marker.agentName || t("un conseiller"));
      break;
    case "handoff_ended":
      text = t("Fin de la prise en charge");
      break;
  }
  return <div className="timeline">{text}</div>;
}
export function Unavailable({
  status,
  error,
  retry,
}: {
  status?: number;
  error: string;
  retry: () => void;
}) {
  const description =
    status === 410
      ? t("Cette conversation a été désactivée.")
      : status === 403
        ? t("Vous n’avez pas accès à cette conversation.")
        : status === 404
          ? t("Cette conversation est introuvable.")
          : "";
  return (
    <section className="center">
      <Failure
        error={description || error}
        retry={description ? undefined : retry}
      />
      <Link to="/" className="primary">
        {t("Retour à l’accueil")}
      </Link>
    </section>
  );
}
