import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import type { TurOrtami, TurSonucu, Yazici } from '../servis.ts';
import { LISTE_TAZELEME_MS, listeOkunmaliMi } from '../kurallar.ts';
import type { CrmSonucu } from '../kurallar.ts';
import { cariAynasi, listeOkumasi, listeOkumasiYaz } from '../sorgular.ts';
import { cariAnahtari, crmKodListesiniAyikla, crmListesiNedeni, topluCrmDurumlari, ucYardimcidaYok } from './kurallar.ts';
import type { CariCrmSatiri } from './kurallar.ts';
import * as s from './sorgular.ts';

export const CRM_LISTESI_YOLU = '/api/Arp/crmCodes';
// Yardımcıda uç yoksa ya da liste boş geldiyse bir tazeleme süresi beklenir; tur bunu her seferinde denemesin. "Şimdi oku" beklemez.
const SONUCSUZ = 'cari-crm-sonucsuz';

// Cari ve ambar listesiyle aynı turda, onlardan sonra okunur. null: sırası gelmedi.
export async function crmListesiAdimi(db: Db, o: TurOrtami, kopru: KopruIstemcisi): Promise<(() => Promise<Yazici<TurSonucu>>) | null> {
  const simdi = o.saat();
  const okuma = await listeOkumasi(db, 'cari-crm');
  if (!listeOkunmaliMi(okuma?.sonOkumaAn ?? null, o.bellek.okumaDenemeleri.get('cari-crm') ?? null, simdi, o.zorlaAni ?? null)) return null;
  const sonucsuz = o.bellek.okumaDenemeleri.get(SONUCSUZ);
  const istendi = sonucsuz !== undefined && o.zorlaAni != null && o.zorlaAni.getTime() > sonucsuz.getTime();
  if (sonucsuz && !istendi && simdi.getTime() - sonucsuz.getTime() < LISTE_TAZELEME_MS) return null;
  const baslangic = await s.okumaBaslangici(db);
  return async () => {
    o.bellek.okumaDenemeleri.set('cari-crm', o.saat());
    const r = await kopru.ekOku(CRM_LISTESI_YOLU, crmKodListesiniAyikla);
    if (ucYardimcidaYok(r)) {
      // Uç yokken saklanan durum da "son okuma" da değişmez; ekran nedenini söyler, günlüğe her saat hata yazılmaz.
      o.bellek.okumaDenemeleri.set(SONUCSUZ, o.saat());
      return async () => ({ tur: 'bos' });
    }
    if (r.tur !== 'basarili') return async () => ({ tur: 'okuma', akis: 'cari-crm', sonuc: r.tur, sayi: 0, ileti: r.ileti });
    if (r.veri.length === 0) {
      // Boş liste okuma kazası olabilir: bütün carileri "yok" yapmaz.
      o.bellek.okumaDenemeleri.set(SONUCSUZ, o.saat());
      return async () => ({ tur: 'okuma', akis: 'cari-crm', sonuc: 'okundu', sayi: 0 });
    }
    const kodlar = r.veri;
    return async (db2) => {
      const satirlar = topluCrmDurumlari((await cariAynasi(db2)).map((c) => c.kod), kodlar);
      await s.durumlariYaz(db2, satirlar, baslangic);
      await s.listedenDusenleriSil(db2, satirlar.map((x) => x.kod), baslangic);
      await listeOkumasiYaz(db2, 'cari-crm', o.saat(), kodlar.length);
      return { tur: 'okuma', akis: 'cari-crm', sonuc: 'okundu', sayi: kodlar.length };
    };
  };
}

export const crmOkumaBaslangici = s.okumaBaslangici;

// Tek firma okuması durumu tazeler; okunamayan sonuç bilineni silmez.
export async function okunanCrmSakla(db: Db, okunan: readonly { kod: string; durum: CrmSonucu['durum'] }[], baslangic: string): Promise<void> {
  const satirlar = new Map<string, CariCrmSatiri>();
  for (const x of okunan) {
    const kod = cariAnahtari(x.kod);
    if (kod !== null && x.durum !== 'okunamadi') satirlar.set(kod, { kod, crm: x.durum === 'var' });
  }
  await s.durumlariYaz(db, [...satirlar.values()], baslangic);
}

export interface LogodakiCariCrm { neden: string | null; sonOkuma: string | null; durumlar: ReadonlyMap<string, 'var' | 'yok'> }

// Ters yöndeki bağ: müşteri-tedarikçi logoyu ithal edemez, sunucu/kablolama bağlar. Yalnız saklananı okur, yardımcıya gitmez; yetki denetlemez.
// Haritanın anahtarı sorulan koddur; haritada olmayan kod bilinmiyordur.
export async function logodakiCariCrm(db: Db, kodlar: readonly string[]): Promise<LogodakiCariCrm> {
  const okuma = await listeOkumasi(db, 'cari-crm');
  const neden = crmListesiNedeni({
    baglantiAcik: (await sistemAyariOku(db, 'logo.baglanti')) === true,
    listeAcik: (await sistemAyariOku(db, 'logo.liste-okumasi')) === true,
    okundu: okuma !== null,
  });
  const durumlar = new Map<string, 'var' | 'yok'>();
  if (neden !== null || okuma === null) return { neden, sonOkuma: null, durumlar };
  const anahtarlar = new Map(kodlar.flatMap((k) => { const a = cariAnahtari(k); return a === null ? [] : [[k, a] as const]; }));
  const crm = new Map((await s.durumlariOku(db, [...new Set(anahtarlar.values())])).map((x) => [x.kod, x.crm]));
  for (const [kod, a] of anahtarlar) {
    const v = crm.get(a);
    if (v !== undefined) durumlar.set(kod, v ? 'var' : 'yok');
  }
  return { neden, sonOkuma: okuma.sonOkumaAn.toISOString(), durumlar };
}
