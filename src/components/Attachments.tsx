import { fileUrl, formatSize, type FileInfo } from "../upload";
import Icon from "./Icon";

const IMAGE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const VIDEO = /^video\/(mp4|webm|ogg)$/;
const AUDIO = /^audio\/(mpeg|mp4|ogg|webm|wav)$/;

/** Files on a message: images and media play inline, the rest are download cards. */
export default function Attachments({ files }: { files: FileInfo[] }) {
  if (!files.length) return null;
  return (
    <div className="attachments">
      {files.map((f) => {
        const url = fileUrl(f.id);
        if (IMAGE.has(f.mime))
          return (
            <a key={f.id} href={url} target="_blank" rel="noopener noreferrer" className="attachment image">
              <img src={url} alt={f.name} loading="lazy" />
            </a>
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
    </div>
  );
}
