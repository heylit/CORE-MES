import { useEffect, useRef, type ReactNode } from 'react';
import { Dugme, Pencere } from '../../../ortak/arayuz/index.ts';
import { printDoc } from '../merkez/docs.ts';
import { kagidiOlcekle } from '../merkez/istek-formu.ts';
import './belge.css';

// 4418 D5/D6: belge (Teklif Talep Formu, Sipariş Emri) ön izleme penceresi. Yazdır tarayıcının yazdır / PDF olarak kaydet yoludur
// (yeni paket yok, sunucuda belge üretilmez). html çağıranın kaçışlı belgesidir; null pencereyi kapalı tutar.
// ust: alt çubukta düğmelerden önce duran seçim (ör. Teklifler'de tedarikçi); eposta: verilirse E-posta düğmesi (4425 kararına bağlı).
export interface BelgePenceresiOzellikleri {
  baslik: string;
  html: string | null;
  kapat: () => void;
  eposta?: () => void;
  ust?: ReactNode;
  // Kâğıdın üstünde, basılmayan not (ör. ayar eksik, belge numarasız).
  uyari?: ReactNode;
}

export function BelgePenceresi({ baslik, html, kapat, eposta, ust, uyari }: BelgePenceresiOzellikleri) {
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = kutu.current;
    if (!k || html === null) return undefined;
    kagidiOlcekle(k);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const g = new ResizeObserver(() => { kagidiOlcekle(k); });
    g.observe(k);
    return () => { g.disconnect(); };
  }, [html]);
  return (
    <Pencere acik={html !== null} kapat={kapat} baslik={baslik} tur="tam" alt={html !== null && (
      <>
        {ust}
        <Dugme onClick={kapat}>Kapat</Dugme>
        {eposta && <Dugme simge="mail" onClick={eposta}>E-posta</Dugme>}
        <Dugme tur="birincil" simge="printer" onClick={() => { printDoc(html); }}>Yazdır / PDF</Dugme>
      </>
    )}>
      {uyari}
      {/* Belge HTML'i kaçışlı üretilir (belge-parcalari.ts esc). */}
      <div ref={kutu} className="sa-belge-kutu sa-kok" aria-label={`${baslik} ön izlemesi`} dangerouslySetInnerHTML={{ __html: html ?? '' }} />
    </Pencere>
  );
}
