import type { Hesap } from '../../hesaplar.ts';
import { alan, liste } from '../senaryolar/uretim.ts';
import { PARCA_BASI } from './dunya.ts';
import type { AlisSatiri, GelenMal } from './durum.ts';
import type { Istek, Islem, Oku } from './islemler.ts';
import { adetSec, eleman, kat, metin } from './secim.ts';

// Sipariş edilen malın gelişi, giriş kontrolü ve bu sırada değişen sipariş. Ayrı listedir: yalnız malı beklenen fabrikadan başlayan dizilerde
// çekilir (`alis-dunyasi.ts`), üretim tohumlarının dizileri değişmez.
const DEPO: Hesap = 'ornek.depo';
const SATIN_ALMA: Hesap = 'ornek.satinalma';
const MUDUR: Hesap = 'ornek.mudur';
const KALITE: Hesap = 'ornek.kalite';
const GEREKCE = 'ORN zorlama koşusu';

const talep = (hesap: Hesap, x: { talepId: string }, komut: string, govde: unknown): Istek => ({ hesap, yontem: 'POST', yol: `/api/satin-alma-talepleri/${x.talepId}/${komut}`, govde });
// Kişi fazlayı her dört seferden birinde kabul etmez.
const kabulOnayi = (s: number): Pick<Istek, 'onay'> => (s % 4 === 3 ? {} : {
  onay: (a) => ({
    ...(alan(a, 'kabulAsimi') === undefined ? {} : { asimOnayi: liste(a, 'kabulAsimi').map((f) => ({ siparisSatirId: alan(f, 'siparisSatirId'), fazla: alan(f, 'fazla'), tekrar: alan(f, 'tekrar') })) }),
    ...(alan(a, 'olagandisiMiktar') === undefined ? {} : { miktarOnayi: liste(a, 'olagandisiMiktar').map((f) => ({ malzemeId: alan(f, 'malzemeId'), miktar: alan(f, 'miktar') })) }),
  }),
});
const parti = (no: string): Record<string, unknown> => ({ tedarikciPartiNo: no.slice(0, 40), dokumNo: null, sertifikaNo: null });
// Kalan miktarın çevresi: tamamı, eksiği ve fazlası. Siparişi dolmuş satıra gelen mal bütünüyle fazladır.
const gelecek = (x: AlisSatiri, n: number): string => metin(adetSec(Math.max(1, (x.miktar - x.gelen) / PARCA_BASI), n) * PARCA_BASI);
const miktarBol = (x: GelenMal, n: number): { kabul: number; hatali: number } => {
  const hatali = n % 5 === 0 ? 0 : n % 5 === 1 ? x.miktar : Math.min(x.miktar, adetSec(x.miktar / PARCA_BASI / 2, n) * PARCA_BASI);
  return { kabul: x.miktar - hatali, hatali };
};
// Kararın siparişe etkisi yalnız reddedilen siparişli malda sorulur.
const kararGovdesi = (x: GelenMal, n: number, ncrKimlik: string): Record<string, unknown> => {
  const karar = ['red', 'red', 'sartli_kabul', 'red', 'kabul'][n % 5];
  return { karar, ncrKimlik, ciddiyet: 'Minör', not: GEREKCE, ...(karar === 'red' && x.siparisSatirId !== null ? { yenisiBeklenir: n % 2 === 0 } : {}) };
};

// Sipariş formu bütün satırları son hâliyle gönderir; kişinin değiştirdiği yalnız bir satırın miktarıdır.
const degisenSiparis = (x: AlisSatiri, miktar: string) => async (oku: Oku): Promise<unknown> => {
  const t = liste(await oku('/api/satin-alma-acilis'), 'talepler').find((y) => alan(y, 'id') === x.talepId);
  const s = liste(t, 'karar', 'siparisler').find((y) => alan(y, 'teklifId') === x.teklifId);
  return {
    teklifId: x.teklifId, gerekce: GEREKCE, teyitKisi: '', teyitTarihi: null, surum: alan(t, 'surum'),
    satirlar: liste(s, 'satirlar').map((y) => ({
      kalemId: alan(y, 'kalemId'), miktar: alan(y, 'kalemId') === x.kalemId ? miktar : alan(y, 'miktar'), birim: alan(y, 'birim'), birimFiyat: x.birimFiyat, beklenenTeslim: alan(y, 'beklenenTeslim') ?? null, notlar: alan(y, 'notlar') ?? '', iptal: false,
    })),
    baslik: { vadeGun: x.vadeGun, kdvOrani: alan(s, 'kdvOrani') ?? null, teslimYeri: alan(s, 'teslimYeri') ?? '', tedarikciNotu: alan(s, 'tedarikciNotu') ?? '', icNot: alan(s, 'icNot') ?? '' },
  };
};

