import type { Hesap } from '../../hesaplar.ts';
import { alan, liste } from '../senaryolar/uretim.ts';
import type { Istek, Islem, Oku } from './islemler.ts';
import type { SatisSatiri } from './durum.ts';
import { adetSec, eleman, kat, metin } from './secim.ts';

// Biten ürünün yola çıkışı ve bu sırada değişen sipariş. Ayrı listedir: yalnız işi bitmiş fabrikadan başlayan dizilerde çekilir (`sevk-dunyasi.ts`),
// üretim tohumlarının dizileri değişmez.
const MUDUR: Hesap = 'ornek.mudur';
const DEPO: Hesap = 'ornek.depo';
const GEREKCE = 'ORN zorlama koşusu';

const depo = (yol: string, govde?: unknown): Istek => ({ hesap: DEPO, yontem: 'POST', yol: `/api/sevkiyat/${yol}`, ...(govde === undefined ? {} : { govde }) });
// Kişi fazlayı her dört seferden birinde kabul etmez.
const fazlaOnayi = (s: number): Pick<Istek, 'onay'> => (s % 4 === 3 ? {} : {
  onay: (a) => ({ fazlaOnayi: liste(a, 'fazlaSevk').map((f) => ({ satirId: alan(f, 'satirId'), takvimId: alan(f, 'takvimId'), fazla: alan(f, 'fazla') })) }),
});
const siparis = (hesap: Hesap, x: SatisSatiri, komut: string, ek: Record<string, unknown> = {}): Istek =>
  ({ hesap, yontem: 'POST', yol: `/api/siparisler/${metin(x.siparisId)}/${komut}`, govde: { surum: x.surum, ...ek } });

// Sipariş formu kaydı bütünüyle geri gönderir; kişinin değiştirdiği yalnız adettir.
const BASLIK = ['firmaId', 'musteriSiparisNo', 'siparisTarihi', 'termin', 'paraBirimi', 'kdvOrani', 'odemeKosulu', 'aciklama', 'surum'] as const;
const KALEM = ['id', 'malzemeNo', 'birimFiyat', 'termin', 'aciklama', 'karsilama'] as const;
const yeniSurum = (x: SatisSatiri, adet: number) => async (oku: Oku): Promise<unknown> => {
  const k = await oku(`/api/siparisler/${metin(x.siparisId)}`);
  return {
    ...Object.fromEntries(BASLIK.map((a) => [a, alan(k, a)])), gerekce: GEREKCE,
    satirlar: liste(k, 'satirlar').map((s) => ({ ...Object.fromEntries(KALEM.map((a) => [a, alan(s, a)])), miktar: alan(s, 'id') === x.satirId ? metin(adet) : alan(s, 'miktar') })),
  };
};

