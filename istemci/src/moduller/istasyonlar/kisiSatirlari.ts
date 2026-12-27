import { kisileriBirlestir, kisininMerkezi, yuzdeMetni, type KisiAtamasi, type KisiOzeti } from './tesis.ts';
import { istasyonBasligi, merkezBasligi } from './tesisSatirlari.ts';
import type { TesisVerisi } from './tesisVerisi.ts';

// Personel ve Yetkinlik tablolarının satırları; yalnız okunan veriden kurulur. Okunamayan yan veri null kalır, ekran "Alınamadı" yazar.
// Sözleşmedeki TEZGAH_SINIRI_EN_COK ile aynı; istemci sözleşmeden değer ithal etmez.
export const TEZGAH_SINIRI_EN_COK = 20;
export const MERKEZSIZ = 'İş merkezi atanmamış';
export const BUTUN_VARDIYALAR = 'Bütün vardiyalar';
export const kisiAnahtari = (id: number): string => `kisi:${String(id)}`;

export type Yetkinlik = NonNullable<TesisVerisi['yetkinlikler']>[number];
export interface KisiSatiri {
  k: KisiOzeti;
  merkezId: number | null; merkez: string;
  // undefined: takvim okunamadı; null: vardiyası seçilmemiş, bütün vardiyalarda sayılır.
  vardiyaId: number | null | undefined; vardiya: string | null;
  // 1950: iş merkezinde birden çok açık vardiya varken seçilmemiş vardiya çoğu zaman eksikliktir.
  vardiyaEksik: boolean; cokVardiyali: boolean;
  atamalar: string[]; pay: number;
  // null: yetkinlikler okunamadı.
  yetkinlik: { kayit: Yetkinlik | undefined; istasyonlar: string[]; dolanlar: string[]; makineler: string[]; ayarlar: string[] } | null;
  uyarilar: string[];
}

export function kisiSatirlari(v: TesisVerisi): KisiSatiri[] {
  const istasyonlar = new Map(v.istasyonlar.map((i) => [i.id, i]));
  const makineler = new Map(v.makineler.map((m) => [m.id, m]));
  const ekipler = new Map((v.ekipler ?? []).map((e) => [e.id, e]));
  const merkezler = new Map(v.merkezler.map((m, sira) => [m.id, { baslik: merkezBasligi(m), sira }]));
  const yetkinlikler = new Map((v.yetkinlikler ?? []).map((x) => [x.kisiId, x]));
  const vardiyalar = new Map((v.takvim?.vardiyalar ?? []).map((x) => [x.id, x]));
  const kisiVardiyalari = new Map((v.takvim?.kisiVardiyalari ?? []).map((x) => [x.kisiId, x.vardiyaId]));
  const istasyonKodu = (id: number) => istasyonlar.get(id)?.kod ?? `#${String(id)}`;
  const makineKodu = (id: number) => makineler.get(id)?.kod ?? `#${String(id)}`;
  const hedefAdi = (a: KisiAtamasi) => (a.tur === 'istasyon' ? istasyonKodu(a.hedefId) : a.tur === 'makine' ? makineKodu(a.hedefId) : ekipler.get(a.hedefId)?.ad ?? 'Ekip');

  const atamalar: KisiAtamasi[] = [
    ...(v.istasyonKisileri ?? []).map((a) => ({ tur: 'istasyon' as const, hedefId: a.istasyonId, ...a })),
    ...(v.makineKisileri ?? []).map((a) => ({ tur: 'makine' as const, hedefId: a.makineId, ...a })),
    ...(v.ekipUyeleri ?? []).map((a) => ({ tur: 'ekip' as const, hedefId: a.ekipId, ...a })),
  ];
  const acikVardiya = (merkezId: number | null) => new Set((v.takvim?.matris ?? [])
    .filter((x) => x.isMerkeziId === merkezId && vardiyalar.get(x.vardiyaId)?.aktif).map((x) => x.vardiyaId)).size;

  const satirlar = kisileriBirlestir(v.kisiler, atamalar).map((k): KisiSatiri => {
    const merkezId = kisininMerkezi(k, (id) => (id === null ? null : istasyonlar.get(id)?.isMerkeziId ?? null),
      (id) => makineler.get(id)?.istasyonId ?? null, (id) => ekipler.get(id)?.istasyonId ?? null);
    const kayit = yetkinlikler.get(k.id);
    const vardiyaId = v.takvim == null ? undefined : kisiVardiyalari.get(k.id) ?? null;
    const cokVardiyali = acikVardiya(merkezId) > 1;
    const vardiyaEksik = vardiyaId === null && cokVardiyali;
    const calisma = kayit?.ayrintilar ?? [];
    const ayar = kayit?.ayar ?? [];
    const yetkinlik = v.yetkinlikler == null ? null : {
      kayit,
      istasyonlar: calisma.map((a) => `${istasyonKodu(a.istasyonId)}${a.duzey === null ? '' : ` (${String(a.duzey)})`}`),
      dolanlar: [...calisma.filter((a) => !a.gecerli).map((a) => istasyonKodu(a.istasyonId)), ...ayar.filter((a) => !a.gecerli).map((a) => `${makineKodu(a.makineId)} ayar`)],
      makineler: (kayit?.makineIdleri ?? []).map(makineKodu), ayarlar: ayar.map((a) => makineKodu(a.makineId)),
    };
    const uyarilar = [
      k.atamalar.length === 0 && 'Atanmamış', vardiyaEksik && 'Vardiya seçilmemiş', yetkinlik?.istasyonlar.length === 0 && 'Yetkinliği yok',
      yetkinlik !== null && yetkinlik.dolanlar.length > 0 && `Süresi doldu: ${yetkinlik.dolanlar.join(', ')}`,
    ].filter((x) => x !== false);
    return {
      k, merkezId, merkez: merkezId === null ? MERKEZSIZ : merkezler.get(merkezId)?.baslik ?? MERKEZSIZ,
      vardiyaId, vardiya: vardiyaId === undefined ? null : vardiyaId === null ? BUTUN_VARDIYALAR : vardiyalar.get(vardiyaId)?.ad ?? `#${String(vardiyaId)}`,
      vardiyaEksik, cokVardiyali, yetkinlik, uyarilar,
      atamalar: k.atamalar.map((a) => `${hedefAdi(a)} ${yuzdeMetni(a.yuzde)}${a.baslayacak ? ' (başlayacak)' : ''}`),
      pay: k.atamalar.filter((a) => !a.baslayacak).reduce((t, a) => t + Number(a.yuzde), 0),
    };
  });
  const sira = (r: KisiSatiri) => (r.merkezId === null ? Number.MAX_SAFE_INTEGER : merkezler.get(r.merkezId)?.sira ?? Number.MAX_SAFE_INTEGER);
  return satirlar.sort((a, b) => sira(a) - sira(b) || a.k.ad.localeCompare(b.k.ad, 'tr'));
}

