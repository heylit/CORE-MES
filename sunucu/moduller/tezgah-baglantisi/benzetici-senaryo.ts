import type { SayacUyarisi } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { SahteAlan, SahteTezgah } from './sahte-mtconnect.ts';

// Tezgâh benzeticisinin senaryoları (kart 4347). Cihaz, program ve iş adları uydurmadır (ORN-). Bir senaryo tezgâhın ilk hâlini, zamana
// göre sıralı değişiklikleri, gerçekte üretilen parçayı ve bu değişikliklerden CORE'un bugün çıkardığı sayımı taşır; kabul testi bugünkü
// sayımı ölçer. Gerçekle bugünkü sayım ayrışıyorsa senaryo nedenini ve (varsa) farkı kapatacak dilimi yazar.

export type BenzeticiDegisikligi =
  | { tur: 'alan'; tezgah: number; alanlar: Partial<Record<SahteAlan, string | undefined>> }
  | { tur: 'kosul'; tezgah: number; kosullar: NonNullable<SahteTezgah['kosullar']> }
  // Servis yeniden başlar: instanceId değişir, sıra baştan.
  | { tur: 'yeniden-basla' };

export interface BenzeticiAdimi {
  // Senaryo başından saniye. Aynı saniyedeki adımlar CORE'un tek okuma aralığına düşer.
  saniye: number;
  degisiklik: BenzeticiDegisikligi;
}

export interface BeklenenSayim {
  tezgah: string;
  // Üretim sayılan artışların toplamı (çevrimde parça çarpılmadan) ve deneme/ayar sayılanlar.
  uretimArtisi: number;
  denemeArtisi: number;
  geriGitti: boolean;
  // Üretim artışı × çevrimde parça.
  tezgahAdedi: number;
  // Tek okumadaki en büyük artış (sıçrama ve bağlantı dönüşü burada görünür).
  enBuyukArtis: number;
  // Durum çizgisinde "bağlantı yok" örneği var (veri boşluğu ölçütüne girer).
  baglantiYok: boolean;
  // Onayla kipindeki fark: tezgâh adedi eksi terminale girilen (sağlam + hurda); null ise fark gösterilmez.
  terminalFarki: number | null;
  // Doğrudan kipte terminale hiçbir şey girilmemişken kararı: "yok", "yaz N" ya da "bekle <neden>".
  dogrudan: string;
  // Senaryonun tamamı tek iş sayıldığında iş satırındaki sayaç sağlığı işaretleri (D4; standart çevrim 60 sn).
  uyarilar: SayacUyarisi[];
}

export interface Senaryo {
  ad: string;
  baslik: string;
  aciklama: string;
  tezgahlar: SahteTezgah[];
  adimlar: BenzeticiAdimi[];
  cevrimdeParca: number;
  // "Sayılmayan programlar" ayarı (D4); senaryo koşarken Sistem Ayarları'na yazılır.
  sayilmayanlar: readonly string[];
  // Gerçekte üretilen iyi ve hurda parça; operatör terminale bunu girer.
  terminal: { saglam: number; hurda: number };
  // Fark nedeni: bugünkü sayım gerçekten ayrışıyorsa zorunlu; ayrışmayan senaryoda okuyana not.
  neden: string | null;
  // Farkı kapatacak dilim ve hedef davranış; bugünkü sayım bilerek eksik bırakılmıştır.
  eksik: { dilim: 'D3' | 'D4'; hedef: string } | null;
  beklenen: BeklenenSayim[];
}

export const ORN_PROGRAM = 'ORN-P-100-OP10.NC';
export const ORN_ISINMA = 'ORN-ISINMA.NC';

// Bir çevrim: tezgâh çalışır, süre dolunca bekler ve sayaç bir artar. Çevrimler arası 10 sn.
export function cevrimler(tezgah: number, basSaniye: number, adet: number, sureSaniye: number, ilkSayac: number): BenzeticiAdimi[] {
  return Array.from({ length: adet }, (_x, i) => {
    const bas = basSaniye + i * (sureSaniye + 10);
    return [
      { saniye: bas, degisiklik: { tur: 'alan', tezgah, alanlar: { calisma: 'ACTIVE' } } },
      { saniye: bas + sureSaniye, degisiklik: { tur: 'alan', tezgah, alanlar: { calisma: 'READY', sayac: String(ilkSayac + i + 1) } } },
    ] satisfies BenzeticiAdimi[];
  }).flat();
}
// Sayaç artmadan geçen çevrimler (çalışır, bekler).
function sayacsizCevrimler(tezgah: number, basSaniye: number, adet: number, sureSaniye: number): BenzeticiAdimi[] {
  return Array.from({ length: adet }, (_x, i) => {
    const bas = basSaniye + i * (sureSaniye + 10);
    return [
      { saniye: bas, degisiklik: { tur: 'alan', tezgah, alanlar: { calisma: 'ACTIVE' } } },
      { saniye: bas + sureSaniye, degisiklik: { tur: 'alan', tezgah, alanlar: { calisma: 'READY' } } },
    ] satisfies BenzeticiAdimi[];
  }).flat();
}
const alan = (saniye: number, alanlar: Partial<Record<SahteAlan, string | undefined>>): BenzeticiAdimi => ({ saniye, degisiklik: { tur: 'alan', tezgah: 0, alanlar } });

