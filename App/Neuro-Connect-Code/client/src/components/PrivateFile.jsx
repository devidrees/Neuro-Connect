import React, { useEffect, useState } from "react";
import axios from "../api";
const remoteImage = (path) => {
  try {
    return new URL(path).protocol === "https:";
  } catch {
    return false;
  }
};
export function PrivateImage({ src, ...props }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!src) return;
    if (remoteImage(src)) {
      setUrl(src);
      return;
    }
    let disposed = false,
      objectUrl;
    setUrl("");
    if (!src.startsWith("/api/files/")) return;
    axios
      .get(src, { responseType: "blob" })
      .then(({ data }) => {
        if (!disposed) {
          objectUrl = URL.createObjectURL(data);
          setUrl(objectUrl);
        }
      })
      .catch(() => setUrl(""));
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);
  return url ? (
    <img {...props} src={url} />
  ) : (
    <span className={props.className}>Image unavailable</span>
  );
}
export async function downloadPrivate(path, name = "download") {
  if (!path?.startsWith("/api/files/")) return;
  const { data } = await axios.get(path, { responseType: "blob" });
  const url = URL.createObjectURL(data),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function PrivateLink({ href, children, downloadName, ...props }) {
  const [error, setError] = useState("");
  return (
    <>
      <a
        {...props}
        href={href}
        onClick={async (e) => {
          e.preventDefault();
          try {
            await downloadPrivate(href, downloadName);
            setError("");
          } catch {
            setError("Unable to download file");
          }
        }}
      >
        {children}
      </a>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
