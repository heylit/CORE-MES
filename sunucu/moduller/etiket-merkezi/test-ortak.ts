import type { OnizlemeOgesi, Sablon } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { HataliKaydiOzeti, RefakatKartiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { TeslimEtiketi } from '../stok/disari.ts';
import { IZGARALAR } from './kunye-cizimi.ts';
import { adliKunye, hataliKunyesi, koliKunyesi, malzemeKunyesi, rafKunyesi, refakatKunyesi, uretimKunyesi, type EtiketIsi, type KaynakGirdisi, type KaynakLotu } from './kunye-kurallar.ts';
import {
  acilisSatiriDegerleri, basimGunu, hataliParcaDegerleri, istasyonDegerleri, kaliteDurumDegerleri, konumDegerleri, malzemeDegerleri, malzemeEtiketiDegerleri, metinGenisligi, rafDegerleri, refakatPartisiDegerleri,
  sevkKoliDegerleri, teslimDegerleri, type AlanDegerleri, type MalzemeEtiketiGirdisi, type MalzemeGirisOzeti,
} from './kurallar.ts';

// Künyeli etiketlerin uydurma kayıtlardan örnekleri: çizim testi ve ekran denemesi aynı listeyi kullanır.
export const BASIM = new Date('2026-12-29T14:40:00Z');
const GKK: MalzemeGirisOzeti = { gkkNo: 'GKK-000031', gkkZaman: '2026-12-28T09:30:00Z', kabulMiktar: '120', hataliMiktar: '0', karar: null, ncrNo: null, not: null };
export const MALZEME: MalzemeEtiketiGirdisi = {
  lotNo: 'LT-000123', malzemeId: 1001, malzemeAd: 'Örnek çelik mil Ø50', malzemeKod: 'ORN-0001', malzemeTuru: 'hammadde', birim: 'kg', tedarikciPartiNo: 'ORN-P-01', dokumNo: 'ORN-D-01', sertifikaNo: 'ORN-S-01',
  giris: '2026-12-28T07:15:00Z', girisMiktar: '120', belgeNo: 'MK-000045', konumKod: 'A01-02-3', miktar: '120', malKabulSatirId: 45, konumTur: 'raf', rafOnerisi: null, kaliteDurumu: 'serbest', gkk: GKK, gkkyeGirdi: true,
  ozellik: { kalite: '42CrMo4', durum: 'Islah (+QT)', islem: 'Gerilim giderme', olcu: 'Ø50×3000 mm' }, tedarikci: 'Örnek Çelik A.Ş.', siparisNo: 'ORN-SA-000123',
};
const TESLIM: TeslimEtiketi = {
  id: 124, no: 'TS-000124', durum: 'yolda', malzemeId: 1, statuId: 1, partiId: 1, malzemeKod: 'ORN-FL-01', malzemeAd: 'Örnek flanş', miktar: '40', birim: 'adet', statuAd: 'OP 20 sonrası', 
  kaynak: { ad: 'Örnek Freze 1', opNo: 20, depo: false }, hedef: { ad: 'Örnek Kontrol', opNo: 30, depo: false, sevk: false },
  uretimEmriId: 4512, emirNo: 'UE-004512', lotNo: 'UL-2600001', gonderenAd: 'Örnek Operatör', gonderim: '2026-12-29T11:05:00Z', uretimLotu: true,
};
export const HATALI: HataliKaydiOzeti = {
  id: 7, uretimEmri: { id: 4512, emirNo: 'UE-004512', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş' }, isEmri: { id: 1, opNo: 20, ad: 'Örnek frezeleme' }, hedefEmir: { id: 4512, emirNo: 'UE-004512' }, kaliteIsEmriId: 1, reworkIsEmriId: null,
  hurdaNedeni: { id: 1, kod: 'ORN', ad: 'Örnek ölçü dışı' }, adet: 2, aciklama: null, kisi: { id: 1, ad: 'Örnek Operatör' }, makine: null, zaman: '2026-12-29T07:42:00Z', karar: null, kararKisi: null, kararZamani: null, kararNotu: null,
  ncrKimlik: null, arsivde: false, lot: { karantina: 'UL-2600001-H', dogan: null },
};
export const IS: EtiketIsi = { emirNo: 'UE-004512', proje: 'ORN-PRJ-07 · Örnek pompa' };
export const UZUN_IS: EtiketIsi = { emirNo: 'ORN-PRJ07-ORNFL01-26-12-001', proje: 'ORN-PRJ-07 · Örnek uzun adlı pompa gövdesi projesi' };
export const lot = (no: string, gkkNo: string | null, e: Partial<KaynakLotu> = {}): KaynakLotu => ({
  lotNo: no, ad: 'Örnek çelik mil Ø50', birim: 'kg', sertifikaNo: 'ORN-S-01', dokumNo: 'ORN-D-01', tedarikciPartiNo: 'ORN-P-01', gkkyeGirdi: gkkNo === null ? null : true, gkk: gkkNo === null ? null : { ...GKK, gkkNo }, ...e,
});
const kaynak = (lotlar: KaynakLotu[], e: Partial<KaynakGirdisi> = {}): KaynakGirdisi => ({ lotlar, lotsuz: false, altParcali: false, isiBilinmiyor: false, ...e });
const L1 = lot('LT-000123', 'GKK-000031'), L2 = lot('LT-000130', 'GKK-000034'), L3 = lot('LT-000131', 'GKK-000035');
export const KAYNAKLAR: Record<string, KaynakGirdisi> = {
  'tek lot': kaynak([L1]), 'iki lot': kaynak([L1, L2]), 'üç lot, kalanı lotsuz': kaynak([L1, L2, L3], { lotsuz: true }), "üç lot, birinin GKK'sı yok": kaynak([L1, L2, lot('LT-000131', null)]),
  'üç lot, ikisi ayrı nedenle numarasız': kaynak([L1, lot('LT-000130', null, { gkkyeGirdi: true }), lot('LT-000131', null, { gkkyeGirdi: false })]),
  "tek lot, GKK'sı yok": kaynak([lot('LT-000098', null)]), 'tek lot, kalanı lotsuz': kaynak([L1], { lotsuz: true }), 'tek lot, işi bilinmiyor': kaynak([L1], { isiBilinmiyor: true }), 'lotu yazılmamış': kaynak([], { lotsuz: true }), 'malzeme verilmemiş': kaynak([]), 'alt parçalı': kaynak([], { altParcali: true }),
};

const basimli = (d: AlanDegerleri): AlanDegerleri => ({ ...d, basimYazi: basimGunu(BASIM) });
export function teslimOrnegi(is: EtiketIsi | null, k: KaynakGirdisi, e: Partial<TeslimEtiketi> = {}): AlanDegerleri {
  const t = { ...TESLIM, emirNo: is?.emirNo ?? null, ...e };
  const d = teslimDegerleri(t, BASIM);
  return basimli({ ...d, ...uretimKunyesi(d, { is, kaynak: k, son: { ad: 'TESLİM NO', deger: t.no } }) });
}
type MalzemeEki = Parameters<typeof malzemeKunyesi>[2];
export const AYRILAN_YOK: MalzemeEki = { isler: [], ayrilanlar: [], asilLot: null };
export function malzemeOrnegi(e: Partial<MalzemeEtiketiGirdisi> = {}, ek: Partial<MalzemeEki> = {}): AlanDegerleri {
  const g = { ...MALZEME, ...e };
  const d = { ...(g.kaliteDurumu === null ? {} : kaliteDurumDegerleri({ ...g, konumKod: g.konumKod ?? '', miktar: g.miktar ?? '0', kaliteDurumu: g.kaliteDurumu }, BASIM)), ...malzemeEtiketiDegerleri(g, BASIM) };
  return basimli({ ...d, ...malzemeKunyesi(d, g, { ...AYRILAN_YOK, ...ek }, BASIM) });
}
export function acilisOrnegi(bekliyor: boolean): AlanDegerleri {
  const g = { ...MALZEME, paletNo: 2, bekliyor, belgeNo: null, siparisNo: null, tedarikci: null, malKabulSatirId: null, kaliteDurumu: null, gkk: null, gkkyeGirdi: null };
  const d = acilisSatiriDegerleri(g, BASIM);
  return basimli({ ...d, ...malzemeKunyesi(d, g, AYRILAN_YOK, BASIM) });
}
export function hataliOrnegi(karar: HataliKaydiOzeti['karar'], k: KaynakGirdisi, e: Partial<HataliKaydiOzeti> = {}, is: EtiketIsi = IS): AlanDegerleri {
  const h: HataliKaydiOzeti = {
    ...HATALI, ...(karar === null ? {} : { karar, kararKisi: { id: 2, ad: 'Örnek Kaliteci' }, kararZamani: '2026-12-29T10:20:00Z', ncrKimlik: 'ORN-NCR-12', kararNotu: 'Örnek karar notu' }), ...e,
  };
  const d = hataliParcaDegerleri(h, BASIM, true);
  return basimli({ ...d, ...hataliKunyesi(d, h, { is, kaynak: k }) });
}

const TEK = KAYNAKLAR['tek lot']!;
const RET = { hataliMiktar: '120', kabulMiktar: '0', ncrNo: 'ORN-NCR-12' };
export const COK_UZUN_IS: EtiketIsi = { emirNo: 'ORN.PRJ07-ORN-FLN-00002-26-12-001/1', proje: UZUN_IS.proje };
const AYRILAN = [{ emirNo: IS.emirNo, miktar: '80' }];
export const URETIM_LOTU = { lotNo: 'UL-2600001', malKabulSatirId: null, tedarikci: null, siparisNo: null, belgeNo: null, sertifikaNo: null, dokumNo: null, tedarikciPartiNo: null, gkk: null, gkkyeGirdi: null, konumTur: 'istasyon' } as const;
const UZUN_MALZEME = { malzemeAd: 'Örnek uzun adlı sıcak çekilmiş ıslah çeliği yuvarlak mil Ø50', malzemeKod: 'ORN-HM-42CRMO4-050-3000', tedarikci: 'Örnek Uzun Unvanlı Çelik Sanayi ve Ticaret A.Ş.' };
const UZUN_HATALI: Partial<HataliKaydiOzeti> = {
  uretimEmri: { id: 4512, emirNo: UZUN_IS.emirNo, parcaNo: 'ORN-FL-0001-02-REV', parcaAd: 'Örnek uzun adlı bağlantı flanşı arka kapak' },
  hurdaNedeni: { id: 1, kod: 'ORN', ad: 'Örnek ölçü dışı, çap alt sınırın altında' }, kisi: { id: 1, ad: 'Örnek Uzunadlı Operatör' }, kararNotu: 'Örnek karar notu biraz uzun yazıldı',
};
// Tasarım (ölçüsüz anahtar), örneğin adı, alan değerleri.
export const KUNYE_ORNEKLERI: readonly (readonly [tasarim: string, ad: string, degerler: AlanDegerleri])[] = [
  ...Object.entries(KAYNAKLAR).map(([ad, k]) => ['teslim', `teslim, ${ad}`, teslimOrnegi(IS, k)] as const),
  ['teslim', 'teslim, uzun emir ve parça', teslimOrnegi(UZUN_IS, TEK, { malzemeKod: 'ORN-FL-0001-02-REV', malzemeAd: 'Örnek uzun adlı bağlantı flanşı arka kapak', gonderenAd: 'Örnek Uzunadlı Operatör' })],
  ['teslim', 'teslim, işe bağlı değil', teslimOrnegi(null, TEK, { lotNo: null })],
  ['malzeme-etiketi', 'malzeme, kabulde', malzemeOrnegi({ kaliteDurumu: 'karar_bekliyor', gkk: null, konumTur: 'kabul', konumKod: 'ORN-KABUL' }, { isler: [IS] })],
  ['malzeme-etiketi', 'malzeme, sayım', acilisOrnegi(false)], ['malzeme-etiketi', 'malzeme, sayım kart onayında', acilisOrnegi(true)],
  ['malzeme-durum', 'malzeme, rafta ve ayrılmış', malzemeOrnegi({}, { isler: [IS], ayrilanlar: AYRILAN })], ['malzeme-durum', 'malzeme, ayrılmamış', malzemeOrnegi()],
  ['malzeme-durum', 'malzeme, iki işe ayrılmış', malzemeOrnegi({}, { ayrilanlar: [...AYRILAN, { emirNo: 'UE-004530', miktar: '30' }] })],
  ['malzeme-durum', 'malzeme, iade', malzemeOrnegi({ tedarikci: null, siparisNo: null, gkk: null, gkkyeGirdi: false }, { asilLot: 'LT-000088' })],
  ...Object.entries(KAYNAKLAR).flatMap(([ad, k]) => [false, true].map((urun) => ['malzeme-durum', `malzeme, ${urun ? 'biten parça' : 'üretim lotu'}, ${ad}`,
    malzemeOrnegi(URETIM_LOTU, { isler: [IS], uretimden: { kaynak: k, urun, tedarikci: 'Örnek Çelik A.Ş.' } })] as const)),
  ['malzeme-durum', 'malzeme, işi bilinmiyor', malzemeOrnegi({}, { isiBilinmiyor: true })], ['malzeme-durum', 'malzeme, kalanı işsiz', malzemeOrnegi({}, { isler: [IS], kalaniIssiz: true })],
  ['malzeme-durum', 'malzeme, uzun numaralı iki iş ve kalanı işsiz', malzemeOrnegi({}, { isler: [COK_UZUN_IS, UZUN_IS], kalaniIssiz: true })], ['malzeme-durum', 'malzeme, uzun numara ve kalanı işsiz', malzemeOrnegi({}, { isler: [COK_UZUN_IS], kalaniIssiz: true })],
  ['malzeme-durum', 'malzeme, uzun unvanlı iade', malzemeOrnegi(UZUN_MALZEME, { asilLot: 'LT-000088' })],
  ['malzeme-durum', 'malzeme, şartlı', malzemeOrnegi({ kaliteDurumu: 'sartli', gkk: { ...GKK, ...RET, karar: 'sartli_kabul', not: 'Örnek şart' } })],
  ['malzeme-durum', 'malzeme, hatalı', malzemeOrnegi({ kaliteDurumu: 'karar_bekliyor', gkk: { ...GKK, ...RET } })],
  ['malzeme-durum', 'malzeme, red', malzemeOrnegi({ kaliteDurumu: 'red', gkk: { ...GKK, ...RET, karar: 'red' } })],
  ['malzeme-durum', 'malzeme, uzun', malzemeOrnegi({ ...UZUN_MALZEME, kaliteDurumu: 'red', gkk: { ...GKK, ...RET, karar: 'red' } }, { isler: [UZUN_IS], ayrilanlar: [{ emirNo: UZUN_IS.emirNo, miktar: '1250.5' }] })],
  ['teslim', 'teslim, bölünmüş işin uzun numarası', teslimOrnegi(COK_UZUN_IS, TEK)],
  ['malzeme-durum', 'malzeme, uzun numaralı iki iş', malzemeOrnegi({}, { isler: [COK_UZUN_IS, UZUN_IS], ayrilanlar: [COK_UZUN_IS, UZUN_IS].map(({ emirNo }) => ({ emirNo, miktar: '1250.5' })) })],
  ['malzeme-durum', 'malzeme, uzun numaralı üç iş', malzemeOrnegi({}, { isler: [COK_UZUN_IS, UZUN_IS, IS], ayrilanlar: [{ emirNo: COK_UZUN_IS.emirNo, miktar: '1250.5' }] })],
  ...([null, 'kabul', 'sartli_kabul', 'rework', 'hurda', 'red'] as const).map((k) => ['hatali-parca', `hatalı, ${k ?? 'karar bekliyor'}`, hataliOrnegi(k, TEK)] as const),
  ...Object.entries(KAYNAKLAR).slice(1).map(([ad, k]) => ['hatali-parca', `hatalı, ${ad}`, hataliOrnegi(null, k)] as const),
  ['hatali-parca', 'hatalı, uzun', hataliOrnegi('red', TEK, UZUN_HATALI, UZUN_IS)], ['hatali-parca', 'hatalı, bölünmüş işin uzun numarası', hataliOrnegi('hurda', TEK, UZUN_HATALI, COK_UZUN_IS)],
];

// ---- Yer, raf, malzeme kodu, koli ve refakat örnekleri: anahtar, örneğin adı, alan değerleri. ----------------------------------------------
type Ornek = readonly [anahtar: string, ad: string, degerler: AlanDegerleri];
const her = (tur: string, boylar: readonly string[], ad: string, d: AlanDegerleri): Ornek[] => boylar.map((b) => [`${tur}-${b}`, `${ad} ${b}`, basimli(d)] as const);
const UC_BOY = ['100x100', '100x50', '50x25'], IKI_BOY = ['100x100', '100x50'];
const rafli = (r: Parameters<typeof rafDegerleri>[0]): AlanDegerleri => { const d = rafDegerleri(r, BASIM); return { ...d, ...rafKunyesi(d) }; };
const adli = (d: AlanDegerleri): AlanDegerleri => ({ ...d, ...adliKunye(d) });

type Koli = Parameters<typeof sevkKoliDegerleri>[0];
export const KOLI: Koli = { musteriSiparisNo: 'ORN-PO-2026-118', revizyon: 'B', lotlar: ['UL-2600001'], firmaAdi: 'Örnek Müşteri', tarih: '2026-12-30', belgeNo: 'ORN-1', adet: '200', aciklama: null, uretimEmriId: 4512 };
export const koliOrnegi = (e: Partial<Koli> = {}, is: EtiketIsi | null = IS, parca = { ad: 'Örnek flanş', kod: 'ORN-FL-01' }, ici: number | null = 50): AlanDegerleri => {
  const k = { ...KOLI, ...e }, d = sevkKoliDegerleri(k, is?.emirNo ?? null, parca, 1, 4, ici, BASIM);
  return { ...d, ...koliKunyesi(d, { is, belgeNo: k.belgeNo, tarih: k.tarih }) };
};

export const REFAKAT: RefakatKartiCevabi = {
  emirId: 4512, qr: 'UE:4512', emirNo: IS.emirNo, urun: { kod: 'ORN-FL-01', ad: 'Örnek flanş' }, revizyon: 'C', adet: 40, teslim: '2027-01-15', parti: { ustEmirNo: null, bolunmeSira: null },
  adimlar: [{ opNo: 10, ad: 'Torna', yer: 'Örnek tezgâh', fason: false }, { opNo: 20, ad: 'Kaplama', yer: 'Örnek fason', fason: true }, { opNo: 30, ad: 'Son kontrol', yer: null, fason: false }],
};
const UL = { no: 'UL-2600001', mamulRevizyonu: 'C', rotaRevizyonu: 'B' };
const LOTU = { lotNo: 'LT-000123', tedarikciPartiNo: 'ORN-P-01', dokumNo: 'ORN-D-01', sertifikaNo: 'ORN-S-01' };
const LOTSUZ = { lotNo: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null };
export const refakatOrnegi = (k: RefakatKartiCevabi = REFAKAT, lot: typeof LOTU | typeof LOTSUZ = LOTU, e: { is?: EtiketIsi; ul?: typeof UL | null; adet?: number | null; kaynak?: KaynakGirdisi } = {}): AlanDegerleri => {
  const ul = e.ul === undefined ? UL : e.ul, is = e.is ?? IS;
  const d = refakatPartisiDegerleri(k, { qr: 'RP:1234567', etiket: `${is.emirNo}-P2`, adet: e.adet === undefined ? 25 : e.adet, malzemeAd: 'Örnek çelik mil Ø50', uretimLot: ul }, lot, BASIM);
  return { ...d, kopya: 'Kopya 1/2', ...refakatKunyesi(d, { is, urunKod: k.urun.kod, kod: 'RP:1234567', emirAdedi: k.adet, rotaRevizyonu: ul?.rotaRevizyonu ?? null, kaynak: e.kaynak ?? TEK }) };
};
const UZUN_KART: RefakatKartiCevabi = {
  ...REFAKAT, emirNo: UZUN_IS.emirNo, urun: { kod: 'ORN-FL-0001-02-REV', ad: 'Örnek uzun adlı bağlantı flanşı arka kapak' }, revizyon: '2024-07-A1', adet: 12500, teslim: null,
  adimlar: Array.from({ length: 17 }, (_, i) => ({ opNo: (i + 1) * 10, ad: 'Örnek uzun adlı hassas frezeleme', yer: 'Örnek 5 eksen işleme merkezi 12', fason: i === 3 })),
};
const UZUN_AD = 'Örnek uzun adlı sıcak çekilmiş ıslah çeliği yuvarlak mil Ø50';

export const TABLO_ORNEKLERI: readonly Ornek[] = [
  ...her('konum', UC_BOY, 'yer', konumDegerleri('A01-02-3', BASIM)), ...her('konum', UC_BOY, 'yer, en uzun kod', konumDegerleri('ABCDEFGHIJ-123456789', BASIM)),
  ...her('istasyon', IKI_BOY, 'teslim yeri', adli(istasyonDegerleri('IST-CNC-01', 'Örnek CNC tezgâhı', BASIM))),
  ...her('istasyon', IKI_BOY, 'teslim yeri, uzun', adli(istasyonDegerleri('ABCDEFGHIJ-123456789', 'Örnek 5 eksen işleme merkezi 12', BASIM))),
  ...her('istasyon', IKI_BOY, 'teslim yeri, adı yok', adli(istasyonDegerleri('IST-CNC-01', null, BASIM))),
  ...her('raf', UC_BOY, 'raf', rafli({ kod: 'A12', ad: 'Örnek palet rafı', depo: 'Örnek hammadde deposu', salonKodu: 'SALON1', bolmeSayisi: 6, katSayisi: 4 })),
  ...her('raf', UC_BOY, 'raf, gözü ve deposu yok', rafli({ kod: 'A12', ad: 'A12', salonKodu: null, bolmeSayisi: 0, katSayisi: 0 })),
  ...her('raf', UC_BOY, 'raf, uzun', rafli({ kod: 'ORN-RAF-000012', ad: 'Örnek ağır yük palet rafı', depo: 'Örnek yarı mamul ara deposu', salonKodu: 'SALON-BATI-2', bolmeSayisi: 12, katSayisi: 10 })),
  ...her('malzeme', ['100x100', '50x25'], 'malzeme kodu', adli(malzemeDegerleri({ id: 1001, kod: 'ORN-0001', ad: 'Örnek çelik mil Ø20' }, BASIM))),
  ...her('malzeme', ['100x100', '50x25'], 'malzeme kodu, uzun', adli(malzemeDegerleri({ id: 1234567, kod: 'ORN-HM-42CRMO4-050-3000', ad: UZUN_AD }, BASIM))),
  ...her('malzeme', ['100x100', '50x25'], 'malzeme kodu, adı yok', adli(malzemeDegerleri({ id: 1001, kod: 'ORN-0001', ad: null }, BASIM))),
  ...([['koli', koliOrnegi()], ['koli, kalem toplamı', koliOrnegi({}, IS, undefined, null)], ['koli, birden çok lot', koliOrnegi({ lotlar: ['UL-2600001', 'UL-2600002'] })],
    ['koli, işi yok', koliOrnegi({ uretimEmriId: null, revizyon: null, lotlar: [], musteriSiparisNo: null, firmaAdi: null, tarih: null, belgeNo: null, adet: null }, null, undefined, null)],
    ['koli, uzun', koliOrnegi({ firmaAdi: 'Örnek Uzun Unvanlı Makina Sanayi ve Ticaret A.Ş.', musteriSiparisNo: 'ORN-SATINALMA-2026-000000118/KALEM-00012', revizyon: 'R12-2026/10-EK-00012', belgeNo: 'ORN-IRS-2026-000118', lotlar: ['UL-2600001-A-12'] }, COK_UZUN_IS, { kod: 'ORN-FL-0001-02-REV', ad: 'Örnek uzun adlı bağlantı flanşı arka kapak' }, 12500)],
  ] as const).flatMap(([ad, d]) => her('sevk-koli', ['100x100', '100x75'], ad, d)),
  ...([['refakat', refakatOrnegi()], ['refakat, emir partisi', refakatOrnegi(REFAKAT, LOTU, { ul: null, adet: null })], ['refakat, lotu bilinmeyen', refakatOrnegi(REFAKAT, LOTSUZ, { kaynak: KAYNAKLAR['lotu yazılmamış']! })],
    ['refakat, alt parçalı', refakatOrnegi(REFAKAT, LOTSUZ, { kaynak: KAYNAKLAR['alt parçalı']! })], ['refakat, uzun', refakatOrnegi(UZUN_KART, LOTU, { is: COK_UZUN_IS, ul: null })],
  ] as const).flatMap(([ad, d]) => her('refakat', ['100x150'], ad, d)),
];

// ---- Çizim denetimi: kesik, küçük, taşan ve üst üste binen yazılar ------------------------------------------------------------------------
type Metin = Extract<OnizlemeOgesi, { tur: 'metin' }>;
export const metinler = (l: readonly OnizlemeOgesi[]): Metin[] => l.flatMap((o) => (o.tur === 'metin' ? [o] : []));
export const boyu = (s: Pick<Sablon, 'genislik' | 'yukseklik'>) => IZGARALAR[`${s.genislik}x${s.yukseklik}` as keyof typeof IZGARALAR];
// kesilebilir: sonundan kesilmesi sorun olmayan adlar (kod ve numara değil).
export function yaziKusurlari(s: Sablon, ogeler: readonly OnizlemeOgesi[], kesilebilir: (metin: string) => boolean = () => false): string[] {
  const l = metinler(ogeler).map((o) => ({ o, ne: o.satirlar.join(' / '), x1: o.x + Math.max(...o.satirlar.map((m) => metinGenisligi(m, o.yaziMm, o.kalin))), y1: o.y + o.satirlar.length * o.yaziMm * 1.2 }));
  const kenar = boyu(s).olcu.kenar;
  return l.flatMap(({ o, ne, x1, y1 }) => [
    ...(o.satirlar.some((x) => x.endsWith('...')) && !kesilebilir(ne) ? [`${ne}: kesik`] : []), ...(o.yaziMm < 1.4 - 1e-9 ? [`${ne}: ${o.yaziMm} mm`] : []),
    ...(x1 > s.genislik - kenar + 0.01 || y1 > s.yukseklik - kenar + 0.01 ? [`${ne}: taşıyor`] : []),
    ...l.filter((b) => b.o !== o && o.y <= b.o.y && o.x < b.x1 - 0.05 && b.o.x < x1 - 0.05 && b.o.y < y1 - 0.3).map((b) => `"${ne}" ile "${b.ne}" üst üste`),
  ]);
}
