import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { malzemeIstekleriSorgusu, toplamalarSorgusu, type IslerCevabi, type IsSatiri, type IsTuru } from '#paylasilan/sozlesme/stok.ts';
import {
  IS_KAYNAK_TURLERI, defterIsi, isKaynagiOkunurMu, isleriBirlestir, istekDepoIsiMi, istekIsi, panoIsleri, sayimFarkiIsi, sayimIsi, sevkIsi, siparisIsi,
  teslimIsi, toplamaIsi, type IsKaynagi,
} from '../kurallar.ts';
import { acikSiparisSatirlari } from './giris.ts';
import { depoSevkListesi } from './dis-akis.ts';
import { sayimFarklari } from './hareket.ts';
import { isKutusu, sayimBekleyenler } from './pano.ts';
import { rafaIsleri } from './rafa.ts';
import { defterFarklari } from './refakat.ts';
import { malzemeIstekleriListesi, teslimKutusu } from './teslim.ts';
import { toplamaListesi } from './toplama.ts';

// Kaynak listeden bir sayfada okunan en çok satır; çip sayısı bu kadarı aşarsa kaynağın kendi toplamına dayanmaz, sayılan kadardır.
const OKUMA_SINIRI = 200;
type Okuyucu = (db: Db, k: Kullanici) => Promise<IsSatiri[]>;
// Kaynak sırası tablonun okuma sırasıdır; her kaynak var olan servisin okumasıdır (yetki ve kapsam süzgeci onun içinde).
export const IS_OKUYUCULARI: Record<IsKaynagi, Okuyucu> = {
  siparis: async (db) => (await acikSiparisSatirlari(db)).satirlar.map((a) => siparisIsi({ ...a, isEmriId: a.isEmriId ?? null, emirNo: a.emirNo ?? null }, tesisGunu(Date.now()))),
  sevk: async (db) => (await depoSevkListesi(db)).satirlar.map(sevkIsi),
  rafa: (db) => rafaIsleri(db),
  istek: async (db, k) => {
    const l: IsSatiri[] = [];
    for (const durum of ['acik', 'stok_yok'] as const) {
      const c = await malzemeIstekleriListesi(db, k, malzemeIstekleriSorgusu.parse({ durum, sayfaBoyu: OKUMA_SINIRI }));
      l.push(...c.satirlar.filter(istekDepoIsiMi).map(istekIsi));
    }
    return l;
  },
  toplama: async (db, k) => (await toplamaListesi(db, k, toplamalarSorgusu.parse({ durum: 'topluyor', sayfaBoyu: OKUMA_SINIRI }))).satirlar.map(toplamaIsi),
  // Gelenler yalnız yoldaki teslimdir (sorgu durum = 'yolda'); alınan teslim kaynakta düşer.
  teslim: async (db, k) => (await teslimKutusu(db, k)).gelenler.map(teslimIsi),
  sayim: async (db) => { const s = await sayimBekleyenler(db); return s.gozler.map((g) => sayimIsi(g, s.gun)); },
  'sayim-farki': async (db) => (await sayimFarklari(db)).farklar.filter((f) => f.durum === 'bekliyor').map(sayimFarkiIsi),
  defter: async (db) => { const d = await defterFarklari(db); return d.karsilastirma === null ? [] : d.farklar.map((f) => defterIsi(f, d.karsilastirma!.zaman)); },
  pano: async (db, k) => panoIsleri(await isKutusu(db, k.islemler, k.id)),
};

// Okunamayan kaynak bütün ucu düşürmez: türü "okunamadı" listesine girer, öteki kaynakların satırları gelir; sıfır uydurulmaz.
// Okuma transaction'ında ara nokta yoktur: veritabanı hatası transaction'ı iptal eder, sonraki kaynaklar da okunamadı diye gelir.
export async function isler(db: Db, k: Kullanici, okuyucular: Record<IsKaynagi, Okuyucu> = IS_OKUYUCULARI, gunluk?: Gunluk): Promise<IslerCevabi> {
  const parcalar: { satirlar: IsSatiri[] }[] = [];
  const okunamayanlar: IsTuru[] = [];
  for (const kaynak of Object.keys(okuyucular) as IsKaynagi[]) {
    if (!isKaynagiOkunurMu(kaynak, k.islemler)) continue;
    try {
      parcalar.push({ satirlar: await okuyucular[kaynak](db, k) });
    } catch (hata) {
      gunluk?.uyar(`stok işleri: ${kaynak} okunamadı`, hata);
      okunamayanlar.push(...IS_KAYNAK_TURLERI[kaynak]);
    }
  }
  return isleriBirlestir(parcalar, okunamayanlar, k.islemler);
}
