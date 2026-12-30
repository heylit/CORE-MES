import type { ElleDuzeltmeBilgisi, ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { FormOzeti, FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../ortak/arayuz/durum.ts';
import { SAAT_ORNEGI, elleZamanCoz, elleZamanMetni } from './uretim-akisi-giris.ts';

// "Kaydı düzelt" formunun değerleri, eksikleri ve özeti (4401 D2, 5502). Kaydı ve engelleri sunucu denetler.
export interface DuzeltmeDegerleri { emir: string; adim: string; ureten: string; makine: string; baslangic: string; bitis: string; adet: string; hurdaNedeni: string; neden: string }
export type DuzeltmeAlani = keyof DuzeltmeDegerleri;
type Emir = ElleHareketSecenekleri['emirler'][number];
type Adim = Emir['adimlar'][number];

export const uretimAdimlari = (s: ElleHareketSecenekleri, emir: string): Adim[] => (s.emirler.find((e) => String(e.id) === emir)?.adimlar ?? []).filter((a) => a.tur === 'uretim');
export const adimiBul = (s: ElleHareketSecenekleri, d: Pick<DuzeltmeDegerleri, 'emir' | 'adim'>): Adim | undefined => uretimAdimlari(s, d.emir).find((a) => String(a.id) === d.adim);
export const uretenler = (s: ElleHareketSecenekleri, adim: Adim | undefined) => s.operatorler.filter((k) => adim === undefined || adim.operatorIdleri.includes(k.id));

/** Ekranda görünen ile giden aynıdır: seçenekte olmayan adım, üreten ve makine değerde de kalmaz. */
export function secenegeUydur(s: ElleHareketSecenekleri, d: DuzeltmeDegerleri): DuzeltmeDegerleri {
  const adim = adimiBul(s, d);
  return {
    ...d, adim: adim === undefined ? '' : d.adim,
    ureten: uretenler(s, adim).some((k) => String(k.id) === d.ureten) ? d.ureten : '',
    makine: adim?.makineler.some((m) => String(m.id) === d.makine) === true ? d.makine : '',
  };
}

const metin = (n: number | null): string => (n === null ? '' : String(n));
export const kayitliDegerler = (b: ElleDuzeltmeBilgisi): DuzeltmeDegerleri => ({
  emir: String(b.emirId), adim: metin(b.kayit.isEmriId), ureten: metin(b.kayit.operatorId), makine: metin(b.kayit.makineId),
  baslangic: elleZamanMetni(b.kayit.baslangic), bitis: elleZamanMetni(b.kayit.bitis), adet: String(b.adet), hurdaNedeni: metin(b.hurdaNedeniId), neden: '',
});

const ADET = /^\s*\d{1,9}\s*$/;
export function duzeltmeHatalari(d: DuzeltmeDegerleri, tur: 'saglam' | 'hurda', simdi: Date): Partial<Record<DuzeltmeAlani, string>> {
  const h: Partial<Record<DuzeltmeAlani, string>> = {};
  if (d.adim === '') h.adim = 'Adımı seçin.';
  if (d.ureten === '') h.ureten = 'Üreteni seçin.';
  if (elleZamanCoz(d.baslangic, simdi) === undefined) h.baslangic = SAAT_ORNEGI;
  if (elleZamanCoz(d.bitis, simdi) === undefined) h.bitis = SAAT_ORNEGI;
  if (!ADET.test(d.adet) || Number(d.adet) === 0) h.adet = 'Adet 1 ya da daha büyük tam sayı olmalı.';
  if (tur === 'hurda' && d.hurdaNedeni === '') h.hurdaNedeni = 'Hurda nedenini seçin.';
  if (d.neden.trim() === '') h.neden = 'Düzeltme nedenini yazın.';
  return h;
}

export function duzeltmeOzeti({ d, b, s, tur, emirNo, simdi, engelVar }: {
  d: DuzeltmeDegerleri; b: ElleDuzeltmeBilgisi; s: ElleHareketSecenekleri; tur: 'saglam' | 'hurda'; emirNo: string | null; simdi: Date; engelVar: boolean;
}): FormOzeti {
  const eski = kayitliDegerler(b), hatalar = duzeltmeHatalari(d, tur, simdi);
  const emirAdi = (id: string) => s.emirler.find((e) => String(e.id) === id)?.no ?? (id === eski.emir ? emirNo : null) ?? 'listede yok';
  const adimAdi = (v: DuzeltmeDegerleri) => { const a = adimiBul(s, v); return a === undefined ? null : `OP ${String(a.opNo)}`; };
  const kisiAdi = (id: string) => (id === '' ? null : s.operatorler.find((k) => String(k.id) === id)?.ad ?? null);
  const makineAdi = (v: DuzeltmeDegerleri) => { const m = adimiBul(s, v)?.makineler.find((x) => String(x.id) === v.makine); return m !== undefined ? m.kod : v.makine === '' ? 'adımın makinesi' : 'listede olmayan'; };
  // Dar özette tarih ile saat ayrı satırlara düşmesin: bu yılın yılı yazılmaz, kutuda durur.
  const zaman = (v: string) => (v.trim() === '' ? 'boş' : v.trim().replace(`.${String(simdi.getFullYear())} `, ' '));
  // Aynı an başka yazılışla ("08:30") değişiklik sayılmaz.
  const an = (v: string) => { const z = elleZamanCoz(v, simdi); return typeof z === 'string' && z.includes('T') ? String(Date.parse(z)) : z; };
  const neden = (id: string) => b.hurdaNedenleri.find((x) => String(x.id) === id)?.ad ?? null;
  const adet = (v: string) => (ADET.test(v) ? sayiYaz(Number(v)) : v.trim() === '' ? null : v.trim());
  const degisen: string[] = [];
  const satir = (ad: string, alan: DuzeltmeAlani, eskiAd: string | null, yeniAd: string | null, ayni: boolean, zorunlu = true): FormOzetSatiri => {
    if (yeniAd === null) return { ad, deger: null, zorunlu, git: alan };
    if (hatalar[alan] !== undefined) return { ad, deger: yeniAd, varsayilan: 'hatalı', git: alan };
    if (ayni) return { ad, deger: yeniAd, yon: 'ayni', git: alan };
    degisen.push(ad.toLocaleLowerCase('tr-TR'));
    return { ad, deger: eskiAd === null ? yeniAd : `${eskiAd} → ${yeniAd}`, git: alan };
  };
  const satirlar = [
    satir('Emir', 'emir', emirAdi(eski.emir), emirAdi(d.emir), d.emir === eski.emir), satir('Adım', 'adim', adimAdi(eski), adimAdi(d), d.adim === eski.adim),
    satir('Üreten', 'ureten', kisiAdi(eski.ureten), kisiAdi(d.ureten), d.ureten === eski.ureten), satir('Makine', 'makine', eski.makine === '' ? 'yazılmamış' : makineAdi(eski), makineAdi(d), d.makine === eski.makine),
    satir('Başlangıç', 'baslangic', zaman(eski.baslangic), zaman(d.baslangic), an(d.baslangic) === an(eski.baslangic)), satir('Bitiş', 'bitis', zaman(eski.bitis), zaman(d.bitis), an(d.bitis) === an(eski.bitis)),
    satir(tur === 'saglam' ? 'Sağlam' : 'Hurda', 'adet', adet(eski.adet), adet(d.adet), Number(d.adet) === b.adet),
    ...(tur === 'hurda' ? [satir('Hurda nedeni', 'hurdaNedeni', neden(eski.hurdaNedeni), neden(d.hurdaNedeni), d.hurdaNedeni === eski.hurdaNedeni)] : []),
    { ad: 'Düzeltme nedeni', deger: d.neden.trim() === '' ? null : 'yazıldı', zorunlu: true, git: 'neden' },
  ];
  return {
    baslik: 'Yazılacak kayıt', sonuc: hatalar.adet === undefined ? `${sayiYaz(Number(d.adet))} ${tur === 'saglam' ? 'sağlam' : 'hurda'}` : 'Adet yok',
    not: engelVar ? 'Engelleri onaylayın ya da bilgileri düzeltin.' : degisen.length === 0 ? 'Değişen bir şey yok.' : `Değişen: ${degisen.join(', ')}.`, satirlar,
  };
}
