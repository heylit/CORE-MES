import type { FormVerisi } from '../AdimliForm.tsx';
import { parcaAnahtari } from '../kurallar.ts';
import type { Emir, Lot, Muayene, Ncr } from '../tipler.ts';
import { emirDegeri } from '../uretimden.ts';

// Bildirim formunun "İş emri, lot ya da parça" seçimi: seçilen kaynağın bilgisi alanlara yazılır.
export interface Kaynak { deger: string; baslik: string; alt: string; alanlar: FormVerisi }

const dolu = (v: unknown): string => String(v ?? '').trim();
const birlestir = (...l: unknown[]): string => l.map(dolu).filter(Boolean).join(' · ');

export function kaynaklariKur(
  v: { emir: readonly Emir[]; lot: readonly Lot[]; insp: readonly Muayene[]; ncr: readonly Ncr[] }, parcalar: readonly { no: string; ad: string }[],
): Kaynak[] {
  const emirler = v.emir.filter((e) => dolu(e.no)).map((e): Kaynak => ({
    deger: `e:${e.no!}`, baslik: birlestir(e.no, e.parcaNo, e.parcaAdi), alt: birlestir(e.tip, e.miktar === null || e.miktar === undefined ? '' : `${String(e.miktar)} adet`, emirDegeri(e, 'musteri')),
    alanlar: { emir: e.no, parcaNo: dolu(e.parcaNo), parcaAdi: dolu(e.parcaAdi), proje: dolu(e.proje), tedarikci: dolu(e.tedarikci) },
  }));
  // Aynı lot numarası iki parçada olabilir; ikisi ayrı seçenektir.
  const lotlar = new Map<string, Kaynak>();
  const lotEkle = (lot: unknown, r: { parcaNo?: string; parcaAdi?: string; emir?: string; tedarikci?: string; rev?: unknown; proje?: unknown }) => {
    if (!dolu(lot)) return;
    const deger = `l:${dolu(lot)}|${parcaAnahtari(r.parcaNo)}`;
    if (!lotlar.has(deger)) {
      lotlar.set(deger, {
        deger, baslik: `Lot ${dolu(lot)}`, alt: birlestir(r.parcaNo, r.parcaAdi, r.emir),
        alanlar: { lot: dolu(lot), parcaNo: dolu(r.parcaNo), parcaAdi: dolu(r.parcaAdi), emir: dolu(r.emir), rev: dolu(r.rev), proje: dolu(r.proje), tedarikci: dolu(r.tedarikci) },
      });
    }
  };
  for (const l of v.lot) if (l.tip !== 'reset') lotEkle(l.lotNo, l);
  for (const i of v.insp) lotEkle(i.lot, i);
  for (const n of v.ncr) lotEkle(n.lot, n);
  return [...emirler, ...lotlar.values(), ...parcalar.map((p): Kaynak => ({ deger: `p:${p.no}`, baslik: birlestir(p.no, p.ad), alt: 'Parça', alanlar: { parcaNo: p.no, parcaAdi: p.ad } }))];
}

const ALANLAR = ['emir', 'lot', 'parcaNo', 'parcaAdi', 'rev', 'proje', 'tedarikci'] as const;
const KIMLIK: ReadonlySet<string> = new Set(['emir', 'lot', 'parcaNo', 'parcaAdi']);

// Seçilenin kimlik alanları her zaman yazılır; ötekilerde kişinin yazdığı durur. Yeni seçimde karşılığı olmayan ve elle yazılmamış alan boşalır:
// başka parçanın lotu, revizyonu ya da iş emri kayıtta kalmasın. Dönen elle, seçilenin ezdiği alanları içermez.
export function kaynaktanDoldur(d: FormVerisi, k: Kaynak | undefined, elle: ReadonlySet<string>): { degisen: FormVerisi; elle: Set<string> } {
  const degisen: FormVerisi = {}, kalan = new Set(elle);
  for (const a of ALANLAR) {
    const v = dolu(k?.alanlar[a]);
    if (v !== '' && (!elle.has(a) || dolu(d[a]) === '' || KIMLIK.has(a))) { degisen[a] = v; kalan.delete(a); }
    else if (!elle.has(a) && dolu(d[a]) !== '') degisen[a] = '';
  }
  return { degisen, elle: kalan };
}
// Formun açılış değerlerine uyan seçenek (üretim emrinden ya da parçadan gelindiyse).
export const baslangicKaynagi = (d: FormVerisi, l: readonly Kaynak[]): Kaynak | undefined =>
  (dolu(d.emir) ? l.find((k) => k.deger === `e:${dolu(d.emir)}`) : undefined) ?? (dolu(d.lot) ? l.find((k) => k.deger === `l:${dolu(d.lot)}|${parcaAnahtari(d.parcaNo)}`) : undefined)
  ?? (dolu(d.parcaNo) ? l.find((k) => k.deger.startsWith('p:') && parcaAnahtari(k.deger.slice(2)) === parcaAnahtari(d.parcaNo)) : undefined);
