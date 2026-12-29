async function convertToPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  if (typeof createImageBitmap !== "function") return blob;

  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("copyImageFailed");
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        result =>
          result
            ? resolve(result)
            : reject(new Error("copyImageFailed")),
        "image/png"
      );
    });
  } finally {
    bitmap.close();
  }
}

export async function writeImageBlobToClipboard(
  blob: Blob | Promise<Blob>
): Promise<void> {
  if (
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("copyImageUnavailable");
  }
  try {
    const png = Promise.resolve(blob).then(async value => {
      const converted = await convertToPng(value);
      if (converted.type !== "image/png") {
        throw new Error("copyImageFailed");
      }
      return converted;
    });
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": png })
    ]);
  } catch {
    throw new Error("copyImageFailed");
  }
}
