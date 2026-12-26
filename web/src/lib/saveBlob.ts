/** Triggers a normal browser file save from bytes already in hand — never `<a href>` straight to the API (that would carry no bearer token), and revoked immediately after: the object URL only exists to hand the browser one click's worth of bytes. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
