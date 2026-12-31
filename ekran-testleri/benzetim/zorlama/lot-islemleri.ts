import type { Hesap } from '../../hesaplar.ts';
import { LOT_AYARI_YOLU, lotlaKayit, sorulanLot } from '../lot-akisi.ts';
import { PARCA_BASI } from './dunya.ts';
import type { Istemci } from './istemci.ts';
import { arkon, isler, kalan, makineSec, paket, yayinla } from './islemler.ts';
import type { Durum, Emir, Is } from './durum.ts';
import type { Istek, Islem } from './islemler.ts';
import { adetSec, eleman, kat, metin } from './secim.ts';
import type { Secim } from './secim.ts';

// Üretim lotu akışının işlemleri. Ayrı listededir: yalnız lotlu dizilerde çekilir, üretim tohumlarının dizileri değişmez.
const YONETICI: Hesap = 'ornek.yonetici';
const DEPO: Hesap = 'ornek.depo';

// İşin tamamı, iki lota bölünen verişin iki payı, yarısı ve azı.
export const VERIS_ORANLARI = [1, 0.6, 0.4, 0.5, 0.2] as const;

// Adımı başlatır, sayar, sayılacağı kalmayınca bitirir; makinede başka iş açıksa kişi onu duraklatır.
function yurut(d: Durum, x: { e: Emir; i: Is }, kartlar: Durum['kartlar'], kimlik: (ad: string) => string, s: Secim): Istek | null {
  const n = eleman(s, 1);
  const yaz = (i: Is, state: string, ek: object = {}): Istek => arkon('events', { cid: kimlik('olay'), pkgId: paket(i), state, machine: i.istasyonKod, ...ek });
  if (x.i.durum === 'calisiyor' && n % 4 !== 0) {
    const ust = kalan(d, x.e, x.i);
    if (ust < 1) return x.i.islenen >= x.e.adet ? yaz(x.i, 'done') : null;
    return arkon('counts', { cid: kimlik('sayim'), pkgId: paket(x.i), kind: 'good', delta: adetSec(ust, n), machine: x.i.istasyonKod });
  }
  const tutan = kat(isler(d, (i) => i.durum === 'calisiyor' && i.fasonFirmaId === null && i.id !== x.i.id && i.durakli !== true && i.istasyonKod === x.i.istasyonKod), eleman(s, 2));
  if (tutan !== null && n % 2 === 0) return yaz(tutan.i, 'paused');
  const k = kat(kartlar, eleman(s, 2));
  return yaz(x.i, 'running', k === null ? {} : { refakatPartisiId: k.id });
}

const siradakiAdim = (e: Emir): Is | undefined => e.isler.find((i) => i.durum !== 'tamam' && i.durum !== 'iptal');
// Kol, üst işin önceki operasyonları bitmeden başlamaz: onlar bitene kadar üst işin adımı yürütülür. Fasondaki ve kalite kararı bekleyen adım terminalden yürümez.
function kolunAdimi(d: Durum, kol: Emir): { e: Emir; i: Is } | null {
  const i = siradakiAdim(kol);
  if (i === undefined) return null;
  const ust = i.durum === 'bekliyor' ? d.emirler.find((e) => e.id === kol.ustId && e.durum !== 'iptal') : undefined;
  const engel = ust === undefined ? undefined : siradakiAdim(ust);
  if (ust !== undefined && engel !== undefined && engel.opNo < i.opNo) return kolunAdimi(d, ust);
  return i.fasonFirmaId === null && i.kaliteBekler !== true ? { e: kol, i } : null;
}

