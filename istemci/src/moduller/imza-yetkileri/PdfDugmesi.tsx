import { useState } from 'react';
import { Dugme, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import type { ImzaPdfi } from './cikti.ts';

// PDF parçası (pdf-lib, yazı tipleri) yalnız istenince yüklenir; sayfanın açılışını ağırlaştırmaz.
export function PdfDugmesi({ baslik, belge }: { baslik: string; belge: ImzaPdfi }) {
  const { bildir } = useBildirim();
  const [mesgul, mesgulYaz] = useState(false);
  const indir = async () => {
    mesgulYaz(true);
    try {
      const [{ imzaPdfiCiz }, { pdfDosyaAdi, pdfIndir }] = await Promise.all([import('./pdf-ciz.ts'), import('../../ortak/pdf/index.ts')]);
      pdfIndir(await imzaPdfiCiz(belge), pdfDosyaAdi(belge.dosyaAdi));
    } catch (h) {
      bildir('hata', hataIletisi(h, 'PDF oluşturulamadı.'));
    } finally {
      mesgulYaz(false);
    }
  };
  return <Dugme simge="download" yukleniyor={mesgul} onClick={() => { void indir(); }}>{baslik}</Dugme>;
}
