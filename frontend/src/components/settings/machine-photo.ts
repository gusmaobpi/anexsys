import { readMachineIdentification, type MachineReading } from "@/components/settings/machine-identification";

const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_STORED_BYTES = 180_000;

export type StoredMachinePhoto = {
  mimeType: "image/jpeg";
  contentBase64: string;
};

type Recognize = (image: Blob, langs?: string) => Promise<{ data: { text?: string } }>;

export async function readMachinePhoto(file: File): Promise<{ reading: MachineReading; image: StoredMachinePhoto; text: string }> {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
    throw new Error("Use uma foto JPG, PNG ou WebP.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error("A foto passa de 8 MB. Escolha uma imagem menor.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1600 / bitmap.width, 1600 / bitmap.height, 1);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Não foi possível ler esta foto.");
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const sharp = await canvasBlob(canvas, 0.85);
    let text = "";
    try {
      text = await recognizePhoto(sharp);
    } catch {
      text = "";
    }
    const stored = sharp.size <= MAX_STORED_BYTES ? sharp : await shrink(canvas);
    return {
      reading: readMachineIdentification(text),
      image: { mimeType: "image/jpeg", contentBase64: await blobToBase64(stored) },
      text,
    };
  } finally {
    bitmap.close();
  }
}

async function recognizePhoto(blob: Blob) {
  const loaded = (await import("tesseract.js")) as { recognize?: Recognize; default?: { recognize?: Recognize } };
  const recognize = loaded.recognize ?? loaded.default?.recognize;
  if (!recognize) {
    throw new Error("A leitura da foto não está disponível neste navegador.");
  }
  const result = await recognize(blob, "eng");
  return result.data.text ?? "";
}

async function shrink(canvas: HTMLCanvasElement) {
  let quality = 0.72;
  let jpeg = await canvasBlob(canvas, quality);
  while (jpeg.size > MAX_STORED_BYTES && quality > 0.4) {
    quality -= 0.1;
    jpeg = await canvasBlob(canvas, quality);
  }
  if (jpeg.size > MAX_STORED_BYTES) {
    throw new Error("A foto ficou grande demais. Tire outra mais de perto, só do resumo da máquina.");
  }
  return jpeg;
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Não foi possível preparar esta foto."));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

async function blobToBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}