export const ALIS_ISLEMLERI: readonly Islem[] = [
  {
    ad: 'siparisli-kabul', uc: 'POST /stok/mal-kabul', agirlik: 24,
    istek({ d, kimlik }, s) {
      const x = kat(d.alisSatirlari, eleman(s, 0));
      if (x === null) return null;
      const satir = { malzemeId: d.hammaddeNo, siparisSatirId: x.id };
      // Dört belgeden biri aynı siparişi iki lotta getirir.
      const lotlar = eleman(s, 3) % 4 === 0 ? [eleman(s, 1), eleman(s, 2)] : [eleman(s, 1)];
      return {
        hesap: DEPO, yontem: 'POST', yol: '/api/stok/mal-kabul', ...kabulOnayi(eleman(s, 2)),
        govde: { tur: 'satin_alma', irsaliyeNo: kimlik('irs').slice(0, 30), satirlar: lotlar.map((n) => ({ ...satir, miktar: gelecek(x, n), parti: parti(kimlik('tp')) })) },
      };
    },
  },
  {
    ad: 'kabulu-duzelt', uc: 'POST /stok/mal-kabuller/:id/duzelt', agirlik: 8,
    istek({ d }, s) {
      const x = kat(d.gelenMallar, eleman(s, 0));
      if (x === null) return null;
      const satirlar = d.gelenMallar.filter((y) => y.belgeId === x.belgeId).map((y) => ({
        malzemeId: d.hammaddeNo, parti: parti(y.tedarikciPartiNo), ...(y.siparisSatirId === null ? {} : { siparisSatirId: y.siparisSatirId }),
        // Sıfır yazılan satır hiç gelmemiş sayılır.
        miktar: metin(y.id !== x.id ? y.miktar : eleman(s, 1) % 6 === 5 ? 0 : adetSec(y.miktar / PARCA_BASI, eleman(s, 1)) * PARCA_BASI),
      }));
      return { hesap: MUDUR, yontem: 'POST', yol: `/api/stok/mal-kabuller/${metin(x.belgeId)}/duzelt`, govde: { satirlar }, ...kabulOnayi(eleman(s, 2)) };
    },
  },
  {
    ad: 'giris-kontrolu', uc: 'POST /kalite-merkezi/giris/:malKabulSatirId/gkk', agirlik: 20,
    istek({ d, kimlik }, s) {
      const x = kat(d.gelenMallar.filter((y) => y.gkk === 'bekliyor'), eleman(s, 0));
      if (x === null) return null;
      const m = miktarBol(x, eleman(s, 1));
      return {
        hesap: KALITE, yontem: 'POST', yol: `/api/kalite-merkezi/giris/${metin(x.id)}/gkk`,
        govde: { kabul: metin(m.kabul), hatali: metin(m.hatali), not: GEREKCE, ...(m.hatali > 0 && eleman(s, 2) % 2 === 0 ? { karar: kararGovdesi(x, eleman(s, 3), kimlik('ncr')) } : {}) },
      };
    },
  },
  {
    ad: 'giris-karari', uc: 'POST /kalite-merkezi/giris/:malKabulSatirId/karar', agirlik: 14,
    istek({ d, kimlik }, s) {
      const x = kat(d.gelenMallar.filter((y) => y.gkk === 'karar'), eleman(s, 0));
      return x === null ? null : { hesap: KALITE, yontem: 'POST', yol: `/api/kalite-merkezi/giris/${metin(x.id)}/karar`, govde: kararGovdesi(x, eleman(s, 1), kimlik('ncr')) };
    },
  },
  {
    ad: 'alis-miktari', uc: 'POST /satin-alma-talepleri/:id/siparis-degistir', agirlik: 8,
    istek({ d }, s) {
      const x = kat(d.alisSatirlari, eleman(s, 0));
      if (x === null) return null;
      const n = eleman(s, 1);
      // Üçte birinde miktar gelen mala, altına ya da üstüne çekilir; ötekilerde siparişin çevresindedir.
      const adet = n % 3 === 0 && x.gelen > PARCA_BASI ? x.gelen / PARCA_BASI + ((n % 9) / 3 - 1) : adetSec(x.miktar / PARCA_BASI, n) + (n % 3 === 1 ? Math.ceil(x.miktar / PARCA_BASI / 2) : 0);
      return adet <= 0 || adet * PARCA_BASI === x.miktar ? null : { hesap: SATIN_ALMA, yontem: 'POST', yol: `/api/satin-alma-talepleri/${x.talepId}/siparis-degistir`, govdeKur: degisenSiparis(x, metin(adet * PARCA_BASI)) };
    },
  },
  {
    ad: 'alis-degisikligini-karara-bagla', uc: 'POST /satin-alma-talepleri/:id/siparis-onerisi-karari', agirlik: 12,
    istek({ d }, s) {
      const x = kat(d.alisOnerileri, eleman(s, 0));
      return x === null ? null : talep(MUDUR, x, 'siparis-onerisi-karari', { sonuc: eleman(s, 1) % 4 === 3 ? 'ret' : 'onay', notlar: GEREKCE, surum: x.surum });
    },
  },
];