// Vardiya modülünün tek tanımı (Vardiya sayfası da aynısını gösterir): vardiyası seçilmeyen kişi iş merkezinin her açık vardiyasında sayılır.
export interface KadroSatiri { id: number; merkez: string; vardiyalar: ReadonlyMap<number, readonly string[]>; toplam: number }
export function kadroSatirlari(v: TesisVerisi, takvim: NonNullable<TesisVerisi['takvim']>): KadroSatiri[] {
  const adlar = new Map(kisiSatirlari(v).map((r) => [r.k.id, r.k.ad]));
  return v.merkezler.flatMap((m): KadroSatiri[] => {
    const kadro = takvim.kadro.filter((x) => x.isMerkeziId === m.id);
    const toplam = new Set(kadro.flatMap((x) => x.kisiIdleri)).size;
    if (toplam === 0) return [];
    const kisileri = (vardiyaId: number) => (kadro.find((x) => x.vardiyaId === vardiyaId)?.kisiIdleri ?? []).map((id) => adlar.get(id) ?? 'Adı okunamadı');
    return [{ id: m.id, merkez: merkezBasligi(m), vardiyalar: new Map(takvim.vardiyalar.map((x) => [x.id, kisileri(x.id)])), toplam }];
  });
}

export interface EkipSatiri { e: NonNullable<TesisVerisi['ekipler']>[number]; istasyon: string | null; uyeler: string[] | null }
export function ekipSatirlari(v: TesisVerisi): EkipSatiri[] {
  const istasyonlar = new Map(v.istasyonlar.map((i) => [i.id, istasyonBasligi(i)]));
  return (v.ekipler ?? []).map((e) => ({
    e, istasyon: e.istasyonId === null ? null : istasyonlar.get(e.istasyonId) ?? `#${String(e.istasyonId)}`,
    uyeler: v.ekipUyeleri == null ? null : v.ekipUyeleri.filter((u) => u.ekipId === e.id).map((u) => `${u.kisiAd} ${yuzdeMetni(u.yuzde)}${u.baslayacak ? ' (başlayacak)' : ''}`),
  }));
}
