import { useEffect, useRef, useState } from 'react';
import { YONETIM_DOSYA_TURLERI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { sha256 } from '../../../ortak/veri/dosya-aktarimi.ts';
import { dosyaReddi, uzantiOf } from '../belgeler/dosya-sec.ts';
import { dosyadanSatir, type Bolum, type Satir } from './kurallar.ts';
import { ustBilgiOku } from './ust-bilgi.ts';

export interface GelenDosya { ad: string; veri: Blob; klasorler: readonly string[] }
export interface Alinan { satirlar: Satir[]; alinmayan: { ad: string; neden: string }[] }
// İşletim sisteminin kendi yazdığı dosyalar listede yer tutmaz.
const SISTEM = /^(\.|~\$|thumbs\.db$|desktop\.ini$)/i;

export const dosyalardan = (l: FileList | null): GelenDosya[] => [...(l ?? [])].map((f) => ({ ad: f.name, veri: f, klasorler: f.webkitRelativePath.split('/').slice(0, -1) }));

async function girdiyiGez(g: FileSystemEntry, klasorler: readonly string[]): Promise<GelenDosya[]> {
  if (g.isFile) { const f = await new Promise<File>((c, r) => { (g as FileSystemFileEntry).file(c, r); }); return [{ ad: f.name, veri: f, klasorler }]; }
  const okuyucu = (g as FileSystemDirectoryEntry).createReader();
  const l: FileSystemEntry[] = [];
  // Tarayıcı klasörü en çok yüzerli parçalarla verir.
  for (;;) { const p = await new Promise<FileSystemEntry[]>((c, r) => { okuyucu.readEntries(c, r); }); if (p.length === 0) break; l.push(...p); }
  return (await Promise.all(l.map((x) => girdiyiGez(x, [...klasorler, g.name])))).flat();
}
async function birakilan(d: DataTransfer): Promise<GelenDosya[]> {
  const g = [...d.items].map((i) => i.webkitGetAsEntry()).filter((x) => x !== null);
  return g.length === 0 ? dosyalardan(d.files) : (await Promise.all(g.map((x) => girdiyiGez(x, [])))).flat();
}

export async function dosyalariOku(l: readonly GelenDosya[], bolumler: readonly Bolum[], ilerle: (n: number) => void = () => undefined): Promise<Alinan> {
  const s: Alinan = { satirlar: [], alinmayan: [] };
  const okunacak = l.filter((x) => !SISTEM.test(x.ad)).toSorted((a, b) => a.ad.localeCompare(b.ad, 'tr', { numeric: true }));
  for (const [i, d] of okunacak.entries()) {
    ilerle(i);
    const uzanti = uzantiOf(d.ad);
    const tur = YONETIM_DOSYA_TURLERI.find((t) => t === uzanti);
    const neden = dosyaReddi(d.ad, d.veri.size);
    if (neden !== null || tur === undefined) { s.alinmayan.push({ ad: d.ad, neden: neden ?? 'Bu tür alınmaz.' }); continue; }
    try {
      const ozet = await sha256(new Uint8Array(await d.veri.arrayBuffer()));
      s.satirlar.push(dosyadanSatir({ ad: d.ad, tur, ozet, veri: d.veri }, d.klasorler, await ustBilgiOku(d.veri, uzanti), bolumler));
    } catch { s.alinmayan.push({ ad: d.ad, neden: 'Dosya okunamadı; taşınmış ya da başka programda açık olabilir.' }); }
  }
  return s;
}

// Kütüphane sayfasına bırakılan dosyalar tablo sayfasına burada geçer; adres dosya taşıyamaz.
let bekleyen: readonly GelenDosya[] = [];
export const dosyalariBirak = (l: readonly GelenDosya[]): void => { bekleyen = l; };
export const birakilanlariAl = (): readonly GelenDosya[] => { const l = bekleyen; bekleyen = []; return l; };

// Dosya sayfanın her yerine bırakılabilir.
export function useDosyaBirak(acik: boolean, al: (l: GelenDosya[]) => void): boolean {
  const [ustunde, ustundeYaz] = useState(false);
  const alRef = useRef(al);
  useEffect(() => { alRef.current = al; });
  useEffect(() => {
    if (!acik) return undefined;
    let derinlik = 0;
    const dosyaMi = (e: DragEvent) => e.dataTransfer?.types.includes('Files') === true;
    const gir = (e: DragEvent) => { if (dosyaMi(e)) { derinlik++; ustundeYaz(true); } };
    const cik = (e: DragEvent) => { if (dosyaMi(e) && --derinlik <= 0) { derinlik = 0; ustundeYaz(false); } };
    const uzerinde = (e: DragEvent) => { if (dosyaMi(e)) e.preventDefault(); };
    const birak = (e: DragEvent) => {
      if (!dosyaMi(e) || !e.dataTransfer) return;
      e.preventDefault();
      derinlik = 0;
      ustundeYaz(false);
      void birakilan(e.dataTransfer).then((l) => { alRef.current(l); });
    };
    const l = [['dragenter', gir], ['dragleave', cik], ['dragover', uzerinde], ['drop', birak]] as const;
    for (const [ad, f] of l) document.addEventListener(ad, f);
    return () => { for (const [ad, f] of l) document.removeEventListener(ad, f); };
  }, [acik]);
  return ustunde;
}
