const MAX_BYTES = 195 * 1024; // Keep safely under 200KB

function base64ByteLength(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] || '';
  return Math.ceil((base64.length * 3) / 4);
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageToBase64(
  file: File
): Promise<{ dataUrl: string; sizeKB: number }> {
  const img = await loadImage(file);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ব্রাউজার ছবি কম্প্রেশন সমর্থন করছে না।');
  }

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  const maxInitialSide = 1200;
  if (width > maxInitialSide || height > maxInitialSide) {
    const scale = maxInitialSide / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  let quality = 0.82;
  let result = '';

  for (let attempt = 0; attempt < 10; attempt++) {
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    result = canvas.toDataURL('image/jpeg', quality);
    const bytes = base64ByteLength(result);

    if (bytes <= MAX_BYTES) {
      return {
        dataUrl: result,
        sizeKB: Math.max(1, Math.round(bytes / 1024)),
      };
    }

    if (quality > 0.45) {
      quality -= 0.12;
    } else {
      width = Math.round(width * 0.78);
      height = Math.round(height * 0.78);
      quality = 0.7;
    }
  }

  const finalBytes = base64ByteLength(result);
  if (finalBytes > 250 * 1024) {
    throw new Error('ছবিটি ২০০ KB-এর নিচে নামানো যায়নি। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।');
  }

  return {
    dataUrl: result,
    sizeKB: Math.max(1, Math.round(finalBytes / 1024)),
  };
}
