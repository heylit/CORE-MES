import { calismaDegeri, termin, type Is } from '../satis/test-veri.ts';

// Malzeme ve fason testlerinin uydurma verisi. Çalışma satis/test-veri.ts'tedir; işlerin hepsi bugün 08:00'de başlar. Malzeme numaraları planın
// kimliğidir, ekranda stok kartının kodu (ORN-HM-…) yazar.
const m = (kod: string, miktar = 1) => ({ kod, miktar });
export const ISLER: Is[] = [
  // Geç: fasona gidecek, geliş günü girilmemiş; malzemesi eksik.
  { id: '10', C: 80, termin: termin(80, -10), malzeme: [m('11', 2)] },
  { id: '20', urun: 'U2', C: 80, termin: termin(80, 90), malzeme: [m('11'), m('12'), m('13'), m('15')] },
  { id: '40', urun: 'U2', C: 80, termin: termin(80, -30), malzeme: [m('14'), m('16'), m('17')] },
];
export const MALZEME_EKI = {
  malzemeler: [
    { kod: '11', ad: 'ORNEK Çubuk', birim: 'kg', birimFiyat: 10 }, { kod: '12', ad: 'ORNEK Levha', birim: 'kg' }, { kod: '13', ad: 'ORNEK Boru', birim: 'kg' }, { kod: '14', ad: 'ORNEK Lama', birim: 'kg' },
    { kod: '15', ad: 'ORNEK Profil', birim: 'kg', tedarikGun: 1 }, { kod: '16', ad: 'ORNEK Saç', birim: 'kg', tedarikGun: 5 }, { kod: '17', ad: 'ORNEK Tel', birim: 'kg' },
  ],
};
export const calisma = (isler: readonly Is[] = ISLER, ek: Record<string, unknown> = {}, plan = true): Record<string, unknown> => calismaDegeri(isler, { ...MALZEME_EKI, ...ek }, plan);
const STOK: Readonly<Record<string, number>> = { 11: 5, 12: 100 };
const siparis = (id: number, malzemeId: number, beklenenTeslim: string | null) => ({ id, siparisNo: `ORN-SA-${String(id)}`, talepNo: null, tedarikciAdi: 'ORNEK Tedarik', malzemeId, malzemeTur: null, kalemAdi: 'ORNEK', miktar: '10', kalanMiktar: '10', birim: 'kg', beklenenTeslim });
export const STOK_CEVAPLARI = {
  kartlar: {
    satirlar: MALZEME_EKI.malzemeler.map((x) => { const q = String(STOK[x.kod] ?? 0); return { malzemeId: Number(x.kod), ad: x.ad, stokKodu: `ORN-HM-${x.kod}`, tur: null, birim: 'kg', toplam: q, serbest: q, statude: '0', rezerve: '0', kritikSeviye: null, durum: 'yeterli', konumSayisi: 1, konumlar: [] }; }),
    toplam: MALZEME_EKI.malzemeler.length, sayfa: 1, sayfaBoyu: 200,
  },
  siparisler: { satirlar: [siparis(1, 13, '2026-10-20'), siparis(2, 14, null)] },
  talepler: { takip: [{ tur: 'malzeme', malzemeNo: 17, birim: 'kg', karsilayanlar: [{ tur: 'talep', miktar: '10', birim: 'kg' }] }] },
};

// Sunucunun verilmemiş malzeme cevabı: verilen'de olmayan malzemeye hiç verilmemiştir (iş -> malzeme -> verilen). Stok, stok kartlarınınkidir.
export const kalanCevabi = (isler: readonly Is[], verilen: Readonly<Record<string, Readonly<Record<string, number>>>> = {}, yolda: Readonly<Record<string, number>> = {}) => ({
  emirler: Object.fromEntries(isler.map((x) => [x.id, ((x.malzeme ?? []) as { kod: string; miktar: number }[]).map((r) => ({ kod: r.kod, dugum: null, opNo: 10, kalan: Math.max(0, r.miktar * 10 - (verilen[x.id]?.[r.kod] ?? 0)) }))])),
  stok: Object.fromEntries(MALZEME_EKI.malzemeler.map((x) => [x.kod, { serbest: STOK[x.kod] ?? 0, yolda: yolda[x.kod] ?? 0 }])),
});
