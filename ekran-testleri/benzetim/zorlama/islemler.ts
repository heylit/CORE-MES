import type { Hesap } from '../../hesaplar.ts';
import { alan } from '../senaryolar/uretim.ts';
import { ALIS_ISLEMLERI } from './alis-islemleri.ts';
import { PARCA_BASI } from './dunya.ts';
import type { Yontem } from './istemci.ts';
import type { Bakiye, Durum, Emir, Is } from './durum.ts';
import { DEPO_ISLEMLERI } from './depo-islemleri.ts';
import { FINANS_ISLEMLERI } from './finans-islemleri.ts';
import { LOT_ISLEMLERI } from './lot-islemleri.ts';
import { PLAN_ISLEMLERI } from './plan-islemleri.ts';
import { adetSec, eleman, kat, metin } from './secim.ts';
import type { Secim } from './secim.ts';
import { SEVK_ISLEMLERI } from './sevk-islemleri.ts';

// Yazma uçlarından anlamlı iş dizisi kuran işlemler. Kaynağı canlıda çıkan hatalar değil yazma uçlarının listesidir: stok, üretim emri, terminal,
// kalite ve sevkiyatta fabrikanın kaydını değiştiren uçlar burada; kalanını genel üretici (`genel-uclar.ts`) dener, adı raporda yazar.
const YONETICI: Hesap = 'ornek.yonetici';
const MUDUR: Hesap = 'ornek.mudur';
const DEPO: Hesap = 'ornek.depo';
const KALITE: Hesap = 'ornek.kalite';
const PLANLAMA: Hesap = 'ornek.planlama';
const OPERATOR: Hesap = 'ornek.operator1';

// Göçün yüklediği standart neden; örnek veriye bağlı değildir.
const HURDA_NEDENI = 'H-08';

// Ekran bazı gövdeleri önce okuduğu kayıttan kurar; `oku` o okumayı aynı hesapla yapar.
export type Oku = (yol: string) => Promise<unknown>;
export interface Istek { hesap: Hesap; yontem: Yontem; yol: string; govde?: unknown; govdeKur?: (oku: Oku) => Promise<unknown>;
  // Sunucu yazmadan önce etkiyi sorarsa (ONAY_GEREKLI) kişinin "evet"i: aynı istek bu alanlarla yeniden gider. Yoksa kişi vazgeçmiştir.
  onay?: (ayrinti: unknown) => Record<string, unknown> }
export const SECIM_SAYISI = 4;
export const SECIM_SINIRI = 1000;
export interface Baglam { d: Durum; kimlik: (ad: string) => string; bugun: string }
export interface Islem {
  ad: string;
  uc: string;
  // Sık denenen işlem dizide daha çok yer alır; üretim yürümeden sevk ve geri alma anlam taşımaz.
  // 0: rastgele dizide çekilmez, yalnız kayıtlı dizide geçer (tohumların bugünkü dizileri değişmesin).
  agirlik: number;
  // Kişinin üretim akışı dışında stoğa elle dokunduğu işlem.
  elle?: true;
  // İşlem kabul edildikten sonra bu dizide sonuç vermeyen kurallar: kural işlemin meşru sonucunu hatadan ayıramaz. Dizi yine öteki kurallarla sınanır.
  susturur?: readonly string[];
  istek(b: Baglam, s: Secim): Istek | null;
}

const sonraki = (e: Emir, i: Is): Is | undefined => e.isler.find((x) => x.sira > i.sira);
// Stok hammaddenin ölçüsüyle tutulur; seçilen adet ona çevrilir ve satırı aşmaz.
export const miktarSec = (ust: number, n: number): number => Math.min(ust, adetSec(ust / PARCA_BASI, n) * PARCA_BASI);

// 'gizli': bitirme aşaması tek işe yönelirken öteki emirler hesaba girer ama seçilmez (`bitir.ts`).
const acik = (e: Emir): boolean => e.durum !== 'iptal' && e.durum !== 'gizli';
export const isler = (d: Durum, suz: (i: Is, e: Emir) => boolean): { e: Emir; i: Is }[] => d.emirler.filter(acik).flatMap((e) => e.isler.filter((i) => suz(i, e)).map((i) => ({ e, i })));
// Aynı parçanın bir sonraki adımının koştuğu istasyonlar.
const sonrakiIstasyonlar = (d: Durum, istasyonId: number | null): number[] =>
  [...new Set(isler(d, (i) => i.istasyonId === istasyonId).map(({ e, i }) => sonraki(e, i)?.istasyonId).filter((x): x is number => typeof x === 'number'))];
const onceki = (d: Durum, e: Emir, i: Is): Is | null => {
  const kendi = e.isler.filter((x) => x.sira < i.sira && x.durum !== 'iptal' && (x.hataliRolu !== 'karar' || i.hataliRolu !== null)).at(-1);
  if (kendi !== undefined) return kendi;
  const ust = d.emirler.find((x) => x.id === e.ustId);
  return ust?.isler.filter((x) => x.opNo < i.opNo).at(-1) ?? null;
};
// Bölünen kolun parçası, kolun taşımadığı adımlarda (ayrılmadan önce ve birleştikten sonra) üst emirde işlenir.
const isAdedi = (d: Durum, e: Emir, i: Is): number => e.adet + d.emirler.filter((k) => k.ustId === e.id && k.durum !== 'iptal' && !k.isler.some((x) => x.opNo === i.opNo)).reduce((t, k) => t + k.adet, 0);
// Birleşen kolun o adımda çıkardığı parça, birleştiği emrindir.
const cikan = (d: Durum, o: Is | null): number => {
  const sahip = d.emirler.find((e) => e.isler.some((x) => x.id === o?.id));
  return o === null || sahip === undefined ? 0 : o.saglam + o.kabul + d.emirler.filter((k) => k.birlestigiId === sahip.id).flatMap((k) => k.isler).filter((x) => x.opNo === o.opNo).reduce((t, x) => t + x.saglam + x.kabul, 0);
};
const oncekindenCikan = (d: Durum, e: Emir, i: Is): number => (i.opNo === 10 ? isAdedi(d, e, i) : cikan(d, onceki(d, e, i)));
// Önceki adımdan çıkan parça, o adımı kendisi yapmayan emirlerin (üst emir ile kollar) ortak havuzudur: birinin saydığını ya da firmaya gönderdiğini
// öteki sayamaz. Önceki adımı kendisi yapan kol kendi parçasını işler, havuzdan almaz; sonradan birleştiyse o parça da havuzdadır.
const ailesi = (d: Durum, e: Emir): Emir[] => { const kok = e.ustId ?? e.id; return d.emirler.filter((x) => (x.id === kok || x.ustId === kok) && x.durum !== 'taslak'); };
const adimdaIslenen = (d: Durum, e: Emir, i: Is): number => {
  const havuz = onceki(d, e, i)?.id;
  const sahip = d.emirler.find((x) => x.isler.some((y) => y.id === havuz))?.id;
  return ailesi(d, e).flatMap((k) => k.isler.map((x) => ({ k, x }))).filter(({ k, x }) => x.opNo === i.opNo && (x.id === i.id || onceki(d, k, x)?.id === havuz || (sahip !== undefined && k.birlestigiId === sahip)))
    .reduce((t, { x }) => t + (x.fasonFirmaId === null ? x.islenen : x.saglam + Math.max(0, x.giden)), 0);
};
// Adıma gelmiş ve henüz işlenmemiş adet.
// Birleşen kolun adımda işlediği parça, birleştiği emrin adedindendir.
const birleseninIsledigi = (d: Durum, e: Emir, i: Is): number =>
  d.emirler.filter((k) => k.birlestigiId === e.id).flatMap((k) => k.isler).filter((x) => x.opNo === i.opNo).reduce((t, x) => t + (x.fasonFirmaId === null ? x.islenen : x.saglam), 0);
