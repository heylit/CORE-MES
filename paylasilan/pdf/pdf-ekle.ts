import { PDFDocument } from 'pdf-lib';

// Hazır bir PDF'in (ör. kurumun şartnamesi) sayfaları belgenin arkasına olduğu gibi eklenir; ek kendi bandı ve sayfa numarasıyla
// gelir, belgenin "Sayfa n / N"si yalnız kendi sayfalarını sayar (referans form paketi). Şifreli ya da bozuk ek okunamaz: hata atar.
export async function pdfSayfaSayisi(pdf: Uint8Array): Promise<number> {
  return (await PDFDocument.load(pdf)).getPageCount();
}

export async function pdfArkasinaEkle(belge: Uint8Array, ek: Uint8Array): Promise<Uint8Array> {
  const ana = await PDFDocument.load(belge);
  const kaynak = await PDFDocument.load(ek);
  for (const s of await ana.copyPages(kaynak, kaynak.getPageIndices())) ana.addPage(s);
  return ana.save();
}