// Senaryolar tek tezgâhlıdır; tezgâh adı senaryo adından türer (ORN-<AD>) ki senaryolar aynı veritabanında birbirinin sayacına karışmasın.
const B01 = 'ORN-B01';
const tezgah = (ek: Partial<SahteTezgah> = {}): SahteTezgah =>
  ({ ad: B01, calisma: 'READY', mod: 'AUTOMATIC', program: ORN_PROGRAM, sayac: '100', ...ek });
const beklenen = (b: Omit<BeklenenSayim, 'tezgah' | 'denemeArtisi' | 'geriGitti' | 'baglantiYok' | 'uyarilar'> & Partial<BeklenenSayim>): BeklenenSayim[] =>
  [{ tezgah: B01, denemeArtisi: 0, geriGitti: false, baglantiYok: false, uyarilar: [], ...b }];
const sade = { cevrimdeParca: 1, sayilmayanlar: [], neden: null, eksik: null };

const TASLAKLAR: readonly Senaryo[] = [
  {
    ...sade, ad: 'normal', baslik: 'Normal üretim',
    aciklama: 'Otomatik kipte beş çevrim; her çevrim sonunda sayaç bir artar (M30).',
    tezgahlar: [tezgah()], adimlar: cevrimler(0, 10, 5, 60, 100), terminal: { saglam: 5, hurda: 0 },
    beklenen: beklenen({ uretimArtisi: 5, tezgahAdedi: 5, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 5' }),
  },
  {
    ...sade, ad: 'hurda', baslik: 'Hurda: tezgâh = sağlam + hurda',
    aciklama: 'Beş çevrim; operatör 4 sağlam 1 hurda girer. Tezgâh hurdayı ayırmaz, fark sıfırdır.',
    tezgahlar: [tezgah()], adimlar: cevrimler(0, 10, 5, 60, 100), terminal: { saglam: 4, hurda: 1 },
    beklenen: beklenen({ uretimArtisi: 5, tezgahAdedi: 5, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 5' }),
  },
  {
    ...sade, ad: 'donuk', baslik: 'Donuk sayaç (M kodu saymıyor)',
    aciklama: 'Beş çevrim çalışır ama sayaç artmaz: program M30 yerine M02 ile biter ya da sayma parametresi kapalıdır.',
    tezgahlar: [tezgah()], adimlar: sayacsizCevrimler(0, 10, 5, 60), terminal: { saglam: 5, hurda: 0 },
    neden: 'Sayaç artmadığı için tezgâh adedi 0; operatörün girdiği 5 parça eksi fark olarak görünür. İş satırında "sayaç donuk" işareti (D4).',
    beklenen: beklenen({ uretimArtisi: 0, tezgahAdedi: 0, enBuyukArtis: 0, terminalFarki: -5, dogrudan: 'yok', uyarilar: ['donuk'] }),
  },
  {
    ...sade, ad: 'm99', baslik: 'M99 döngüsü',
    aciklama: 'Program M99 ile kendini tekrarlar (çubuk sürücü); çalışma hiç durmaz, sayaç artmaz. Bazı kumandalar M99\'u parametreyle sayar; bu senaryo saymayanı gösterir.',
    // Takım değişimleri yalnız zamanı ilerletir (beş döngü × 70 sn).
    tezgahlar: [tezgah()], adimlar: [alan(10, { calisma: 'ACTIVE' }), ...[1, 2, 3, 4, 5].map((n) => alan(10 + n * 70, { takim: String(n) }))], terminal: { saglam: 5, hurda: 0 },
    neden: 'Döngü bitmediği için sayaç artmaz; operatörün girdiği 5 parça eksi fark olarak görünür. İş satırında "sayaç donuk" işareti (D4).',
    beklenen: beklenen({ uretimArtisi: 0, tezgahAdedi: 0, enBuyukArtis: 0, terminalFarki: -5, dogrudan: 'yok', uyarilar: ['donuk'] }),
  },
  {
    ...sade, ad: 'cok-parcali', baslik: 'Çok parçalı çevrim', cevrimdeParca: 2,
    aciklama: 'Bağlamada iki parça; her çevrimde sayaç bir artar, tezgâh adedi çevrimde parçayla çarpılır.',
    tezgahlar: [tezgah()], adimlar: cevrimler(0, 10, 5, 60, 100), terminal: { saglam: 10, hurda: 0 },
    beklenen: beklenen({ uretimArtisi: 5, tezgahAdedi: 10, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 10' }),
  },
  {
    ...sade, ad: 'sifirlama', baslik: 'Sayaç sıfırlandı',
    aciklama: 'Üç çevrimden sonra operatör sayacı sıfırlar, sonra iki çevrim daha.',
    tezgahlar: [tezgah()],
    adimlar: [...cevrimler(0, 10, 3, 60, 100), alan(220, { sayac: '0' }), ...cevrimler(0, 230, 2, 60, 0)],
    terminal: { saglam: 5, hurda: 0 },
    neden: 'Geri gidiş artış sayılmaz, taban yenilenir; Onayla farkı gösterilmez, Doğrudan bekler.',
    beklenen: beklenen({ uretimArtisi: 5, geriGitti: true, tezgahAdedi: 5, enBuyukArtis: 1, terminalFarki: null, dogrudan: 'bekle sayac-sifirlandi' }),
  },
  {
    ...sade, ad: 'sifirlama-artis', baslik: 'Aynı aralıkta sıfırlama ve artış',
    aciklama: 'Üç çevrimden sonra sayaç sıfırlanır ve iki okuma arasında bir çevrim daha biter; CORE yalnız 1 değerini görür.',
    tezgahlar: [tezgah()],
    adimlar: [...cevrimler(0, 10, 3, 60, 100), alan(220, { sayac: '0' }), alan(220, { calisma: 'ACTIVE' }), alan(220, { calisma: 'READY', sayac: '1' })],
    terminal: { saglam: 4, hurda: 0 },
    neden: 'Sıfırlamadan sonraki ilk değer 1: o parça artış olarak görünmez. İş satırında "sıfırlamada kayıp olası" işareti (D4).',
    beklenen: beklenen({ uretimArtisi: 3, geriGitti: true, tezgahAdedi: 3, enBuyukArtis: 1, terminalFarki: null, dogrudan: 'bekle sayac-sifirlandi', uyarilar: ['kayip-olasi'] }),
  },
  {
    ...sade, ad: 'elle-sicrama', baslik: 'Elle sıçrama > 20 çevrim',
    aciklama: 'İki çevrimden sonra sayaç elle 150 yapılır (kip otomatikte kalır).',
    tezgahlar: [tezgah()], adimlar: [...cevrimler(0, 10, 2, 60, 100), alan(160, { sayac: '150' })], terminal: { saglam: 2, hurda: 0 },
    neden: 'Elle girilen 48 artış üretim sayılır; Doğrudan kip 20 çevrimden büyük farkı insana bırakır. İş satırında "büyük sıçrama" işareti (D4).',
    beklenen: beklenen({ uretimArtisi: 50, tezgahAdedi: 50, enBuyukArtis: 48, terminalFarki: 48, dogrudan: 'bekle buyuk-fark', uyarilar: ['sicrama'] }),
  },
  {
    ...sade, ad: 'deneme-kesimi', baslik: 'Deneme kesimi (ilk parça öncesi)',
    aciklama: 'İlk çevrim tek tümce açıkken (SINGLE_BLOCK ON) koşar, sonra dört üretim çevrimi.',
    tezgahlar: [tezgah({ tekTumce: 'OFF' })],
    adimlar: [alan(5, { tekTumce: 'ON' }), ...cevrimler(0, 10, 1, 60, 100), alan(75, { tekTumce: 'OFF' }), ...cevrimler(0, 80, 4, 60, 101)],
    terminal: { saglam: 4, hurda: 0 },
    beklenen: beklenen({ uretimArtisi: 4, denemeArtisi: 1, tezgahAdedi: 4, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 4' }),
  },
  {
    ...sade, ad: 'kuru-calisma-mdi', baslik: 'Kuru çalışma ve MDI',
    aciklama: 'Bir çevrim Dry run açık, bir çevrim MDI kipinde; sonra üç üretim çevrimi.',
    tezgahlar: [tezgah({ dryrun: 'OFF', tekTumce: 'OFF' })],
    adimlar: [
      alan(5, { dryrun: 'ON' }), ...cevrimler(0, 10, 1, 60, 100), alan(75, { dryrun: 'OFF' }),
      alan(78, { mod: 'MANUAL_DATA_INPUT' }), ...cevrimler(0, 80, 1, 60, 101), alan(145, { mod: 'AUTOMATIC' }),
      ...cevrimler(0, 150, 3, 60, 102),
    ],
    terminal: { saglam: 3, hurda: 0 },
    beklenen: beklenen({ uretimArtisi: 3, denemeArtisi: 2, tezgahAdedi: 3, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 3' }),
  },
  {
    ...sade, ad: 'isinma', baslik: 'Isınma programı', sayilmayanlar: [ORN_ISINMA],
    aciklama: 'Vardiya başında ısınma programı otomatikte koşar ve M30 ile sayacı bir artırır; sonra dört üretim çevrimi. Program "Sayılmayan programlar" ayarındadır.',
    tezgahlar: [tezgah({ program: ORN_ISINMA })],
    adimlar: [...cevrimler(0, 10, 1, 60, 100), alan(75, { program: ORN_PROGRAM }), ...cevrimler(0, 80, 4, 60, 101)],
    terminal: { saglam: 4, hurda: 0 },
    neden: 'D4 öncesi ısınma artışı üretim sayılırdı (tezgâh adedi bir fazla); ayardaki program artık deneme sayılır, iş satırında "ısınma programı" işareti.',
    beklenen: beklenen({ uretimArtisi: 4, denemeArtisi: 1, tezgahAdedi: 4, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 4', uyarilar: ['isinma'] }),
  },
  {
    ...sade, ad: 'iki-sayac', baslik: 'İki PartCount (hedef alt türü önde)',
    aciklama: 'Kumanda hedef adedi (TARGET, 500) ve asıl sayacı ayrı PartCount öğesi olarak verir; hedef önce gelir. İki yollu tezgâhta da iki sayaç olur.',
    tezgahlar: [tezgah({ hedefSayac: '500' })], adimlar: cevrimler(0, 10, 5, 60, 100), terminal: { saglam: 5, hurda: 0 },
    neden: 'D3 öncesi ilk PartCount (hedef 500) okunurdu, artış görünmezdi; artık hedef/kalan alt türü atlanır. Birden çok asıl sayaçta eşlemede "Sayılacak sayaç" seçilir.',
    beklenen: beklenen({ uretimArtisi: 5, tezgahAdedi: 5, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 5' }),
  },
  {
    ...sade, ad: 'ajan-yeniden-basla', baslik: 'Ajan yeniden başladı',
    aciklama: 'İki çevrimden sonra MTConnect ajanı yeniden başlar (instanceId değişir, sıra baştan), sonra üç çevrim.',
    tezgahlar: [tezgah()],
    adimlar: [...cevrimler(0, 10, 2, 60, 100), { saniye: 150, degisiklik: { tur: 'yeniden-basla' } }, ...cevrimler(0, 160, 3, 60, 102)],
    terminal: { saglam: 5, hurda: 0 },
    beklenen: beklenen({ uretimArtisi: 5, tezgahAdedi: 5, enBuyukArtis: 1, terminalFarki: 0, dogrudan: 'yaz 5' }),
  },
  {
    ...sade, ad: 'baglanti-boslugu', baslik: 'Bağlantı boşluğu, dönüşte +5',
    aciklama: 'Bir çevrimden sonra tezgâh ajana görünmez (UNAVAILABLE); boşlukta beş parça biter, dönüşte sayaç 106.',
    tezgahlar: [tezgah()],
    adimlar: [
      ...cevrimler(0, 10, 1, 60, 100),
      alan(80, { erisim: 'UNAVAILABLE', calisma: 'UNAVAILABLE', sayac: 'UNAVAILABLE' }),
      alan(400, { erisim: 'AVAILABLE', calisma: 'READY', sayac: '106' }),
    ],
    terminal: { saglam: 6, hurda: 0 },
    neden: 'Boşlukta biten beş parça dönüşteki okumada tek artış olarak gelir; boşluk süresi veri boşluğu ölçütüne girer.',
    beklenen: beklenen({ uretimArtisi: 6, tezgahAdedi: 6, enBuyukArtis: 5, baglantiYok: true, terminalFarki: 0, dogrudan: 'yaz 6' }),
  },
];

const adla = (s: Senaryo): Senaryo => {
  const ad = `ORN-${s.ad.toUpperCase()}`;
  return { ...s, tezgahlar: s.tezgahlar.map((t) => ({ ...t, ad })), beklenen: s.beklenen.map((b) => ({ ...b, tezgah: ad })) };
};
export const SENARYOLAR: readonly Senaryo[] = TASLAKLAR.map(adla);

export const senaryoBul = (ad: string): Senaryo | undefined => SENARYOLAR.find((s) => s.ad === ad);
