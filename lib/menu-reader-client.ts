type MenuOptions = { starters: string[]; mains: string[]; desserts: string[]; hotDrinks: string[] };

type PdfTextItem = { str?: string; hasEOL?: boolean };
type PdfPage = {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  getViewport(input: { scale: number }): { width: number; height: number };
  render(input: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
};
type PdfDocument = { numPages: number; getPage(page: number): Promise<PdfPage> };
type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(input: { data: Uint8Array }): { promise: Promise<PdfDocument> };
};
type OcrWorker = { recognize(image: File | Blob | HTMLCanvasElement): Promise<{ data: { text: string } }>; terminate(): Promise<void> };
type TesseractJs = { createWorker(language: string, oem?: number, options?: { logger?: (message: { status?: string; progress?: number }) => void }): Promise<OcrWorker> };

declare global {
  interface Window {
    pdfjsLib?: PdfJs;
    Tesseract?: TesseractJs;
  }
}

const PDF_SCRIPT = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
const PDF_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
const OCR_SCRIPT = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

function loadScript(id: string, source: string) {
  return new Promise<void>((resolve, reject) => {
    if (document.getElementById(id)) { resolve(); return; }
    const script = document.createElement("script");
    script.id = id;
    script.src = source;
    script.crossOrigin = "anonymous";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("The menu reader could not load. Check your connection and try again."));
    document.head.appendChild(script);
  });
}

async function ocrImages(images: Array<File | Blob | HTMLCanvasElement>, onProgress: (message: string) => void) {
  await loadScript("tablechoice-ocr", OCR_SCRIPT);
  if (!window.Tesseract) throw new Error("The image reader is unavailable in this browser.");
  const worker = await window.Tesseract.createWorker("eng", 1, {
    logger(message) {
      if (message.status === "recognizing text" && typeof message.progress === "number") onProgress(`Reading menu text… ${Math.round(message.progress * 100)}%`);
    },
  });
  try {
    const parts: string[] = [];
    for (let index = 0; index < images.length; index += 1) {
      onProgress(`Reading menu page ${index + 1} of ${images.length}…`);
      const result = await worker.recognize(images[index]);
      parts.push(result.data.text);
    }
    return parts.join("\n");
  } finally {
    await worker.terminate();
  }
}

async function readPdf(file: File, onProgress: (message: string) => void) {
  await loadScript("tablechoice-pdf", PDF_SCRIPT);
  if (!window.pdfjsLib) throw new Error("The PDF reader is unavailable in this browser.");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pageCount = Math.min(pdf.numPages, 8);
  const textParts: string[] = [];
  const pages: PdfPage[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    onProgress(`Reading PDF page ${pageNumber} of ${pageCount}…`);
    const page = await pdf.getPage(pageNumber);
    pages.push(page);
    const content = await page.getTextContent();
    textParts.push(content.items.map((item) => `${item.str ?? ""}${item.hasEOL ? "\n" : " "}`).join(""));
  }

  const digitalText = textParts.join("\n").replace(/\s+/g, " ").trim();
  if (digitalText.length >= 120) return textParts.join("\n");

  onProgress("This looks like a scanned PDF. Switching to image reading…");
  const canvases: HTMLCanvasElement[] = [];
  for (const page of pages.slice(0, 6)) {
    const viewport = page.getViewport({ scale: 1.55 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("This browser could not prepare the PDF for reading.");
    await page.render({ canvasContext: context, viewport }).promise;
    canvases.push(canvas);
  }
  return ocrImages(canvases, onProgress);
}

export async function readMenuFile(file: File, onProgress: (message: string) => void) {
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose a PDF or image smaller than 12 MB.");
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return readPdf(file, onProgress);
  if (file.type.startsWith("image/")) return ocrImages([file], onProgress);
  throw new Error("Choose a PDF, JPG, PNG or WebP menu.");
}

const CATEGORY_ALIASES: Record<keyof MenuOptions, string[]> = {
  starters: ["starter", "starters", "small plates", "to start", "first course"],
  mains: ["main", "mains", "main course", "main courses", "large plates"],
  desserts: ["dessert", "desserts", "pudding", "puddings", "sweet", "sweets"],
  hotDrinks: ["tea & coffee", "tea and coffee", "hot drinks", "coffee & tea", "coffee and tea"],
};

function cleanedLine(line: string) {
  return line.replace(/[•·●▪]/g, " ").replace(/\s+/g, " ").trim();
}

export function parseMenuText(text: string): MenuOptions {
  const result: MenuOptions = { starters: [], mains: [], desserts: [], hotDrinks: [] };
  let active: keyof MenuOptions | null = null;
  const lines = text.split(/\r?\n/).map(cleanedLine).filter((line) => line.length >= 2 && line.length <= 180);

  for (const line of lines) {
    const heading = line.toLowerCase().replace(/[:|–—-]+$/g, "").trim();
    const next = (Object.keys(CATEGORY_ALIASES) as Array<keyof MenuOptions>).find((key) => CATEGORY_ALIASES[key].some((alias) => heading === alias || heading.startsWith(`${alias} `)));
    if (next) { active = next; continue; }
    if (!active || /^(menu|allergen|please ask|served with|sides?|prices?|£?\d+[.,]?\d*)$/i.test(line)) continue;
    const option = line.replace(/\s+£?\d{1,3}(?:[.,]\d{2})?\s*$/, "").trim();
    if (option.length >= 2 && !result[active].includes(option) && result[active].length < 80) result[active].push(option);
  }
  return result;
}
