import { useEffect, useRef, useState } from "react";
import { fileUrl, formatSize, type FileInfo } from "../upload";
import Icon from "./Icon";

const IMAGE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const VIDEO = /^video\/(mp4|webm|ogg)$/;
const AUDIO = /^audio\/(mpeg|mp4|ogg|webm|wav)$/;

/** A picture full size on a dark overlay, with ✕, Esc and a download link, as Slack shows it. */
function Lightbox({ file, onClose }: { file: FileInfo; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose); // a new function each render must not restart the effect (and move focus)
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  const url = fileUrl(file.id);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={file.name} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <header>
        <span className="name">{file.name}</span>
        <a className="icon-btn" href={url} download={file.name} aria-label={`Download ${file.name}`} title="Download"><Icon name="download" /></a>
        <button ref={close} className="icon-btn" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
      </header>
      <img src={url} alt={file.name} />
    </div>
  );
}

/** Files on a message: images open full size, media play inline, the rest are download cards. */
export default function Attachments({ files }: { files: FileInfo[] }) {
  const [open, setOpen] = useState<FileInfo | null>(null);
  if (!files.length) return null;
  return (
    <div className="attachments">
      {files.map((f) => {
        const url = fileUrl(f.id);
        if (IMAGE.has(f.mime))
          return (
            <button key={f.id} type="button" className="attachment image" aria-label={`Open ${f.name}`} onClick={() => setOpen(f)}>
              <img src={url} alt={f.name} loading="lazy" />
            </button>
          );
        if (VIDEO.test(f.mime)) return <video key={f.id} className="attachment" src={url} controls preload="metadata" aria-label={f.name} />;
        if (AUDIO.test(f.mime)) return <audio key={f.id} className="attachment" src={url} controls preload="metadata" aria-label={f.name} />;
        return (
          <div key={f.id} className="attachment card-file">
            <Icon name="file" size={28} />
            <span className="name">{f.name}</span>
            <span className="muted">{formatSize(f.size)}</span>
            <a href={url} download={f.name}>Download</a>
          </div>
        );
      })}
      {open && <Lightbox file={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