export const kalan = (d: Durum, e: Emir, i: Is): number => Math.min(isAdedi(d, e, i) - i.islenen - birleseninIsledigi(d, e, i), oncekindenCikan(d, e, i) - adimdaIslenen(d, e, i));
// Önceki istasyonda bu emrin ya da üst emrinin bıraktığı, başkasına ayrılmamış parça. Parçası olmayan gönderim kuralla geçer ve stok taşımaz (4757); denetçi onu hatadan ayıramaz,
// bu yüzden dizi yalnız parçası olan gönderimi yapar.
const gonderilebilir = (d: Durum, e: Emir, i: Is): number => {
  const o = onceki(d, e, i);
  const statu = d.statuler.find((x) => x.opNo === o?.opNo)?.id;
  if (o === null || statu === undefined) return 0;
  const aile = new Set([e.id, e.ustId]);
  const duran = d.bakiyeler.filter((b) => b.istasyonId === o.istasyonId && b.statuId === statu && b.kalite === 'serbest').reduce((t, b) => t + b.miktar - b.yolda, 0);
  const baskasinin = d.rezerveler.filter((r) => r.statuId === statu && !aile.has(r.emirId)).reduce((t, r) => t + r.miktar, 0);
  const kendisinin = d.bakiyeler.filter((b) => b.istasyonId === o.istasyonId && b.statuId === statu && b.kalite === 'serbest').flatMap((b) => b.sahipler).filter((x) => aile.has(x.emirId)).reduce((t, x) => t + x.miktar, 0);
  return Math.floor(Math.min(duran - baskasinin, kendisinin) / PARCA_BASI);
};
// Payından çok sayan işin fazlası lotsuz eksi yazar. Ürün onu, ailede operasyonu son bitiren iş bitince üst işin duran parçasıyla kapatır (5785): önce
// kapatsa üst işin sayacağı parçayı alırdı. Toplamda çıkandan çok sayılmışsa eksi bununla açıklanmaz.
export function kardesiBekleyenEksi(d: Durum, emirId: number, statuId: number | null): boolean {
  const e = d.emirler.find((x) => x.id === emirId);
  const cikanOp = d.statuler.find((x) => x.id === statuId)?.opNo;
  const i = e?.isler.find((x) => cikanOp !== undefined && x.opNo > cikanOp);
  if (e === undefined || i === undefined || i.islenen <= e.adet) return false;
  return ailesi(d, e).some((k) => k.id !== e.id && k.isler.some((x) => x.opNo === i.opNo && x.durum !== 'tamam' && x.durum !== 'iptal') && k.durum !== 'iptal') && oncekindenCikan(d, e, i) >= adimdaIslenen(d, e, i);
}
// Sayılacak parçası dururken bitirilen iş; sonraki adımlar parça bekler.
export const eksikBitenler = (d: Durum): { e: Emir; i: Is }[] => isler(d, (i, e) => i.durum === 'tamam' && i.fasonFirmaId === null && kalan(d, e, i) >= 1);
// Emir böyle bitince sayılmayan parçası istasyonda kalır ve kimsenin olur (ana emir no, en çok adet).
export function sayilmadanBiten(d: Durum): Map<string, number> {
  const s = new Map<string, Map<number, number>>();
  for (const { e, i } of eksikBitenler(d)) {
    const kok = d.emirler.find((x) => x.id === e.ustId) ?? e;
    if (kok.durum !== 'bitti') continue;
    // Üst emir ile kolları aynı parçaları bekler: operasyon başına en çoğu alınır.
    const op = s.get(kok.no) ?? new Map<number, number>();
    s.set(kok.no, op.set(i.opNo, Math.max(op.get(i.opNo) ?? 0, kalan(d, e, i))));
  }
  return new Map([...s].map(([no, op]) => [no, [...op.values()].reduce((t, x) => t + x, 0)]));
}
const calisan = (d: Durum) => isler(d, (i) => i.durum === 'calisiyor' && i.fasonFirmaId === null);
const istasyondaki = (d: Durum): Bakiye[] => d.bakiyeler.filter((b) => b.istasyonId !== null && b.statuId !== null && b.miktar - b.yolda > 0);

export const arkon = (tur: 'events' | 'counts', satir: Record<string, unknown>): Istek => ({
  hesap: OPERATOR, yontem: 'POST', yol: `/api/arkon/kayitlar/${tur}/ekle`, govde: { satirlar: [satir], kaynak: 'y1' },
});
export const paket = (i: Is): string => `tmi-ie-${metin(i.id)}`;
const EVENTS = 'POST /arkon/kayitlar/:tur/ekle';