export const SEVK_ISLEMLERI: readonly Islem[] = [
  {
    ad: 'plana-al', uc: 'POST /sevkiyat/tum-isler/plana-al', agirlik: 2,
    istek({ d, bugun }, s) {
      const x = kat([...d.emirler.filter((e) => e.durum === 'bitti').map((e) => `urun:${metin(e.id)}`), ...d.bekleyenler.filter((b) => b.isId === null).map((b) => `kalem:${metin(b.id)}`)], eleman(s, 0));
      return x === null ? null : { ...depo('tum-isler/plana-al', { anahtarlar: [x], tarih: bugun, erkenGerekce: GEREKCE }), ...fazlaOnayi(eleman(s, 1)) };
    },
  },
  {
    ad: 'bekleyeni-bol', uc: 'POST /sevkiyat/bekleyenler/:id/bol', agirlik: 2,
    istek({ d }, s) {
      const x = kat(d.bekleyenler.filter((b) => b.isId === null && b.adet > 1), eleman(s, 0));
      return x === null ? null : depo(`bekleyenler/${metin(x.id)}/bol`, { adet: metin(adetSec(x.adet - 1, eleman(s, 1))) });
    },
  },
  {
    ad: 'bekleyeni-kaldir', uc: 'POST /sevkiyat/bekleyenler/:id/kaldir', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.bekleyenler.filter((b) => b.isId === null), eleman(s, 0));
      return x === null ? null : depo(`bekleyenler/${metin(x.id)}/kaldir`);
    },
  },
  {
    ad: 'sevk-isini-iptal-et', uc: 'POST /sevkiyat/isler/:id/iptal-et', agirlik: 2,
    istek({ d }, s) {
      const x = kat(d.sevkler, eleman(s, 0));
      return x === null ? null : depo(`isler/${metin(x.id)}/iptal-et`);
    },
  },
  {
    ad: 'sevk-sonucu-yaz', uc: 'POST /sevkiyat/isler/:id/durum', agirlik: 4,
    istek({ d, bugun }, s) {
      const x = kat(d.sevkler, eleman(s, 0));
      return x === null ? null : depo(`isler/${metin(x.id)}/durum`, { durum: ['tamamlandi', 'havuzda', 'tamamlandi', 'yapilamadi', 'yolda'][eleman(s, 1) % 5], tarih: bugun, not: null });
    },
  },
  {
    ad: 'tasimayi-degistir', uc: 'POST /sevkiyat/kalemler/:id/tasima', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.bekleyenler, eleman(s, 0));
      return x === null ? null : depo(`kalemler/${metin(x.id)}/tasima`, { tasima: eleman(s, 1) % 2 === 0 ? 'firma' : 'biz' });
    },
  },
  {
    ad: 'siparis-adedi', uc: 'POST /siparisler/:id/yeni-surum', agirlik: 5,
    istek({ d }, s) {
      const onayli = d.satisSatirlari.filter((y) => y.durum === 'onayli');
      // Depodan çıkmışı olan sipariş önce gelir: adet ancak onda sınıra dayanır.
      const cikan = (y: SatisSatiri): number => d.bekleyenler.filter((b) => b.depoda && b.satisSatiriId === y.satirId).reduce((t, b) => t + b.adet, 0);
      const cikmisi = onayli.filter((y) => cikan(y) > 0);
      const x = kat(cikmisi.length > 0 && eleman(s, 3) % 4 !== 0 ? cikmisi : onayli, eleman(s, 0));
      if (x === null) return null;
      const n = eleman(s, 2);
      const adet = cikan(x) > 1 && n % 2 === 0 ? cikan(x) - (n % 4 === 0 ? 1 : 0) : eleman(s, 1) % 3 === 0 ? x.miktar + adetSec(x.miktar, n) : adetSec(x.miktar, n);
      return adet === x.miktar ? null : { hesap: MUDUR, yontem: 'POST', yol: `/api/siparisler/${metin(x.siparisId)}/yeni-surum`, govdeKur: yeniSurum(x, adet), onay: (a) => ({ adetOnayi: alan(alan(a, 'adetEtkisi'), 'ozet') }) };
    },
  },
  {
    ad: 'siparis-kapat', uc: 'POST /siparisler/:id/kapat', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.satisSatirlari.filter((y) => y.durum === 'onayli'), eleman(s, 0));
      return x === null ? null : siparis(MUDUR, x, 'kapat', { neden: GEREKCE });
    },
  },
  {
    ad: 'siparis-iptal', uc: 'POST /siparisler/:id/iptal', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.satisSatirlari.filter((y) => y.durum !== 'iptal'), eleman(s, 0));
      return x === null ? null : siparis(MUDUR, x, 'iptal', { neden: GEREKCE });
    },
  },
  {
    ad: 'siparis-onayini-geri-al', uc: 'POST /siparisler/:id/onay-geri-al', agirlik: 1,
    istek({ d }, s) {
      const x = kat(d.satisSatirlari.filter((y) => y.durum === 'onayli'), eleman(s, 0));
      return x === null ? null : siparis(MUDUR, x, 'onay-geri-al', { neden: GEREKCE });
    },
  },
  {
    ad: 'siparis-onayla', uc: 'POST /siparisler/:id/onayla', agirlik: 4,
    istek({ d }, s) {
      const x = kat(d.satisSatirlari.filter((y) => y.durum === 'taslak'), eleman(s, 0));
      return x === null ? null : siparis(MUDUR, x, 'onayla');
    },
  },
];
