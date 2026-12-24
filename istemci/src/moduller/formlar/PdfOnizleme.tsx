import { useEffect, useState } from 'react';
import { Dugme, DurumKutusu, Pencere } from '../../ortak/arayuz/index.ts';
import { pdfDosyaAdi, pdfIndir } from '../../ortak/pdf/index.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { sablonPdf, type SablonKagidi } from './form-pdf.ts';

// Boş kâğıdın PDF'i pencerede gösterilir; İndir aynı baytları dosyaya yazar. Pencere kapanınca adres bırakılır.
export function PdfOnizleme({ kagit, kapat }: { kagit: SablonKagidi; kapat: () => void }) {
  const logo = useKurumLogosu();
  const logoAdresi = logo.data?.logo ?? null;
  const [pdf, pdfYaz] = useState<{ veri: Uint8Array; adres: string } | null>(null);
  const [hata, hataYaz] = useState(false);
  useEffect(() => {
    let iptal = false;
    let adres: string | null = null;
    sablonPdf(kagit, logoAdresi).then((veri) => {
      if (iptal) return;
      adres = URL.createObjectURL(new Blob([veri as BlobPart], { type: 'application/pdf' }));
      pdfYaz({ veri, adres });
    }, () => { if (!iptal) hataYaz(true); });
    return () => { iptal = true; if (adres !== null) URL.revokeObjectURL(adres); };
  }, [kagit, logoAdresi]);
  return (
    <Pencere acik kapat={kapat} tur="tam" baslik={`PDF ön izleme${kagit.kod === '' ? '' : ` · ${kagit.kod}`}`}
      alt={<Dugme tur="birincil" simge="download" disabled={pdf === null} onClick={() => { if (pdf) pdfIndir(pdf.veri, pdfDosyaAdi(`${kagit.kod} ${kagit.ad}`)); }}>İndir</Dugme>}>
      {hata
        ? <DurumKutusu durum="hata" mesaj="PDF hazırlanamadı." />
        : pdf === null
          ? <DurumKutusu durum="yukleniyor" mesaj="PDF hazırlanıyor" />
          : <iframe className="tc-frm-pdf" title="PDF ön izleme" src={pdf.adres} />}
    </Pencere>
  );
}