export const LOT_ISLEMLERI: readonly Islem[] = [
  {
    // Ayar dizinin adımıdır, fabrikanın hâli değil: açılışın dizi içindeki yeri değişebilir ve kısaltma, hatanın ayara bağlı olmadığını adımı atarak gösterir.
    ad: 'lot-akisini-ac', uc: 'POST /ayarlar/:anahtar/degistir', agirlik: 0,
    istek: () => ({ hesap: YONETICI, yontem: 'POST', yol: `/api${LOT_AYARI_YOLU}`, govde: { deger: true } }),
  },
  {
    // Emir akışa ilk depodan verişte girer; istasyonda hazır duran malzemeyle yürüyen iş eski akışta kalır.
    ad: 'depodan-ver', uc: 'POST /stok/teslimler/gonder', agirlik: 3,
    istek({ d, kimlik }, s) {
      const e = kat(d.emirler.filter((x) => x.ustId === null && (x.durum === 'planli' || x.durum === 'basladi')), eleman(s, 0));
      const istasyonId = e?.isler.find((i) => i.istasyonId !== null)?.istasyonId;
      if (e === null || istasyonId === undefined) return null;
      const miktar = Math.max(1, Math.round(e.adet * (VERIS_ORANLARI[eleman(s, 1) % VERIS_ORANLARI.length] ?? 1))) * PARCA_BASI;
      const b = d.bakiyeler.find((x) => x.malzemeId === d.hammaddeNo && x.statuId === null && x.istasyonId === null && x.kalite === 'serbest' && x.miktar - x.yolda >= miktar);
      return b === undefined ? null : {
        hesap: DEPO, yontem: 'POST', yol: '/api/stok/teslimler/gonder',
        govde: { malzemeId: b.malzemeId, miktar: metin(miktar), partiId: b.partiId, statuId: null, kaliteDurumu: b.kalite, kaynak: { konumId: b.konumId }, hedef: { istasyonId }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: kimlik('ham') },
      };
    },
  },
  {
    // Lotlu işin sıradaki adımı: başlatılır, sayılır; makinede başka iş açıksa kişi onu duraklatır. Genel başlat ve say işlemleri bütün işlere dağıldığından
    // dizilerin çoğunda lot doğar ama lotla parça sayılmazdı.
    ad: 'lotla-yurut', uc: 'POST /arkon/kayitlar/:tur/ekle', agirlik: 14,
    istek({ d, kimlik }, s) {
      const lotlu = d.kartlar.filter((k) => k.lotlu);
      const siradaki = isler(d, (i, e) => i.durum !== 'tamam' && i.yayinda && i.fasonFirmaId === null && e.isler.find((y) => y.durum !== 'tamam')?.id === i.id && lotlu.some((k) => k.emirId === e.id));
      const x = kat(siradaki, eleman(s, 0));
      if (x === null) return null;
      return yurut(d, x, lotlu.filter((c) => c.emirId === x.e.id), kimlik, s);
    },
  },
  {
    // Bölünen kolun sıradaki adımı: makinesi seçilir, yayınlanır, başlatılır, sayılır, bitirilir. Kol üst işle iç içe yürür ve ondan önce de bitebilir;
    // genel işlemler makinesiz doğan kola dizi boyunca hiç ulaşmıyordu.
    ad: 'kolu-yurut', uc: 'POST /arkon/kayitlar/:tur/ekle', agirlik: 10,
    istek({ d, kimlik }, s) {
      // Çoğunlukla en ileri koldan sürülür; her seferinde başka kol seçilseydi hiçbiri bitmezdi.
      const ilerleme = ({ e, i }: { e: Emir; i: Is }): number => e.isler.filter((y) => y.durum === 'tamam').length * 4 + (i.durum === 'bekliyor' ? 0 : 2) + (i.makineKod === null ? 0 : 1);
      const kollar = d.emirler.filter((e) => e.ustId !== null && (e.durum === 'planli' || e.durum === 'basladi')).map((e) => kolunAdimi(d, e)).filter((x) => x !== null);
      const x = kat(kollar.toSorted((a, b) => ilerleme(b) - ilerleme(a)), eleman(s, 0) % 4 === 3 ? Math.floor(eleman(s, 0) / 4) : 0);
      if (x === null) return null;
      if (x.i.durum === 'bekliyor' && x.i.makineKod === null) return makineSec(d, x, eleman(s, 1));
      if (x.i.durum === 'bekliyor' && !x.i.yayinda) return yayinla(x.i);
      // Kolun kendi kartı yoksa üst işin kartı okutulur; kart okutulmazsa terminal birden çok kart arasında "Hangi lotla?" diye sorar.
      const kartlar = [x.e.id, x.e.ustId].map((id) => d.kartlar.filter((k) => k.emirId === id)).find((l) => l.length > 0) ?? [];
      // Sekiz çekilişin beşinde makineyi tutan iş duraklatılır ve eldeki parçanın tamamı sayılır; kol ancak böyle dizi bitmeden biter.
      return yurut(d, x, kartlar, kimlik, eleman(s, 1) % 8 < 5 ? [eleman(s, 0), 14, eleman(s, 2)] : s);
    },
  },
];

// Kişi terminalin "Hangi lotla?" sorusuna cevap verir ve aynı kayıt o lotla yeniden gider. Seçim kaydın kendi kimliğinden gelir ki aynı dizi aynı
// lotu seçsin. Soru yoksa null.
export async function lotuSec(i: Istemci, x: Istek, ileti: string): Promise<unknown> {
  const govde = x.govde as { satirlar?: Record<string, unknown>[] } | undefined;
  const satir = govde?.satirlar?.[0];
  if (satir === undefined) return null;
  const lot = await sorulanLot(ileti, Number(/(\d+)$/.exec(String(satir['cid']))?.[1] ?? 0), async (yol) => (await i.istek(DEPO, 'GET', yol)).govde);
  return lot === null ? null : { ...govde, satirlar: [lotlaKayit(satir, lot)] };
}
