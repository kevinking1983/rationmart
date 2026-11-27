"use client";

import type { AiImage } from "@ration/api";

// The executive's AI read of a customer's handwritten list (photo_reading, on RATION's computer). Since
// the photocall build (0121) the read fills the suggested cart on Photo orders (photo-orders.tsx), where
// each line is the executive's and the photo shows the read's boxes.

/** A private photo (signed link) as the AI service's image input; read here, never stored again. */
export const photoAsImage = async (url: string): Promise<AiImage> => {
  const blob = await (await fetch(url)).blob();
  const type = (["image/jpeg", "image/png", "image/webp"].includes(blob.type) ? blob.type : "image/jpeg") as AiImage["media_type"];
  if (blob.size > 4_500_000) throw new Error("This photo is too large to read here.");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error("Could not read the photo"));
    reader.readAsDataURL(blob);
  });
  return { media_type: type, data };
};
