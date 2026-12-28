import type { Hesap } from '../../hesaplar.ts';
import { alan, liste } from '../senaryolar/uretim.ts';
import { PARCA_BASI } from './dunya.ts';
import type { Bakiye, Durum, MalzemeIstegi } from './durum.ts';
import { miktarSec } from './islemler.ts';
import type { Istek, Islem } from './islemler.ts';
import { eleman, kat, metin } from './secim.ts';
import type { Secim } from './secim.ts';

// İstasyonun depodan ve öteki istasyondan istediği hammaddenin yolu: istek, hazırlama, araba, yola çıkış, teslim. Ayrı listedir: yalnız depo
// fabrikasından başlayan dizilerde çekilir, üretim tohumlarının dizileri değişmez.
const DEPO: Hesap = 'ornek.depo';
// İkinci depocu: aynı isteği ve aynı gözü ikisi birden ister.
const MUDUR: Hesap = 'ornek.mudur';
const OPERATOR: Hesap = 'ornek.operator1';
const OPERATOR2: Hesap = 'ornek.operator2';

const depocu = (n: number): Hesap => (n % 3 === 2 ? MUDUR : DEPO);
const yaz = (hesap: Hesap, yol: string, govde?: unknown): Istek => ({ hesap, yontem: 'POST', yol: `/api/stok/${yol}`, ...(govde === undefined ? {} : { govde }) });
const isteginki = (x: MalzemeIstegi, komut: string): string => `malzeme-istekleri/${metin(x.id)}/${komut}`;
const acik = (d: Durum): MalzemeIstegi[] => d.istekler.filter((x) => x.durum === 'acik' || x.durum === 'stok_yok' || x.durum === 'hazirlaniyor');
const depodan = (d: Durum): MalzemeIstegi[] => acik(d).filter((x) => x.kaynakIstasyonId === null);
// Kabul edilen istek hazırlanıyordur; ikinci kabul ve ret onu bulamaz.
const istasyondan = (d: Durum): MalzemeIstegi[] => acik(d).filter((x) => x.kaynakIstasyonId !== null && x.durum !== 'hazirlaniyor');
const hammadde = (d: Durum, suz: (b: Bakiye) => boolean): Bakiye[] =>
  d.bakiyeler.filter((b) => b.malzemeId === d.hammaddeNo && b.statuId === null && b.kalite === 'serbest' && b.miktar - b.yolda > 0 && suz(b));
const DEPO_YERI: readonly string[] = ['raf_gozu', 'kabul', 'zemin'];
const rafta = (d: Durum): Bakiye[] => hammadde(d, (b) => DEPO_YERI.includes(b.konumTur));
// Depocu çoğunlukla istenen kadarını, seyrek olarak azını ya da fazlasını gönderir.
const gidecek = (x: MalzemeIstegi, b: Bakiye, n: number): string => metin(Math.min(b.miktar - b.yolda, n % 3 === 0 ? Math.max(PARCA_BASI, x.miktar - x.giden) : miktarSec(x.miktar, n)));
const istasyonlar = (d: Durum): number[] => [...new Set(d.emirler.flatMap((e) => e.isler).flatMap((i) => (i.istasyonId === null || i.fasonFirmaId !== null ? [] : [i.istasyonId])))];

const istekAc = (d: Durum, kimlik: (ad: string) => string, s: Secim, kaynakIstasyonId: number | null, istasyonId: number, hesap: Hesap): Istek => {
  // Üç istekten ikisi bir iş içindir.
  const e = eleman(s, 1) % 3 === 2 ? null : kat(d.emirler.filter((x) => (x.durum === 'planli' || x.durum === 'basladi') && x.isler.some((i) => i.istasyonId === istasyonId)), Math.floor(eleman(s, 1) / 3));
  return yaz(hesap, 'malzeme-istekleri/ac', {
    malzemeId: d.hammaddeNo, miktar: metin(PARCA_BASI * (1 + (eleman(s, 2) % 6))), istasyonId, kaynakIstasyonId, uretimEmriId: e?.id ?? null, not: null, kaynakKimligi: kimlik('istek'),
  });
};

