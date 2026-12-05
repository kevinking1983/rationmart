"use client";

import { useQuery } from "@tanstack/react-query";

import { queryKeys, supportApi } from "@/lib/api";
import { word } from "@ration/shared/src/words";

export const MAX_PHOTOS = 5;

/** Photos for the upload helpers in @ration/api (the file itself is the body). */
export const toUploads = (files: File[]) => files.map((f) => ({ body: f, contentType: f.type || "image/jpeg" }));

/** Pick up to MAX_PHOTOS photos; adding more appends, each can be removed again. */
export function PhotoPicker({ id, files, onChange, label, required }: { id: string; files: File[]; onChange: (files: File[]) => void; label?: string; required?: boolean }) {
  return (
    <div>
      <label className="block text-body font-semibold" htmlFor={id}>
        {label ?? word("common.photos")} {required ? <span className="font-normal text-danger-ink">{word("support.required")}</span> : <span className="font-normal text-muted">{word("support.optionalUpTo")}{MAX_PHOTOS})</span>}
      </label>
      <input id={id} type="file" accept="image/*" multiple disabled={files.length >= MAX_PHOTOS} className="mt-2 block w-full text-body disabled:opacity-50"
        onChange={(e) => {
          onChange([...files, ...Array.from(e.target.files ?? [])].slice(0, MAX_PHOTOS));
          e.target.value = "";
        }} />
      {files.length ? (
        <ul className="mt-2 flex flex-wrap gap-2 text-caption">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-1 rounded-full bg-sunken px-2 py-1">
              <span className="max-w-40 truncate">{f.name}</span>
              <button type="button" aria-label={word("common.remove2", { name: f.name })} className="text-muted hover:text-danger-ink" onClick={() => onChange(files.filter((_, n) => n !== i))}>×</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Thumb({ path }: { path: string }) {
  // Signed links last an hour; refresh them a little before that.
  const url = useQuery({ queryKey: queryKeys.supportPhoto(path), queryFn: () => supportApi.photoUrl(path), staleTime: 50 * 60_000 });
  if (!url.data) return <span className="block h-20 w-20 animate-pulse rounded-lg bg-sunken" />;
  return (
    <a href={url.data} target="_blank" rel="noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimisable asset */}
      <img src={url.data} alt={word("support.attachedPhoto")} className="h-20 w-20 rounded-lg border border-line object-cover" />
    </a>
  );
}

/** Thumbnails of a message's photos (private bucket, opened through signed links). */
export function Attachments({ paths, className = "" }: { paths: string[]; className?: string }) {
  if (!paths.length) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {paths.map((p) => <Thumb key={p} path={p} />)}
    </div>
  );
}
