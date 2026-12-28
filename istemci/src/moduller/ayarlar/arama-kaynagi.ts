import type { AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { ayarEkranlari, type AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import type { AramaKaynagi, YerAra } from '../../ortak/rota/arama-yeri.ts';
import { api } from '../../ortak/veri/api.ts';
import { ayarAra, dizinKur } from './ayar-arama.ts';
import { gorunenBolumler, secimSorgusu, yerlestir } from './yerlesim.ts';

// Paletin öteki sonuçları ayarların altında kalmasın.
const EN_COK_KONU = 3;
const EN_COK_AYAR = 5;
// Tek harf bütün ayarları getirir.
const EN_KISA = 2;

const adres = (secim: Parameters<typeof secimSorgusu>[0]): `/${string}` => `/ayarlar?${new URLSearchParams(secimSorgusu(secim)).toString()}`;

// Sistem Ayarları'ndaki aramanın aynısı: aynı dizin, aynı sıra. Dizin sunucunun verdiği listeden kurulur ve değer taşımaz.
export function ayarKaynagi(ekranlar: readonly AyarEkrani[]): AramaKaynagi {
  const araKur = (ayarlar: AyarlarCevabi['ayarlar'], islemler: readonly string[]): YerAra => {
    const yerlesim = yerlestir(ayarlar, ekranlar);
    const dizin = dizinKur(ayarlar, yerlesim.yer, gorunenBolumler(yerlesim.bolumler, islemler, ekranlar));
    const adlar = new Map(ayarlar.map((a) => [a.anahtar, a.baslik]));
    return (metin) => {
      if (metin.trim().length < EN_KISA) return [];
      const { konular, ayarlar: bulunan } = ayarAra(metin, dizin);
      return [
        ...konular.slice(0, EN_COK_KONU).map(({ bolum, konu }) => ({
          anahtar: `konu#${konu.anahtar}`, baslik: konu.ad, ust: bolum.ad, yol: adres({ bolum: bolum.anahtar, konu: konu.anahtar }), simge: bolum.simge,
        })),
        ...bulunan.slice(0, EN_COK_AYAR).map(({ anahtar, yer }) => ({
          anahtar: `ayar#${anahtar}`, baslik: adlar.get(anahtar) ?? anahtar, ust: yer.bolum.ad, yol: adres({ bolum: null, ayar: anahtar }), simge: yer.bolum.simge,
        })),
      ];
    };
  };
  return {
    sayfa: '/ayarlar',
    // Ayar listesi `ayarlar.yaz` ister: işlemi olmayana istek gitmez, yalnız görebildiği konular bulunur.
    hazirla: (islemler) => ({
      ilk: araKur([], islemler),
      tam: islemler.includes('ayarlar.yaz') ? api.get<AyarlarCevabi>('/ayarlar').then(({ ayarlar }) => araKur(ayarlar, islemler)) : null,
    }),
  };
}

export const aramaKaynagi = ayarKaynagi(ayarEkranlari);
