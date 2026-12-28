import type { RedPayi } from '../stok/disari.ts';
import { sayilanKirmizilar, type SayilanKirmizi } from './etkilenen-parca-kurallar.ts';
import { type Engel, yenidenIsleMi } from './yapilmis-parca-kurallar.ts';
import { kapanmisKayitMi, serbestBirakanMrb, UYGUNSUZLUK_KOLEKSIYONU } from './kurallar.ts';

// 5385: bir uygunsuzluğun kırmızı saydığı parçayı başka uygunsuzluk ayırmıştır. Sayan kayıt "Hurda" ya da "İade" ile kapandıysa parçanın kararı odur;
// ayıran kayıt bırakan kararla kapanınca o parça serbest kalmaz. Hesap adetledir, miktarlar stok biriminde binde tam sayıdır.

// sayan: kırmızı kalan payı sayan, bırakmayan kararla kapanmış kayıt.
export type KapanisPayi = RedPayi & { sayan?: string };
// urun: sayılan lottan yapılmış parça; sayılandan mı yapıldığı bilinmez.
export interface SayanMiktar { sayan: string; miktar: bigint; urun?: boolean }
export interface SayanKayit { kimlik: string; kapandi: number; yenidenIsle: boolean; sayilanlar: SayilanKirmizi[] }

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Bırakmayan kararla kapanmış kayıtlar, kapanış sırasıyla. "Yeniden işle" ile kapananın parçası kontrolü geçerse bırakılır: tutulmaz, yalnız hazır adedi düşer.
export function sayanKayitlar(kayitlar: readonly { kimlik: string; govde: Readonly<Record<string, unknown>> }[]): SayanKayit[] {
  return kayitlar
    .filter(({ govde }) => kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde) && serbestBirakanMrb(govde) === null)
    .map(({ kimlik, govde }) => {
      const sayilanlar = sayilanKirmizilar(govde);
      return { kimlik, kapandi: Math.max(0, ...sayilanlar.map((x) => x.kapandi ?? 0)), yenidenIsle: yenidenIsleMi(govde), sayilanlar };
    })
    .sort((a, b) => a.kapandi - b.kapandi);
}

const HAL_SIRASI: readonly RedPayi['onceki'][] = ['serbest', 'sartli', 'karar_bekliyor', null];
const ayniKaynak = (a: RedPayi, b: SayilanKirmizi): boolean => a.tur === b.tur && a.sahip === b.sahip && a.neden === b.neden;
const ayniYer = (a: RedPayi, b: SayilanKirmizi): boolean => a.konumId === b.konumId && a.statuId === b.statuId;

// Lotun paylarından sayılanı ayırır. Sayılan paydan lottan çıkan parça (hurda çıkışı) sayan kaydın kapanışından sonraysa onun saydığıdır; kapanıştan
// önce çıkanın sayılan parça olup olmadığı bilinmez: tutulmaz, supheli olur. gidenler: stok hareketinin götürdüğü paylar.
export function sayilaniAyir(
  partiId: number, paylar: readonly RedPayi[], kayitlar: readonly SayanKayit[], gidenler: ReadonlyMap<number, readonly RedPayi[]>,
): { paylar: KapanisPayi[]; yenidenIslenen: SayanMiktar[]; supheli: bigint } {
  const giden = [...gidenler].flatMap(([hareketId, l]) => l.map((p) => ({ ...p, hareketId })));
  const yenidenIslenen: SayanMiktar[] = [];
  let kalan: KapanisPayi[] = paylar.map((p) => ({ ...p }));
  let supheli = 0n;
  const gidendenDus = (x: SayilanKirmizi, miktar: bigint, uyar: (hareketId: number) => boolean): bigint => {
    let dusulen = 0n;
    for (const p of giden.filter((y) => ayniKaynak(y, x) && uyar(y.hareketId))) {
      const m = enAz(miktar - dusulen, p.miktar);
      p.miktar -= m;
      dusulen += m;
    }
    return dusulen;
  };
  for (const { kimlik, kapandi, yenidenIsle, sayilanlar } of kayitlar) {
    const tutulan: KapanisPayi[] = [];
    let sayilan = 0n;
    for (const x of sayilanlar.filter((s) => s.partiId === partiId)) {
      let aranan = x.miktar - gidendenDus(x, x.miktar, (id) => id > kapandi);
      const once = gidendenDus(x, aranan, (id) => id > (x.sayildi ?? 0) && id <= kapandi);
      supheli += once;
      aranan -= once;
      const uyanlar = kalan.filter((p) => p.sayan === undefined && ayniKaynak(p, x))
        .sort((a, b) => Number(ayniYer(b, x)) - Number(ayniYer(a, x)) || HAL_SIRASI.indexOf(a.onceki) - HAL_SIRASI.indexOf(b.onceki));
      for (const p of uyanlar) {
        const m = enAz(aranan, p.miktar);
        if (m <= 0n) continue;
        aranan -= m;
        sayilan += m;
        if (yenidenIsle) continue;
        p.miktar -= m;
        tutulan.push({ ...p, miktar: m, sayan: kimlik });
      }
    }
    if (yenidenIsle && sayilan > 0n) yenidenIslenen.push({ sayan: kimlik, miktar: sayilan });
    kalan = [...kalan.filter((p) => p.miktar > 0n), ...tutulan];
  }
  return { paylar: kalan, yenidenIslenen, supheli };
}

