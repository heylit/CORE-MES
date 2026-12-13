import { pdfDosyaAdi } from '#paylasilan/pdf/belge-pdf.ts';

// Tarayıcıda indirme; PDF'in kendisi paylaşılan parçadadır (`paylasilan/pdf/belge-pdf.ts`).
export function pdfIndir(veri: Uint8Array, dosyaAdi: string): void {
  const adres = URL.createObjectURL(new Blob([veri as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = adres;
  a.download = dosyaAdi.endsWith('.pdf') ? dosyaAdi : pdfDosyaAdi(dosyaAdi);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(adres), 0);
}
