import { ApiError } from "./api";

export type FileInfo = { id: number; name: string; size: number; mime: string };

export const fileUrl = (id: number) => `${import.meta.env.VITE_API_URL ?? ""}/files/${id}`;

/** Uploads one file with progress (fetch cannot report upload progress). Abort with the signal. */
export function uploadFile(conversationId: number, file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<FileInfo> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${import.meta.env.VITE_API_URL ?? ""}/conversations/${conversationId}/files`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: any;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status === 201 && data?.file) resolve(data.file);
      else reject(new ApiError(xhr.status, data?.error ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, "Can't reach the server"));
    xhr.onabort = () => reject(new ApiError(0, "Cancelled"));
    signal.addEventListener("abort", () => xhr.abort());
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