// Payın uygunsuzlukları: kendisini alan ve malzemesini almış olanlar.
export const paySahipKimlikleri = (p: RedPayi): string[] => [...new Set([...(p.sahip === null ? [] : [p.sahip]), ...(p.turetilen ?? []).map((s) => s.sahip)])];
// Yalnız parçanın kendisini almış olanlar.
export const dogrudanSahipler = (p: RedPayi): string[] => (p.turetilen === undefined ? (p.sahip === null ? [] : [p.sahip]) : p.turetilen.flatMap((s) => (s.partiId === null ? [s.sahip] : [])));

// Kırmızı parçayı saymış, onu bırakmayan kayıt. yenidenIsle: parçası kontrolü geçerse bırakılır, tutulmaz. miktar: saydığının toplamı.
// sahipler: saydığı parçayı ayıranlar; lotlar: saydığı parçanın sonradan geçtiği ya da ondan yapılan ürünün lotları.
export interface SayaninKapsami { kimlik: string; acik: boolean; yenidenIsle: boolean; miktar: bigint; sahipler: ReadonlySet<string>; lotlar: readonly number[] }
// Sayılan parça başka lota geçtiyse ya da ondan ürün yapıldıysa ayıranın kapanışı onu bırakmaz. Hangisinin sayılan parçadan geldiği bilinmez, hepsi
// tutulur: sayan açıksa o kapanırken, bırakmayan kararla kapandıysa lotun kendi uygunsuzluğunda sorulur.
export function sayanEngeli(p: RedPayi, partiId: number, kendiLotu: boolean, sayanlar: readonly SayaninKapsami[]): Engel | null {
  const uyan = sayanlar.filter((x) => x.lotlar.includes(partiId) && paySahipKimlikleri(p).some((s) => x.sahipler.has(s)));
  const acik = uyan.find((x) => x.acik), kapali = kendiLotu ? undefined : uyan.find((x) => !x.acik && !x.yenidenIsle);
  return acik !== undefined ? { sahip: acik.kimlik, neden: 'acik' } : kapali !== undefined ? { sahip: kapali.kimlik, neden: 'sayan' } : null;
}
// Sayılan parça başka lota geçtiyse ya da ondan ürün yapıldıysa ve bu kapanış onu bırakabiliyorsa pencere sayanı söyler, adedi hazır yazmaz.
// paylar: lotun bırakılabilecek payları; engeli kalkmamış olan buraya gelmez. soylenen: bu lotta sayılmış olarak zaten söylenenler.
export const tasinanSayilan = (partiId: number, paylar: readonly RedPayi[], sayanlar: readonly SayaninKapsami[], soylenen: readonly SayanMiktar[]): SayanMiktar[] =>
  sayanlar.filter((x) => !x.acik && x.lotlar.includes(partiId) && soylenen.every((y) => y.sayan !== x.kimlik)).flatMap((x) => [false, true].flatMap((urun) => {
    const m = paylar.filter((p) => (p.turetilen !== undefined) === urun && paySahipKimlikleri(p).some((s) => x.sahipler.has(s))).reduce((t, p) => t + p.miktar, 0n);
    const miktar = urun ? m : enAz(x.miktar, m);
    return miktar > 0n ? [{ sayan: x.kimlik, miktar, ...(urun ? { urun } : {}) }] : [];
  }));