// Bölünen kolun işi makinesiz doğar, makine seçilmeden terminale çıkmaz. Dörtte birinde başka istasyonun makinesi seçilir: art arda iki operasyon aynı istasyonda yapılabilir.
export const makineSec = (d: Durum, x: { e: Emir; i: Is }, n: number): Istek | null => {
  const istasyonlar = new Set(d.emirler.flatMap((e) => e.isler.filter((i) => i.opNo === x.i.opNo && i.istasyonId !== null).map((i) => i.istasyonId)));
  const m = kat(n % 4 === 3 ? d.tezgahlar : d.tezgahlar.filter((t) => istasyonlar.has(t.istasyonId)), Math.floor(n / 4));
  return m === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/adim-kaynagi`, govde: { opNo: x.i.opNo, kaynak: { tur: 'makine', id: m.id }, surum: x.e.surum } };
};
export const yayinla = (i: Is): Istek => {
  const id = paket(i);
  return {
    hesap: PLANLAMA, yontem: 'POST', yol: `/api/arkon/belgeler/pkgs/${id}/yaz`,
    govdeKur: async (oku) => {
      const p = (alan(await oku('/api/arkon/belgeler/pkgs'), 'belgeler') as { kimlik?: unknown; govde?: object }[] | undefined)?.find((b) => b.kimlik === id);
      return { taban: null, govde: { ...p?.govde, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' };
    },
  };
};

// Elle işlem rezervi, statüyü ya da yeri akış dışında değiştirir: eksi kalması ve emirsiz kalan parçanın kullanılması beklenir.
const ELLE_SUSTURUR = ['K1', 'K3', 'K4', 'K5', 'K6'] as const;
// Kapanan emrin artığı emirsiz sayılır ve başka emre verilebilir; K6 parçayı hâlâ onu üreten emrin sanır.
const ARTIK_SUSTURUR = ['K6'] as const;
// Parçası gelmeden sayılan işte giren sayılandan azdır; eksik parça üretilene dek operasyon dengesi kurulamaz ve sevk edilen parçanın geçmişi eksik kalır.
const ERKEN_SUSTURUR = ['K3', 'K5', 'K11'] as const;

const oneriIstegi = (d: Durum, o: { id: number; surum: number }, komut: number, n: number): Istek => {
  const yol = `/api/rework-onerileri/${metin(o.id)}`;
  if (komut === 2) return { hesap: PLANLAMA, yontem: 'POST', yol: `${yol}/geri-ver`, govde: { surum: o.surum, neden: 'BNZ zorlama' } };
  if (komut === 3) return { hesap: KALITE, yontem: 'POST', yol: `${yol}/geri-cek`, govde: { surum: o.surum, neden: null } };
  const makine = kat(d.tezgahlar, n);
  return { hesap: PLANLAMA, yontem: 'POST', yol: `${yol}/onayla`, govdeKur: async (oku) => ({
    surum: o.surum, sartnameler: [],
    adim: { ad: 'BNZ rework', operasyonTipiId: ilkOperasyon(await oku('/api/rota/secenekler')), kaynak: makine === null ? null : { tur: 'makine', id: makine.id }, ayarSuresiDk: '5', birimSureDk: '1', terminGun: null, aciklama: null },
  }) };
};
const ilkOperasyon = (secenekler: unknown): unknown => { const l = alan(secenekler, 'operasyonTipleri'); return alan(Array.isArray(l) ? l.find((t) => alan(t, 'aktif') !== false) : null, 'id'); };

export const ISLEMLER: readonly Islem[] = [
  {
    ad: 'hammadde-cikisi', uc: 'POST /stok/cikis', agirlik: 2, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const e = kat(d.emirler.filter((x) => x.ustId === null && (x.durum === 'planli' || x.durum === 'basladi')), eleman(s, 0));
      const b = kat(d.bakiyeler.filter((x) => x.malzemeId === d.hammaddeNo && x.statuId === null && x.kalite === 'serbest' && x.miktar > 0), eleman(s, 1));
      if (e === null || b === null) return null;
      return { hesap: DEPO, yontem: 'POST', yol: '/api/stok/cikis', govde: { malzemeId: b.malzemeId, konumId: b.konumId, partiId: b.partiId, miktar: metin(Math.min(adetSec(e.adet, eleman(s, 2)) * PARCA_BASI, b.miktar)), cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, aciklama: null } };
    },
  },
  {
    ad: 'refakat-ac', uc: 'POST /stok/refakat-partileri/ac', agirlik: 2,
    istek({ d }, s) {
      const e = kat(d.emirler.filter(acik), eleman(s, 0));
      const lot = kat([...new Set(d.bakiyeler.filter((b) => b.malzemeId === d.hammaddeNo && b.partiId !== null).map((b) => b.partiId))], eleman(s, 1));
      return e === null || lot === null ? null : { hesap: DEPO, yontem: 'POST', yol: '/api/stok/refakat-partileri/ac', govde: { uretimEmriId: e.id, partiId: lot } };
    },
  },
  {
    // Yayınlanmamış iş terminalden başlatılamaz (2189-1 a); bölmenin açtığı iş yeniden yayınlanır.
    ad: 'terminale-yayinla', uc: 'POST /arkon/belgeler/:depo/:kimlik/yaz', agirlik: 4,
    istek({ d }, s) {
      const x = kat(isler(d, (i, e) => i.durum === 'bekliyor' && !i.yayinda && i.fasonFirmaId === null && (e.durum === 'planli' || e.durum === 'basladi')), eleman(s, 0));
      return x === null ? null : yayinla(x.i);
    },
  },
  {
    ad: 'makine-sec', uc: 'POST /adimli-emirler/:id/adim-kaynagi', agirlik: 3,
    istek({ d }, s) {
      const x = kat(isler(d, (i, e) => i.durum === 'bekliyor' && i.makineKod === null && i.fasonFirmaId === null && (e.durum === 'planli' || e.durum === 'basladi')), eleman(s, 0));
      return x === null ? null : makineSec(d, x, eleman(s, 1));
    },
  },
  {
    ad: 'baslat', uc: EVENTS, agirlik: 6,
    istek({ d, kimlik }, s) {
      const x = kat(isler(d, (i, e) => i.durum === 'bekliyor' && i.yayinda && i.fasonFirmaId === null && e.durum !== 'bitti'), eleman(s, 0));
      if (x === null) return null;
      const k = kat(d.kartlar.filter((c) => c.emirId === x.e.id || c.emirId === x.e.ustId), eleman(s, 1));
      return arkon('events', { cid: kimlik('olay'), pkgId: paket(x.i), state: 'running', machine: x.i.istasyonKod, ...(k === null ? {} : { refakatPartisiId: k.id }) });
    },
  },
  {
    ad: 'say-saglam', uc: EVENTS, agirlik: 9,
    istek({ d, kimlik }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      if (x === null) return null;
      const ust = kalan(d, x.e, x.i);
      return ust < 1 ? null : arkon('counts', { cid: kimlik('sayim'), pkgId: paket(x.i), kind: 'good', delta: adetSec(ust, eleman(s, 1)), machine: x.i.istasyonKod });
    },
  },
  {
    // Parçası gelmemiş iş de sayılabilir; ürün buna izin verir ve eksiyi teslimle kapatır.
    ad: 'say-erken', uc: EVENTS, agirlik: 2, susturur: ERKEN_SUSTURUR,
    istek({ d, kimlik }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      const ust = x === null ? 0 : x.e.adet - x.i.islenen;
      return x === null || ust < 1 ? null : arkon('counts', { cid: kimlik('sayim'), pkgId: paket(x.i), kind: 'good', delta: adetSec(ust, eleman(s, 1)), machine: x.i.istasyonKod });
    },
  },
  {
    ad: 'say-geri', uc: EVENTS, agirlik: 2,
    istek({ d, kimlik }, s) {
      const x = kat(calisan(d).filter((y) => y.i.saglam > 0), eleman(s, 0));
      return x === null ? null : arkon('counts', { cid: kimlik('sayim'), pkgId: paket(x.i), kind: 'good', delta: -Math.min(x.i.saglam, adetSec(x.i.saglam, eleman(s, 1))), machine: x.i.istasyonKod });
    },
  },
  {
    ad: 'hurda-say', uc: EVENTS, agirlik: 2,
    istek({ d, kimlik }, s) {
      const x = kat(calisan(d).filter((y) => kalan(d, y.e, y.i) >= 1), eleman(s, 0));
      return x === null ? null : arkon('counts', { cid: kimlik('hurda'), pkgId: paket(x.i), kind: 'scrap', delta: Math.min(kalan(d, x.e, x.i), 1 + (eleman(s, 1) % 2)), reason: HURDA_NEDENI, machine: x.i.istasyonKod });
    },
  },
  {
    // Eksiye yazılan hurda, sayımdan ayrı yoldan kapanır (`eksi-kapat.ts`).
    ad: 'hurda-erken', uc: EVENTS, agirlik: 2, susturur: ERKEN_SUSTURUR,
    istek({ d, kimlik }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      return x === null || x.e.adet - x.i.islenen < 1 ? null : arkon('counts', { cid: kimlik('hurda'), pkgId: paket(x.i), kind: 'scrap', delta: 1, reason: HURDA_NEDENI, machine: x.i.istasyonKod });
    },
  },
  {
    ad: 'duraklat', uc: 'POST /adimli-emirler/:id/is-emirleri/:isEmriId/duraklat', agirlik: 1,
    istek({ d }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      return x === null ? null : { hesap: OPERATOR, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/is-emirleri/${metin(x.i.id)}/duraklat` };
    },
  },
  {
    ad: 'bitir', uc: EVENTS, agirlik: 4,
    istek({ d, kimlik }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      return x === null ? null : arkon('events', { cid: kimlik('olay'), pkgId: paket(x.i), state: 'done', machine: x.i.istasyonKod });
    },
  },
  {
    ad: 'bitisi-geri-al', uc: 'POST /adimli-emirler/:id/is-emirleri/:isEmriId/bitisi-geri-al', agirlik: 1,
    istek({ d }, s) {
      const x = kat(isler(d, (i) => i.durum === 'tamam'), eleman(s, 0));
      return x === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/is-emirleri/${metin(x.i.id)}/bitisi-geri-al` };
    },
  },
  {
    ad: 'ilk-parca-karari', uc: 'POST /kalite-merkezi/ilk-parca/:uretimEmriId/karar', agirlik: 3,
    istek({ d }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      return x === null ? null : { hesap: KALITE, yontem: 'POST', yol: `/api/kalite-merkezi/ilk-parca/${metin(x.e.id)}/karar`, govde: { karar: eleman(s, 1) % 10 === 9 ? 'ret' : 'onay', isEmriId: x.i.id, gerekce: 'Benzetim: kontrol planı yok' } };
    },
  },
  {
    ad: 'hatali-ayir', uc: 'POST /uretim-emirleri/:id/hatali', agirlik: 3,
    istek({ d }, s) {
      const x = kat(calisan(d), eleman(s, 0));
      return x === null ? null : { hesap: OPERATOR, yontem: 'POST', yol: `/api/uretim-emirleri/${metin(x.e.id)}/hatali`, govde: { isEmriId: x.i.id, hurdaNedeniKodu: HURDA_NEDENI, adet: 1 + (eleman(s, 1) % 3), aciklama: null } };
    },
  },
  {
    ad: 'hatali-iptal', uc: 'POST /uretim-emirleri/:id/hatali-kayitlari/:kayitId/iptal', agirlik: 1,
    istek({ d }, s) {
      const h = kat(d.hatalilar, eleman(s, 0));
      return h === null ? null : { hesap: OPERATOR, yontem: 'POST', yol: `/api/uretim-emirleri/${metin(h.emirId)}/hatali-kayitlari/${metin(h.id)}/iptal` };
    },
  },
  {
    ad: 'hatali-karar', uc: 'POST /kalite-merkezi/hatali/:kayitId/karar', agirlik: 3,
    istek({ d, kimlik }, s) {
      const h = kat(d.hatalilar, eleman(s, 0));
      const karar = ['rework', 'hurda', 'kabul', 'red', 'sartli_kabul'][eleman(s, 1) % 5];
      // Rework önerisi bekleyen kayıtta sıra planlamanındır; arada kalite geri çeker ya da yine de karar yazmayı dener.
      if (h !== null && h.oneri !== null && eleman(s, 1) % 5 !== 4) return oneriIstegi(d, h.oneri, eleman(s, 1) % 5, eleman(s, 2));
      return h === null ? null : { hesap: KALITE, yontem: 'POST', yol: `/api/kalite-merkezi/hatali/${metin(h.id)}/karar`, govde: { karar, ncrKimlik: kimlik('ncr'), ciddiyet: 'Minör', not: 'BNZ zorlama kararı' } };
    },
  },
  {
    ad: 'teslim-gonder', uc: 'POST /stok/teslimler/gonder', agirlik: 6,
    istek({ d, kimlik }, s) {
      const b = kat(istasyondaki(d), eleman(s, 0));
      if (b === null) return null;
      // Üç gönderimden ikisi işin gittiği bir sonraki istasyona; kalanı akış dışı bir yere.
      const sonrakiler = d.konumlar.filter((k) => k.istasyonId !== null && sonrakiIstasyonlar(d, b.istasyonId).includes(k.istasyonId));
      const hedef = kat(eleman(s, 1) % 3 < 2 && sonrakiler.length > 0 ? sonrakiler : d.konumlar.filter((k) => k.id !== b.konumId), Math.floor(eleman(s, 1) / 3));
      if (hedef === null) return null;
      const r = kat(b.sahipler, eleman(s, 2));
      return {
        hesap: DEPO, yontem: 'POST', yol: '/api/stok/teslimler/gonder',
        govde: { malzemeId: b.malzemeId, miktar: metin(miktarSec(Math.min(b.miktar - b.yolda, r?.miktar ?? b.miktar), eleman(s, 3))), partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kalite, kaynak: { konumId: b.konumId }, hedef: { konumId: hedef.id }, uretimEmriId: r?.emirId ?? null, kartOnayi: true, not: null, kaynakKimligi: kimlik('teslim') },
      };
    },
  },
  {
    // Ürün bunu reddetmelidir: parça, sahibi olmayan bir işin adıyla istenir.
    ad: 'baskasinin-parcasini-gonder', uc: 'POST /stok/teslimler/gonder', agirlik: 0,
    istek({ d, kimlik }, s) {
      const b = kat(istasyondaki(d).filter((x) => x.kalite === 'serbest' && x.sahipler.length > 0), eleman(s, 0));
      const aileler = new Set(b?.sahipler.flatMap((x) => d.emirler.filter((e) => e.id === x.emirId).flatMap((e) => ailesi(d, e).map((y) => y.id))));
      const e = kat(d.emirler.filter((x) => acik(x) && x.durum !== 'bitti' && !aileler.has(x.id)), eleman(s, 1));
      const hedef = kat(d.konumlar.filter((k) => k.istasyonId !== null && b !== null && sonrakiIstasyonlar(d, b.istasyonId).includes(k.istasyonId)), eleman(s, 2));
      return b === null || e === null || hedef === null ? null : {
        hesap: DEPO, yontem: 'POST', yol: '/api/stok/teslimler/gonder',
        govde: { malzemeId: b.malzemeId, miktar: metin(miktarSec(b.miktar - b.yolda, eleman(s, 3))), partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kalite, kaynak: { konumId: b.konumId }, hedef: { konumId: hedef.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: kimlik('baskasinin') },
      };
    },
  },
  {
    ad: 'malzeme-iste', uc: 'POST /stok/malzeme-istekleri/ac', agirlik: 0,
    istek({ d, kimlik }, s) {
      const x = kat(isler(d, (i, e) => i.istasyonId !== null && i.fasonFirmaId === null && (e.durum === 'planli' || e.durum === 'basladi')), eleman(s, 0));
      return x === null ? null : {
        hesap: OPERATOR, yontem: 'POST', yol: '/api/stok/malzeme-istekleri/ac',
        govde: { malzemeId: d.hammaddeNo, miktar: metin(PARCA_BASI), istasyonId: x.i.istasyonId, uretimEmriId: x.e.id, not: null, kaynakKimligi: kimlik('istek') },
      };
    },
  },
  {
    ad: 'sepetten-cek', uc: 'POST /stok/teslim-kutusu/sepet/cek', agirlik: 3,
    istek({ d, kimlik }, s) {
      const b = kat(istasyondaki(d).filter((x) => x.kalite === 'serbest'), eleman(s, 0));
      if (b === null) return null;
      const hedef = kat(isler(d, (i) => i.istasyonId !== null && sonrakiIstasyonlar(d, b.istasyonId).includes(i.istasyonId) && i.durum !== 'tamam'), eleman(s, 1));
      const r = kat(b.sahipler, eleman(s, 2));
      return hedef === null ? null : {
        hesap: OPERATOR, yontem: 'POST', yol: '/api/stok/teslim-kutusu/sepet/cek',
        govde: { istasyonId: hedef.i.istasyonId, kaynakIstasyonId: b.istasyonId, malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId, miktar: metin(miktarSec(Math.min(b.miktar - b.yolda, r?.miktar ?? b.miktar), eleman(s, 3))), kaynakKimligi: kimlik('cek'), uretimEmriId: r?.emirId ?? null },
      };
    },
  },
  {
    ad: 'is-malzemesi-iste', uc: 'POST /stok/teslim-kutusu/is-malzemeleri/iste', agirlik: 4,
    istek({ d, kimlik }, s) {
      const x = kat(isler(d, (i) => i.istasyonId !== null && i.opNo > 10 && i.durum !== 'tamam' && i.fasonFirmaId === null), eleman(s, 0));
      const b = kat(istasyondaki(d).filter((y) => y.istasyonId !== x?.i.istasyonId), eleman(s, 1));
      return x === null || b === null ? null : {
        hesap: OPERATOR, yontem: 'POST', yol: '/api/stok/teslim-kutusu/is-malzemeleri/iste',
        govde: { istasyonId: x.i.istasyonId, uretimEmriId: x.e.id, opNo: x.i.opNo, malzemeId: b.malzemeId, kaynakKonumId: b.konumId, buEmrin: null, kaynakKimligi: kimlik('iste') },
      };
    },
  },
  {
    ad: 'teslim-al', uc: 'POST /stok/teslimler/:id/teslim-al', agirlik: 6,
    istek({ d }, s) {
      const t = kat(d.yoldakiler, eleman(s, 0));
      // Eksik teslim alma seyrektir; fazlası ayrı onay ister.
      return t === null ? null : { hesap: OPERATOR, yontem: 'POST', yol: `/api/stok/teslimler/${metin(t.id)}/teslim-al`, govde: { surum: t.surum, alinan: metin(eleman(s, 1) % 5 === 4 ? Math.max(PARCA_BASI, t.miktar - PARCA_BASI) : t.miktar) } };
    },
  },
  {
    ad: 'teslim-reddet', uc: 'POST /stok/teslimler/:id/reddet', agirlik: 1,
    istek({ d }, s) {
      const t = kat(d.yoldakiler, eleman(s, 0));
      return t === null ? null : { hesap: OPERATOR, yontem: 'POST', yol: `/api/stok/teslimler/${metin(t.id)}/reddet`, govde: { surum: t.surum, neden: 'BNZ zorlama' } };
    },
  },
  {
    ad: 'teslim-geri-cek', uc: 'POST /stok/teslimler/:id/iptal-et', agirlik: 1,
    istek({ d }, s) {
      const t = kat(d.yoldakiler, eleman(s, 0));
      return t === null ? null : { hesap: DEPO, yontem: 'POST', yol: `/api/stok/teslimler/${metin(t.id)}/iptal-et`, govde: { surum: t.surum } };
    },
  },
  {
    ad: 'teslim-duzelt', uc: 'POST /stok/teslimler/:id/akis-duzelt', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const t = kat(d.teslimAlinanlar, eleman(s, 0));
      const eylem = ['geri_al', 'miktar', 'nereye'][eleman(s, 1) % 3];
      const konum = kat(d.konumlar, eleman(s, 2));
      return t === null || konum === null ? null : { hesap: DEPO, yontem: 'POST', yol: `/api/stok/teslimler/${metin(t.id)}/akis-duzelt`, govde: { eylem, neden: 'BNZ zorlama', ...(eylem === 'miktar' ? { miktar: metin(Math.max(PARCA_BASI, t.miktar - PARCA_BASI)) } : eylem === 'nereye' ? { konumId: konum.id } : {}) } };
    },
  },
  {
    ad: 'emir-bol', uc: 'POST /adimli-emirler/:id/bol', agirlik: 3,
    istek({ d }, s) {
      const x = kat(isler(d, (i, e) => i.sira > 1 && sonraki(e, i) !== undefined && i.durum !== 'tamam' && e.durum !== 'bitti' && e.adet > 1), eleman(s, 0));
      return x === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/bol`, govde: { adimSira: x.i.sira, adet: Math.min(x.e.adet - 1, adetSec(x.e.adet / 2, eleman(s, 1))), surum: x.e.surum, birlesmeOpNo: sonraki(x.e, x.i)?.opNo ?? null } };
    },
  },
  {
    ad: 'emir-birlestir', uc: 'POST /adimli-emirler/:id/birlestir', agirlik: 1,
    istek({ d }, s) {
      const kol = kat(d.emirler.filter((e) => acik(e) && e.ustId !== null), eleman(s, 0));
      const ust = d.emirler.find((e) => e.id === kol?.ustId);
      return kol === null || ust === undefined ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(ust.id)}/birlestir`, govde: { kaynakEmirId: kol.id, surum: ust.surum, kaynakSurum: kol.surum } };
    },
  },
  {
    // Kol ayrı ilerler: birleşme adımını ve sonrasını kendisi yapar, üst işten önce de bitebilir. Planı olmayan kolu ürün reddeder.
    ad: 'birlesme-plani-kaldir', uc: 'POST /adimli-emirler/:id/birlesme-plani', agirlik: 1,
    istek({ d }, s) {
      const kol = kat(d.emirler.filter((e) => acik(e) && e.ustId !== null && e.durum !== 'bitti'), eleman(s, 0));
      return kol === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(kol.id)}/birlesme-plani`, govde: { birlesmeOpNo: null, surum: kol.surum } };
    },
  },
  {
    ad: 'kismi-fason', uc: 'POST /adimli-emirler/:id/is-emirleri/:isEmriId/kismi-fason', agirlik: 3,
    istek({ d }, s) {
      const x = kat(isler(d, (i, e) => i.fasonFirmaId === null && i.durum === 'bekliyor' && i.sira > 1 && sonraki(e, i) !== undefined && e.durum !== 'bitti' && e.adet > 1), eleman(s, 0));
      const firmaId = kat(d.fasoncular, eleman(s, 2));
      return x === null || firmaId === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/is-emirleri/${metin(x.i.id)}/kismi-fason`, govde: { adet: Math.min(x.e.adet - 1, adetSec(x.e.adet / 2, eleman(s, 1))), firmaId, surum: x.e.surum } };
    },
  },
  {
    // Gidecek parçayı depo aynı kayıtta teslim alır; depo işlemi olmayan kişininki reddedilir (5415 D8.7).
    ad: 'fasona-gonder', uc: 'POST /adimli-emirler/:id/is-emirleri/:isEmriId/fason-gidis', agirlik: 4,
    istek({ d }, s) {
      const x = kat(isler(d, (i, e) => i.fasonFirmaId !== null && i.durum !== 'tamam' && i.giden < e.adet && gonderilebilir(d, e, i) >= 1), eleman(s, 0));
      return x === null ? null : { hesap: DEPO, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/is-emirleri/${metin(x.i.id)}/fason-gidis`, govde: { adet: Math.min(gonderilebilir(d, x.e, x.i), adetSec(x.e.adet - x.i.giden, eleman(s, 1))), engelOnayi: true } };
    },
  },
  {
    ad: 'fason-gidisi-duzelt', uc: 'POST /adimli-emirler/:id/is-emirleri/:isEmriId/fason-gidis/:hareketId/duzelt', agirlik: 1,
    istek({ d }, s) {
      const f = kat(d.fasonGidisleri, eleman(s, 0));
      return f === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/adimli-emirler/${metin(f.emirId)}/is-emirleri/${metin(f.isEmriId)}/fason-gidis/${metin(f.id)}/duzelt`, govde: { dogruAdet: eleman(s, 1) % f.adet, gerekce: 'BNZ zorlama' } };
    },
  },
  {
    // Dönen adet sayılmaz, firmada kalandan fazlası da yazılabilir: sunucu firmada olana indirir.
    ad: 'fason-donus', uc: 'POST /stok/mal-kabul', agirlik: 3,
    istek({ d, kimlik }, s) {
      const x = kat(isler(d, (i) => i.fasonFirmaId !== null && i.giden > 0), eleman(s, 0));
      return x === null ? null : { hesap: DEPO, yontem: 'POST', yol: '/api/stok/mal-kabul', govde: { tur: 'satin_alma', irsaliyeNo: kimlik('irs').slice(0, 30), satirlar: [{ malzemeId: d.hammaddeNo, miktar: metin(adetSec(x.i.giden, eleman(s, 1))), fasonIsi: { isEmriId: x.i.id } }] } };
    },
  },
  {
    ad: 'fason-gkk', uc: 'POST /kalite-merkezi/giris/fason/:isEmriId/karar', agirlik: 3,
    istek({ d }, s) {
      const g = kat(d.fasonKontrolleri, eleman(s, 0));
      if (g === null) return null;
      const red = eleman(s, 1) % 4 === 3 ? 1 : 0;
      return { hesap: KALITE, yontem: 'POST', yol: `/api/kalite-merkezi/giris/fason/${metin(g.isEmriId)}/karar`, govde: { serbest: g.adet - red, sartli: 0, red, not: null } };
    },
  },
  {
    ad: 'fason-tamamla', uc: 'POST /adimli-emirler/:id/is-emirleri/:isEmriId/fason-tamamla', agirlik: 1,
    istek({ d }, s) {
      const x = kat(isler(d, (i) => i.fasonFirmaId !== null && i.durum === 'calisiyor'), eleman(s, 0));
      return x === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.e.id)}/is-emirleri/${metin(x.i.id)}/fason-tamamla` };
    },
  },
  {
    ad: 'rezerve-kaldir', uc: 'POST /stok/rezerve-kaldir', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const r = kat(d.rezerveler, eleman(s, 0));
      return r === null ? null : { hesap: MUDUR, yontem: 'POST', yol: '/api/stok/rezerve-kaldir', govde: { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: r.emirId, miktar: metin(miktarSec(r.miktar, eleman(s, 1))), neden: 'BNZ zorlama' } };
    },
  },
  {
    ad: 'rezerve-et', uc: 'POST /stok/rezerve-et', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const b = kat(istasyondaki(d), eleman(s, 0));
      const e = kat(d.emirler.filter(acik), eleman(s, 1));
      return b === null || e === null ? null : { hesap: MUDUR, yontem: 'POST', yol: '/api/stok/rezerve-et', govde: { malzemeId: b.malzemeId, statuId: b.statuId, uretimEmriId: e.id, miktar: metin(miktarSec(b.miktar, eleman(s, 2))) } };
    },
  },
  {
    ad: 'statu-degistir', uc: 'POST /stok/statu-degistir', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const b = kat(istasyondaki(d), eleman(s, 0));
      const hedefStatuId = kat([null, ...d.statuler.map((x) => x.id).filter((x) => x !== b?.statuId)], eleman(s, 1));
      return b === null ? null : { hesap: MUDUR, yontem: 'POST', yol: '/api/stok/statu-degistir', govde: { malzemeId: b.malzemeId, konumId: b.konumId, partiId: b.partiId, kaynakStatuId: b.statuId, hedefStatuId, miktar: metin(miktarSec(b.miktar, eleman(s, 2))), aciklama: null } };
    },
  },
  {
    ad: 'tasima', uc: 'POST /stok/tasima', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const b = kat(d.bakiyeler.filter((x) => x.miktar > 0 && x.statuId === null), eleman(s, 0));
      const hedef = kat(d.konumlar.filter((k) => k.id !== b?.konumId), eleman(s, 1));
      return b === null || hedef === null ? null : { hesap: DEPO, yontem: 'POST', yol: '/api/stok/tasima', govde: { malzemeId: b.malzemeId, kaynakKonumId: b.konumId, partiId: b.partiId, hedefKonumId: hedef.id, miktar: metin(miktarSec(b.miktar, eleman(s, 2))), aciklama: null } };
    },
  },
  {
    ad: 'stok-say', uc: 'POST /stok/sayim', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const b = kat(d.bakiyeler.filter((x) => x.miktar > 0 && x.statuId === null), eleman(s, 0));
      return b === null ? null : { hesap: DEPO, yontem: 'POST', yol: '/api/stok/sayim', govde: { konumId: b.konumId, satirlar: [{ malzemeId: b.malzemeId, partiId: b.partiId, sayilanMiktar: metin(Math.max(0, b.miktar - 1 + (eleman(s, 1) % 3))) }] } };
    },
  },
  {
    ad: 'sayim-farki-onayla', uc: 'POST /stok/sayim-farklari/:id/onayla', agirlik: 1, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const f = kat(d.sayimFarklari, eleman(s, 0));
      return f === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/stok/sayim-farklari/${metin(f.id)}/onayla`, govde: { surum: f.surum, not: null } };
    },
  },
  {
    ad: 'sayim-farki-reddet', uc: 'POST /stok/sayim-farklari/:id/reddet', agirlik: 1,
    istek({ d }, s) {
      const f = kat(d.sayimFarklari, eleman(s, 0));
      return f === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/stok/sayim-farklari/${metin(f.id)}/reddet`, govde: { surum: f.surum, neden: 'BNZ zorlama' } };
    },
  },
  {
    ad: 'hareketi-geri-al', uc: 'POST /stok/hareketler/:id/geri-al', agirlik: 2, elle: true, susturur: ELLE_SUSTURUR,
    istek({ d }, s) {
      const h = kat(d.hareketler, eleman(s, 0));
      return h === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/stok/hareketler/${metin(h.id)}/geri-al`, govde: { aciklama: 'BNZ zorlama' } };
    },
  },
  {
    ad: 'sayimi-duzelt', uc: 'POST /adimli-emirler/:id/elle-duzeltme', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.sayimlar.filter((y) => y.tur === 'saglam'), eleman(s, 0));
      return x === null ? null : { hesap: YONETICI, yontem: 'POST', yol: `/api/adimli-emirler/${metin(x.emirId)}/elle-duzeltme`, govde: { sayimId: x.id, adet: eleman(s, 1) % (x.adet + 1), hurdaNedeniId: null, neden: 'BNZ zorlama' } };
    },
  },
  {
    ad: 'emir-adedi', uc: 'POST /adimli-emirler/:id/adet', agirlik: 1,
    istek({ d }, s) {
      const e = kat(d.emirler.filter((x) => acik(x) && x.durum !== 'bitti'), eleman(s, 0));
      return e === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(e.id)}/adet`, govde: { adet: Math.max(1, e.adet - 2 + (eleman(s, 1) % 5)), neden: 'BNZ zorlama', surum: e.surum } };
    },
  },
  {
    ad: 'telafi-ac', uc: 'POST /adimli-emirler/:id/telafi-ac', agirlik: 1, susturur: ARTIK_SUSTURUR,
    istek({ d }, s) {
      const e = kat(d.emirler.filter(acik), eleman(s, 0));
      return e === null ? null : { hesap: PLANLAMA, yontem: 'POST', yol: `/api/adimli-emirler/${metin(e.id)}/telafi-ac`, govde: { adet: 1 + (eleman(s, 1) % 2), teslim: null, fazlaOnay: true } };
    },
  },
  {
    ad: 'emir-iptal', uc: 'POST /adimli-emirler/:id/iptal', agirlik: 1, susturur: ARTIK_SUSTURUR,
    istek({ d }, s) {
      const e = kat(d.emirler.filter((x) => acik(x) && x.durum !== 'bitti'), eleman(s, 0));
      return e === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/adimli-emirler/${metin(e.id)}/iptal`, govde: { surum: e.surum } };
    },
  },
  {
    ad: 'emir-arsive-al', uc: 'POST /adimli-emirler/:id/arsive-al', agirlik: 1, susturur: ARTIK_SUSTURUR,
    istek({ d }, s) {
      const e = kat(d.emirler.filter((x) => x.durum === 'basladi' || x.durum === 'bitti'), eleman(s, 0));
      return e === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/adimli-emirler/${metin(e.id)}/arsive-al`, govde: { surum: e.surum, onay: true } };
    },
  },
  {
    ad: 'mal-kabul', uc: 'POST /stok/mal-kabul', agirlik: 1,
    istek({ d, kimlik }, s) {
      return { hesap: DEPO, yontem: 'POST', yol: '/api/stok/mal-kabul', govde: { tur: 'diger', irsaliyeNo: kimlik('irs').slice(0, 30), satirlar: [{ malzemeId: d.hammaddeNo, miktar: metin((1 + (eleman(s, 0) % 12)) * PARCA_BASI), parti: { tedarikciPartiNo: kimlik('tp').slice(0, 40), dokumNo: null, sertifikaNo: null } }] } };
    },
  },
  {
    ad: 'sevke-birak', uc: 'POST /sevkiyat/tum-isler/serbest-birak', agirlik: 2,
    istek({ d }, s) {
      const e = kat(d.emirler.filter((x) => x.durum === 'bitti'), eleman(s, 0));
      return e === null ? null : { hesap: DEPO, yontem: 'POST', yol: '/api/sevkiyat/tum-isler/serbest-birak', govde: { anahtarlar: [`urun:${metin(e.id)}`], tasima: 'biz' } };
    },
  },
  {
    ad: 'sevk-isi-ac', uc: 'POST /sevkiyat/bekleyenler/:id/ise-cevir', agirlik: 2,
    istek({ d, bugun, kimlik }, s) {
      const x = kat(d.bekleyenler.filter((y) => y.isId === null), eleman(s, 0));
      return x === null || d.noktaId === null ? null : {
        hesap: DEPO, yontem: 'POST', yol: `/api/sevkiyat/bekleyenler/${metin(x.id)}/ise-cevir`,
        govde: { tarih: bugun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: d.noktaId, agirlikKilogram: 1, paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: kimlik('irs'), aciklama: null, sabitAracId: null },
      };
    },
  },
  {
    ad: 'sevk-et', uc: 'POST /sevkiyat/isler/:id/tetikle', agirlik: 2,
    istek({ d }, s) {
      const x = kat(d.sevkler.filter((y) => !y.tetikli), eleman(s, 0));
      return x === null ? null : { hesap: DEPO, yontem: 'POST', yol: `/api/sevkiyat/isler/${metin(x.id)}/tetikle` };
    },
  },
  {
    ad: 'sevki-geri-al', uc: 'POST /sevkiyat/isler/:id/tetigi-geri-al', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.sevkler.filter((y) => y.tetikli), eleman(s, 0));
      return x === null ? null : { hesap: DEPO, yontem: 'POST', yol: `/api/sevkiyat/isler/${metin(x.id)}/tetigi-geri-al` };
    },
  },
  {
    ad: 'depo-cikisi', uc: 'POST /stok/depo-sevk/:id/cikis', agirlik: 2,
    istek({ d }, s) {
      const x = kat(d.bekleyenler.filter((y) => y.isId !== null), eleman(s, 0));
      return x === null ? null : { hesap: DEPO, yontem: 'POST', yol: `/api/stok/depo-sevk/${metin(x.id)}/cikis`, govde: eleman(s, 1) % 3 === 2 && x.adet > 1 ? { adet: adetSec(x.adet / 2, 0) } : {} };
    },
  },
  {
    ad: 'depo-cikisini-geri-al', uc: 'POST /stok/depo-sevk/:id/geri-al', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.bekleyenler.filter((y) => y.isId !== null), eleman(s, 0));
      return x === null ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/stok/depo-sevk/${metin(x.id)}/geri-al` };
    },
  },
];

// Yazılmış adım, onu seçen dizinin kendi listesiyle çözülür: özel listede aynı adlı işlem kayıtları süzer ve aynı seçim başka kayda düşerdi.
export const adimIstegi = (b: Baglam, a: { islem: string; secim: Secim }, islemler: readonly Islem[]): Istek | null => {
  const i = islemler.find((x) => x.ad === a.islem);
  if (i === undefined) throw new Error(`Dizinin işlem listesinde yok: ${a.islem}`);
  return i.istek(b, a.secim);
};

export const islemBul = (ad: string): Islem => {
  const i = [ISLEMLER, SEVK_ISLEMLERI, ALIS_ISLEMLERI, PLAN_ISLEMLERI, FINANS_ISLEMLERI, DEPO_ISLEMLERI, LOT_ISLEMLERI].flatMap((l) => l.filter((x) => x.ad === ad))[0];
  if (i === undefined) throw new Error(`Bilinmeyen işlem: ${ad}`);
  return i;
};