export const DEPO_ISLEMLERI: readonly Islem[] = [
  {
    ad: 'depodan-iste', uc: 'POST /stok/malzeme-istekleri/ac', agirlik: 5,
    istek({ d, kimlik }, s) {
      const i = kat(istasyonlar(d), eleman(s, 0));
      return i === null ? null : istekAc(d, kimlik, s, null, i, OPERATOR);
    },
  },
  {
    ad: 'istasyondan-iste', uc: 'POST /stok/malzeme-istekleri/ac', agirlik: 2,
    istek({ d, kimlik }, s) {
      const b = kat(hammadde(d, (x) => x.istasyonId !== null), eleman(s, 0));
      const i = kat(istasyonlar(d).filter((x) => x !== b?.istasyonId), eleman(s, 3));
      return b === null || i === null ? null : istekAc(d, kimlik, s, b.istasyonId, i, OPERATOR);
    },
  },
  {
    ad: 'emre-malzeme-hazirla', uc: 'POST /stok/uretim-emirleri/:id/malzeme-hazirla', agirlik: 2,
    istek({ d, kimlik }, s) {
      const e = kat(d.emirler.filter((x) => x.durum === 'planli' || x.durum === 'basladi'), eleman(s, 0));
      return e === null ? null : yaz(depocu(eleman(s, 1)), `uretim-emirleri/${metin(e.id)}/malzeme-hazirla`, { kaynakKimligi: kimlik('hazirla') });
    },
  },
  {
    ad: 'istek-hazirla', uc: 'POST /stok/malzeme-istekleri/:id/hazirla', agirlik: 1,
    istek({ d }, s) {
      const x = kat(depodan(d), eleman(s, 0));
      return x === null ? null : yaz(depocu(eleman(s, 1)), isteginki(x, 'hazirla'), { surum: x.surum });
    },
  },
  {
    ad: 'istek-iptal', uc: 'POST /stok/malzeme-istekleri/:id/iptal-et', agirlik: 1,
    istek({ d }, s) {
      const x = kat(depodan(d), eleman(s, 0));
      return x === null ? null : yaz(depocu(eleman(s, 1)), isteginki(x, 'iptal-et'), { surum: x.surum });
    },
  },
  {
    ad: 'istege-gonder', uc: 'POST /stok/teslimler/gonder', agirlik: 5,
    istek({ d, kimlik }, s) {
      const x = kat(depodan(d), eleman(s, 0)), b = kat(rafta(d), eleman(s, 1));
      return x === null || b === null ? null : yaz(depocu(eleman(s, 3)), 'teslimler/gonder', {
        malzemeId: d.hammaddeNo, miktar: gidecek(x, b, eleman(s, 2)), partiId: b.partiId, statuId: null, kaynak: { konumId: b.konumId }, hedef: { istasyonId: x.istasyonId }, uretimEmriId: x.emirId, istekId: x.id, not: null, kaynakKimligi: kimlik('gonder'),
      });
    },
  },
  {
    // İstek birden çok gözden toplanır.
    ad: 'istege-lotlarla-gonder', uc: 'POST /stok/malzeme-istekleri/:id/lotlarla-gonder', agirlik: 3,
    istek({ d, kimlik }, s) {
      const x = kat(depodan(d), eleman(s, 0)), gozler = rafta(d);
      if (x === null || gozler.length === 0) return null;
      let kalan = Math.max(PARCA_BASI, x.miktar - x.giden);
      const parcalar = [];
      for (let n = 0; n < gozler.length && kalan > 0; n += 1) {
        const b = gozler[(eleman(s, 1) + n) % gozler.length] as Bakiye;
        const miktar = Math.min(kalan, n === 0 ? miktarSec(b.miktar - b.yolda, eleman(s, 2)) : b.miktar - b.yolda);
        parcalar.push({ konumId: b.konumId, partiId: b.partiId, miktar: metin(miktar), okutuldu: true });
        kalan -= miktar;
      }
      return yaz(depocu(eleman(s, 3)), isteginki(x, 'lotlarla-gonder'), { parcalar, kaynakKimligi: kimlik('lotlar') });
    },
  },
  {
    ad: 'arabaya-al', uc: 'POST /stok/sepet/satir-ekle', agirlik: 4,
    istek({ d }, s) {
      // Dörtte biri istekten bağımsız, deponun kendi taşımasıdır.
      const x = eleman(s, 0) % 4 === 3 ? null : kat(depodan(d), eleman(s, 0)), b = kat(rafta(d), eleman(s, 1));
      if (b === null) return null;
      const hedef = kat(istasyonlar(d), eleman(s, 0));
      return yaz(depocu(eleman(s, 3)), 'sepet/satir-ekle', {
        malzemeId: d.hammaddeNo, kaynakKonumId: b.konumId, partiId: b.partiId,
        ...(x === null ? { miktar: metin(miktarSec(b.miktar - b.yolda, eleman(s, 2))), hedef: hedef === null ? null : { istasyonId: hedef } } : { miktar: gidecek(x, b, eleman(s, 2)), istekId: x.id }),
      });
    },
  },
  {
    ad: 'arabadaki-miktari-degistir', uc: 'POST /stok/sepet/satirlar/:id/degistir', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.araba, eleman(s, 0));
      return x === null ? null : yaz(x.hesap, `sepet/satirlar/${metin(x.id)}/degistir`, { miktar: metin(PARCA_BASI * (1 + (eleman(s, 1) % 8))) });
    },
  },
  {
    ad: 'arabadan-cikar', uc: 'POST /stok/sepet/satirlar/:id/sil', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.araba, eleman(s, 0));
      return x === null ? null : yaz(x.hesap, `sepet/satirlar/${metin(x.id)}/sil`);
    },
  },
  {
    ad: 'arabayi-devral', uc: 'POST /stok/sepet/satirlar/:id/devral', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.araba.filter((y) => y.istekId !== null), eleman(s, 0));
      return x === null ? null : yaz(x.hesap === DEPO ? MUDUR : DEPO, `sepet/satirlar/${metin(x.id)}/devral`, { kisiId: x.kisiId });
    },
  },
  {
    ad: 'arabayi-yola-cikar', uc: 'POST /stok/sepet/gonder', agirlik: 4,
    istek({ d, kimlik }, s) {
      const ilk = kat(d.araba, eleman(s, 0));
      if (ilk === null) return null;
      const satirlar = d.araba.filter((x) => x.hesap === ilk.hesap && (eleman(s, 1) % 2 === 0 || x.id === ilk.id));
      // Parçalı bırakma: kalan arabada durur.
      const yarisi = eleman(s, 2) % 4 === 3;
      return yaz(ilk.hesap, 'sepet/gonder', { satirlar: satirlar.map((x) => ({ satirId: metin(x.id), ...(yarisi ? { miktar: metin(miktarSec(x.miktar, 1)) } : {}) })), kaynakKimligi: kimlik('araba') });
    },
  },
  {
    // İstekli araba satırı yola çıkarılır; bu komut deponun kendi içindeki taşımadır.
    ad: 'arabayi-yerine-koy', uc: 'POST /stok/sepet/teslim-et', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.araba, eleman(s, 0)), k = kat(d.konumlar.filter((y) => y.istasyonId === null), eleman(s, 1));
      return x === null || k === null ? null : yaz(x.hesap, 'sepet/teslim-et', { satirHedefleri: [{ satirId: metin(x.id), hedefKonumId: k.id }], aciklama: null });
    },
  },
  {
    ad: 'istek-kabul', uc: 'POST /stok/malzeme-istekleri/:id/kabul-et', agirlik: 3,
    istek({ d, kimlik }, s) {
      const x = kat(istasyondan(d), eleman(s, 0)), b = kat(hammadde(d, (y) => y.istasyonId !== null && y.istasyonId === x?.kaynakIstasyonId), eleman(s, 1));
      const kabul = x === null || b === null ? null : yaz(OPERATOR2, isteginki(x, 'kabul-et'), { surum: x.surum, miktar: gidecek(x, b, eleman(s, 2)), partiId: b.partiId, statuId: null, kaynakKimligi: kimlik('kabul') });
      // Malzeme başka iş için getirilmişse sunucu sorar: kişi kimi zaman vazgeçer, kimi zaman gördüğü iş ve miktarı onaylar.
      return kabul === null || eleman(s, 3) % 2 === 0 ? kabul : { ...kabul, onay: (a) => ({ baskaIsOnayi: liste(a, 'baskaIs').map((y) => ({ uretimEmriId: alan(y, 'uretimEmriId'), miktar: alan(y, 'miktar') })) }) };
    },
  },
  {
    ad: 'istek-reddet', uc: 'POST /stok/malzeme-istekleri/:id/reddet', agirlik: 1,
    istek({ d }, s) {
      const x = kat(istasyondan(d), eleman(s, 0));
      return x === null ? null : yaz(OPERATOR2, isteginki(x, 'reddet'), { surum: x.surum, neden: 'BNZ zorlama' });
    },
  },
];
