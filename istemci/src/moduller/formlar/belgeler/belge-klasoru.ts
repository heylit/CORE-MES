import type { YonetimSecenekleri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { dosyaAdiniOku, type YonetimBelgesiTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { sadelestir } from '../../../ortak/veri/arama-metni.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { pdfReddi } from './pdf-sec.ts';

export type AlmaSonucu = 'alinacak' | 'alindi' | 'yeni-surum' | 'vardi' | 'alinamaz';
export interface AlmaSatiri {
  istek: string; dosya: File; numara: string; ad: string; tur: YonetimBelgesiTuru | null; bolumId: number | null; revNo: string | null; sonuc: AlmaSonucu; neden: string | null;
}

const sade = (m: string) => sadelestir(m).replaceAll(' ', '');
// İşletim sisteminin kendi yazdığı dosyalar listede yer tutmaz.
const SISTEM = /^(\.|~\$|thumbs\.db$|desktop\.ini$)/i;

// Bölüm numaradaki koddan, yoksa dosyanın durduğu klasörün adından okunur. İkisi de tutmazsa boştur, kişi seçer.
function bolumuBul(d: File, numara: string, bolumler: YonetimSecenekleri['bolumler']): number | null {
  const parcalar = numara.split(/[.-]/).map(sade);
  const klasorler = d.webkitRelativePath.split('/').slice(0, -1).toReversed().map(sade);
  const koddan = bolumler.filter((b) => parcalar.includes(sade(b.kod)));
  if (koddan.length === 1) return koddan[0]?.id ?? null;
  for (const k of klasorler) {
    const b = bolumler.find((x) => k === sade(x.ad) || k === sade(x.kod));
    if (b !== undefined) return b.id;
  }
  return null;
}

export function belgeKlasoruOku(dosyalar: readonly File[], bolumler: YonetimSecenekleri['bolumler']): AlmaSatiri[] {
  const satirlar = dosyalar.filter((d) => !SISTEM.test(d.name)).map((dosya): AlmaSatiri => {
    const ret = pdfReddi(dosya);
    const o = dosyaAdiniOku(dosya.name);
    const neden = ret ?? (o === null ? 'Dosya adının başında belge numarası okunamadı.' : null);
    return {
      istek: yeniIstekKimligi(), dosya, numara: o?.numara ?? '', ad: o?.ad ?? dosya.name, tur: o?.tur ?? null, revNo: o?.revNo ?? null,
      bolumId: o === null ? null : bolumuBul(dosya, o.numara, bolumler), sonuc: neden === null ? 'alinacak' : 'alinamaz', neden,
    };
  });
  const sayi = new Map<string, number>();
  for (const s of satirlar) if (s.sonuc === 'alinacak') sayi.set(sade(s.numara), (sayi.get(sade(s.numara)) ?? 0) + 1);
  // Hangisinin doğru olduğu bilinmez: ikisi de alınmaz.
  return satirlar.map((s) => (s.sonuc === 'alinacak' && (sayi.get(sade(s.numara)) ?? 0) > 1 ? { ...s, sonuc: 'alinamaz', neden: 'Aynı numara klasörde birden çok dosyada; birini bırakın.' } : s));
}

// Dosyanın son değişiklik günü, bu bilgisayarın saatiyle.
export function dosyaGunu(d: File): string {
  const t = new Date(d.lastModified);
  const iki = (n: number) => String(n).padStart(2, '0');
  return `${String(t.getFullYear())}-${iki(t.getMonth() + 1)}-${iki(t.getDate())}`;
}
