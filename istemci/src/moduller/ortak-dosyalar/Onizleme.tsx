import { useEffect, useState } from 'react';
import { ikiliOku } from '../belge-merkezi/disari.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';

// Dosya türü adın uzantısından okunur (sunucu türü yüklemede içerikten denetler); yalnız simge, renk ve önizleme seçimi içindir.
export type DosyaTuru = 'pdf' | 'resim' | 'cad' | 'cizim' | 'tablo' | 'metin' | 'diger';
const UZANTI_TURU: Readonly<Record<string, DosyaTuru>> = {
  pdf: 'pdf', png: 'resim', jpg: 'resim', jpeg: 'resim', webp: 'resim',
  step: 'cad', stp: 'cad', iges: 'cad', igs: 'cad', stl: 'cad', glb: 'cad', gltf: 'cad',
  dxf: 'cizim', dwg: 'cizim', xlsx: 'tablo', csv: 'tablo', docx: 'metin', pptx: 'metin', txt: 'metin',
};
const TUR_SIMGESI: Readonly<Record<DosyaTuru, SimgeAdi>> = {
  pdf: 'file', resim: 'camera', cad: 'cube', cizim: 'ruler', tablo: 'grid', metin: 'book', diger: 'file',
};

export const uzantisi = (ad: string): string => {
  const n = ad.lastIndexOf('.');
  return n > 0 ? ad.slice(n + 1).toLowerCase() : '';
};
export const dosyaTuru = (ad: string): DosyaTuru => UZANTI_TURU[uzantisi(ad)] ?? 'diger';
export const turSimgesi = (ad: string): SimgeAdi => TUR_SIMGESI[dosyaTuru(ad)];

// Tarayıcıda gösterilebilen türler; geri kalanı indirilip açılır (sunucuda dönüştürme yok).
export type OnizlemeTuru = 'pdf' | 'resim' | null;
export const onizlemeTuruAdla = (ad: string): OnizlemeTuru => {
  const t = dosyaTuru(ad);
  return t === 'pdf' ? 'pdf' : t === 'resim' ? 'resim' : null;
};
const mimeTuru = (ad: string, tur: Exclude<OnizlemeTuru, null>): string => {
  if (tur === 'pdf') return 'application/pdf';
  const u = uzantisi(ad);
  return `image/${u === 'jpg' ? 'jpeg' : u}`;
};

// İçerik oturumla okunur, nesne adresiyle gösterilir; yetkiyi indirme ucu yeniden denetler. Panel kapanınca adres bırakılır.
export function useOnizlemeAdresi(yol: string, ad: string, tur: OnizlemeTuru): { adres: string | null; hata: string | null } {
  const [adres, adresYaz] = useState<string | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  useEffect(() => {
    adresYaz(null);
    hataYaz(null);
    if (tur === null) return undefined;
    const iptal = new AbortController();
    let url: string | null = null;
    ikiliOku(yol, iptal.signal)
      .then((v) => { url = URL.createObjectURL(new Blob([new Uint8Array(v)], { type: mimeTuru(ad, tur) })); adresYaz(url); })
      .catch((h: unknown) => { if (!iptal.signal.aborted) hataYaz(hataIletisi(h, 'Dosya okunamadı')); });
    return () => { iptal.abort(); if (url !== null) URL.revokeObjectURL(url); };
  }, [yol, ad, tur]);
  return { adres, hata };
}

// Türü renkli kısa etiketle gösterir; renk tek başına anlam taşımaz, etiket uzantıyı yazar.
export function TurEtiketi({ ad }: { ad: string }) {
  const u = uzantisi(ad);
  return (
    <span className="tc-od-tur" data-tur={dosyaTuru(ad)} aria-hidden="true">
      <Simge ad={turSimgesi(ad)} boyut="k" />
      <span>{u === '' ? '?' : u.slice(0, 4).toUpperCase()}</span>
    </span>
  );
}
