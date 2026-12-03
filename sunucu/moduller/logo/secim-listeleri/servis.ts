import { sistemAyariOku } from '../../ayarlar/disari.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import type { OkumaBasarisizligi } from '../kurallar.ts';
import { turuKos } from '../servis.ts';
import type { KopruAdimi, TurOrtami, TurSonucu, TxAcan, Yazici } from '../servis.ts';
import {
  dovizleriAyikla, kurGunu, kurlariAyikla, masrafMerkezleriniAyikla, odemePlanlariniAyikla, projeleriAyikla, SECIM_LISTELERI, secimListesiOkunmaliMi,
} from './kurallar.ts';
import type { Proje, SecimListesi } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4172-2: seçim listeleri ve kurlar yalnız okunur; "Logo bağlantısı" ve "Logo: ödeme planı, masraf merkezi, proje, kur okuması" açıkken.
// Turda eskimiş ilk liste okunur (köprüye aynı anda tek istek); kur günde bir, ötekiler saatte bir; "Şimdi oku" ikisini de beklemez.
export const SOZLUK_AYARI = 'logo.sozluk-okumasi';
// Proje sayfası en çok bu kadar istenir (yardımcı sayfası 500; 100 sayfa 50 000 proje): döngü sonsuz olamaz.
export const PROJE_SAYFA_SINIRI = 100;

type Okunan = { tur: 'basarili'; sayi: number; yaz: Yazici<void> } | { tur: OkumaBasarisizligi['tur']; ileti: string };

async function listeyiOku(kopru: KopruIstemcisi, liste: SecimListesi, simdi: Date): Promise<Okunan> {
  switch (liste) {
    case 'odeme-plani': {
      const r = await kopru.ekOku('/api/Lookup/payplans', odemePlanlariniAyikla);
      return r.tur !== 'basarili' ? r : { tur: 'basarili', sayi: r.veri.length, yaz: (db) => s.odemePlanlariniYaz(db, r.veri, simdi) };
    }
    case 'masraf-merkezi': {
      const r = await kopru.ekOku('/api/Lookup/costcenters', masrafMerkezleriniAyikla);
      return r.tur !== 'basarili' ? r : { tur: 'basarili', sayi: r.veri.length, yaz: (db) => s.masrafMerkezleriniYaz(db, r.veri, simdi) };
    }
    case 'doviz': {
      const r = await kopru.ekOku('/api/Lookup/currencies', dovizleriAyikla);
      return r.tur !== 'basarili' ? r : { tur: 'basarili', sayi: r.veri.length, yaz: (db) => s.dovizleriYaz(db, r.veri, simdi) };
    }
    case 'kur': {
      const r = await kopru.ekOku(`/api/Lookup/exchangeRates?date=${kurGunu(simdi)}`, kurlariAyikla);
      return r.tur !== 'basarili' ? r : { tur: 'basarili', sayi: r.veri.length, yaz: (db) => s.kurlariYaz(db, r.veri, simdi) };
    }
    case 'proje': {
      const hepsi: Proje[] = [];
      let since = '0';
      for (let sayfa = 0; ; sayfa++) {
        if (sayfa >= PROJE_SAYFA_SINIRI) return { tur: 'belirsiz', ileti: 'Logo proje listesi beklenenden uzun; okuma yarıda bırakıldı, ayna değişmedi.' };
        const r = await kopru.ekOku(`/api/Project/list?since=${encodeURIComponent(since)}`, projeleriAyikla);
        if (r.tur !== 'basarili') return r;
        hepsi.push(...r.veri.kayitlar);
        if (r.veri.sonraki === null || r.veri.sonraki === since) break;
        since = r.veri.sonraki;
      }
      return {
        tur: 'basarili', sayi: hepsi.length,
        yaz: async (db) => { await s.projeleriYaz(db, hepsi, simdi); await s.projeOkumasiniBitir(db, simdi, hepsi.length, simdi); },
      };
    }
  }
}

export function secimListesiTuru(vt: TxAcan, o: TurOrtami): Promise<TurSonucu> {
  return turuKos(vt, async (db): Promise<TurSonucu | KopruAdimi> => {
    if ((await sistemAyariOku(db, 'logo.baglanti')) !== true) return { tur: 'kapali' };
    // Anahtar kapalıyken istek atılmaz, günlüğe yazılmaz; yönetim sayfası akışı "kapalı" gösterir.
    if ((await sistemAyariOku(db, SOZLUK_AYARI)) !== true) return { tur: 'bos' };
    const kopru = o.kopru;
    if (kopru === null) return { tur: 'ortam-degiskeni-yok' };
    for (const liste of SECIM_LISTELERI) {
      const okuma = await s.okumaDurumu(db, liste);
      const simdi = o.saat();
      const bellekAdi = `sozluk-${liste}`;
      if (!secimListesiOkunmaliMi(liste, okuma?.sonOkumaAn ?? null, o.bellek.okumaDenemeleri.get(bellekAdi) ?? null, simdi, o.zorlaAni ?? null)) continue;
      return async (): Promise<Yazici<TurSonucu>> => {
        o.bellek.okumaDenemeleri.set(bellekAdi, simdi);
        const r = await listeyiOku(kopru, liste, simdi);
        if (r.tur !== 'basarili') return async () => ({ tur: 'okuma', akis: 'sozluk', sonuc: r.tur, sayi: 0, ileti: `${LISTE_ADI[liste]}: ${r.ileti}` });
        return async (db2) => {
          await r.yaz(db2);
          o.bellek.okumaDenemeleri.delete(bellekAdi);
          return { tur: 'okuma', akis: 'sozluk', sonuc: 'okundu', sayi: r.sayi };
        };
      };
    }
    return { tur: 'bos' };
  });
}

export const LISTE_ADI: Readonly<Record<SecimListesi, string>> = {
  'odeme-plani': 'Ödeme planları', 'masraf-merkezi': 'Masraf merkezleri', doviz: 'Döviz türleri', kur: 'Günlük kurlar', proje: 'Projeler',
};
