import { isDeepStrictEqual } from 'node:util';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { bekleyenEmirler, emirAdimlari, isEmriOzeti, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { anaFarkVar, elleMi, GONDERIM_KIPI_AYARI, gonderimFarklari, kendiligindenKapanirMi } from '../elle-gonderim/kurallar.ts';
import { farkYaz } from '../elle-gonderim/sorgular.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import { hedefKayit } from '../kapatma/kurallar.ts';
import { kayitlariOku } from '../kapatma/servis.ts';
import { acikKapatmalar, baskasindaMi, kapatilanlar } from '../kapatma/sorgular.ts';
import {
  acikIsMi, type AynaSatiri, eskiBicimOzetMi, gecmisSayimParametreleri, geriCekilmeMs, GONDERIM_TUR_SINIRI, isEmriDurumuOku, kirp, OKUMA_METOTLARI, PROJE_AYARI, SURE_AYARI,
} from '../kurallar.ts';
import { satirGondericisi } from '../satir-guncelleme.ts';
import { engel, farkGunu, gidecekIsEmirleri, gonderimDegeri, type GonderimSonucu, hataMetni, okumaCagrisi, sonucYaz, turBasi, type TurOrtami } from '../servis.ts';
import { smartesTarihi } from '../soap.ts';
import { gidenDenemesiYaz, gidenSatirlari, type GidenSatiri } from '../sorgular.ts';
import { acilmisOlabilir, BEKLETME_AYARI, type BekletmeIzi, CALISMA_BEKLEMESI_MS, CALISMA_SURUYOR, denenirMi, ZATEN_BITMIS, ZATEN_PASIF } from './kurallar.ts';
import { bekletmedeBitenler, bekletmeHatasi, bekletmeIzleri, bekletmeIziSil, bekletmeKapatiyor, bekletmeKapatti } from './sorgular.ts';

const SAAT = 3_600_000;
interface Is { g: GidenSatiri; iz: BekletmeIzi | undefined; kapat: boolean }

async function isleriBul(db: Db, simdi: Date): Promise<Is[]> {
  const yansir = await sistemAyariOku(db, BEKLETME_AYARI) === true;
  const izler = await bekletmeIzleri(db);
  if (!yansir && izler.size === 0) return [];
  const bugun = smartesTarihi(simdi).slice(0, 10);
  const sureAcik = await sistemAyariOku(db, SURE_AYARI) === true;
  const elle = elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
  const liste = await gidecekIsEmirleri(db, bugun, sureAcik, await sistemAyariOku(db, PROJE_AYARI) === true);
  const idler = liste.map((a) => a.isEmriId);
  await eskiyenIzleriSil(db, izler, new Map(liste.map((a) => [a.isEmriId, a.beklemede])));
  const gidenler = new Map((await gidenSatirlari(db, idler)).map((g) => [g.isEmriId, g]));
  const kisininKapattigi = new Set([...(await kapatilanlar(db, idler)).keys(), ...(await acikKapatmalar(db, idler)).map((k) => k.isEmriId)]);
  const [kapanacak, acilacak]: [Is[], Is[]] = [[], []];
  for (const a of liste) {
    const g = gidenler.get(a.isEmriId);
    const iz = izler.get(a.isEmriId);
    // Elle eşlenen kaydı CORE kapatmaz, 16.12'nin numarasız kaydı eşleşene dek değişmez.
    if (g === undefined || g.smartesId !== null || (g.ozet === null && !(a.beklemede && acilmisOlabilir(g))) || eskiBicimOzetMi(g.ozet) || kisininKapattigi.has(a.isEmriId)) continue;
    if (a.beklemede) {
      if (yansir && g.durum !== 'kapandi' && denenirMi(iz, simdi)) kapanacak.push({ g, iz, kapat: true });
      continue;
    }
    if (iz?.kapatti == null || g.ozet === null) continue;
    // Beklerken adedi, stoğu ya da operasyonu değişen iş eski değeriyle açılmaz: gönderilince yeni değeriyle açılır.
    const farklar = gonderimFarklari(g.ozet, gonderimDegeri(a, g, bugun, sureAcik, elle).ozet, a.baslangicPlanli, farkGunu);
    if (anaFarkVar(farklar)) { if (!isDeepStrictEqual(farklar, g.fark)) await farkYaz(db, a.isEmriId, farklar); }
    else if (denenirMi(iz, simdi)) acilacak.push({ g, iz, kapat: false });
  }
  return [...kapanacak, ...acilacak];
}

// Çağrısı atılmadan bekletmesi kalkan adımın nedeni ve biten ya da iptal edilen adımın izi silinir: iptali geri alınan iş kendiliğinden açılmaz.
async function eskiyenIzleriSil(db: Db, izler: Map<number, BekletmeIzi>, listede: ReadonlyMap<number, boolean>): Promise<void> {
  const eskiyen = [...izler].flatMap(([id, iz]) => (iz.kapatti === null && listede.get(id) !== true ? [id] : []));
  const disarida = [...izler.keys()].filter((id) => !listede.has(id) && !eskiyen.includes(id));
  if (disarida.length > 0) {
    const emirler = [...new Set([...(await isEmriOzetleri(db, disarida)).values()].map((x) => x.uretimEmriId))];
    const adimlar = new Map((await emirAdimlari(db, emirler)).map((a) => [a.isEmriId, a]));
    eskiyen.push(...disarida.filter((id) => kendiligindenKapanirMi(adimlar.get(id))));
    // SmartES'te pasif duran iş, adım bitince orada da bitmiş olarak kapanır.
    await bekletmedeBitenler(db, disarida.filter((id) => izler.get(id)?.kapatti != null && adimlar.get(id)?.durum === 'tamam'));
  }
  await bekletmeIziSil(db, eskiyen);
  for (const id of eskiyen) izler.delete(id);
}

// Tur birçok çağrı sürer: iz yazılırken adım hâlâ beklemede ve kayıt hâlâ CORE'un açık kaydı mı.
async function kapatmayiYaz(db: Db, isEmriId: number, zaman: Date): Promise<boolean> {
  if (!await halaAyni(db, isEmriId, true)) return false;
  await bekletmeKapatiyor(db, isEmriId, zaman);
  return true;
}
async function halaAyni(db: Db, isEmriId: number, beklemede: boolean): Promise<boolean> {
  const [g] = await gidenSatirlari(db, [isEmriId], true);
  const o = await isEmriOzeti(db, isEmriId);
  if (g === undefined || (g.ozet === null && !(beklemede && acilmisOlabilir(g))) || g.smartesId !== null || o === null || (await acikKapatmalar(db, [isEmriId])).length > 0) return false;
  const bekler = o.durum === 'bekliyor' && (await bekleyenEmirler(db, [o.uretimEmriId])).has(o.uretimEmriId);
  return beklemede ? bekler && g.durum !== 'kapandi' : !bekler && !(await kapatilanlar(db, [isEmriId])).has(isEmriId);
}

// Aynanın açık işi bir dakika geridedir ve eski satır taşıyabilir: çalışma çağrıdan hemen önce SmartES'ten okunur. İleri pay iki sistemin saat farkıdır.
async function calismaSuruyorMu(istemci: SmartesIstemcisi, no: string, simdi: Date): Promise<boolean | string> {
  const r = await okumaCagrisi(istemci, OKUMA_METOTLARI['is-emri-durumu'], gecmisSayimParametreleri(no, { bas: new Date(simdi.getTime() - 23 * SAAT), son: new Date(simdi.getTime() + SAAT) }), simdi);
  if (r.tur !== 'basarili') return `SmartES'teki çalışma okunamadı: ${hataMetni(r)}`;
  return r.deger.some((x) => { const k = isEmriDurumuOku(x); return k === null || ((k.isEmriNo === null || k.isEmriNo.trim() === no) && acikIsMi(k)); });
}

// Kayıt SmartES'in o anki bütün değerleriyle geri gider, yalnız pasifliği değişir; sonra yeniden okunur: etkilenen kayıt sayısına güvenilmez.
export async function bekletmeTuru(vt: Veritabani, o: TurOrtami): Promise<GonderimSonucu> {
  const bas = await turBasi(vt, o, 'gonderim', async (db) => await engel(db, o.istemci) ?? { tur: 'hazir' as const, isler: await isleriBul(db, o.saat()) });
  if (bas.tur !== 'hazir') return bas;
  const { istemci } = o;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const sayac = { gonderilen: 0, kapanan: 0, hatali: 0 };
  const sonuc = (): GonderimSonucu => ({ tur: 'islendi', ...sayac, ...(bas.isler.length > GONDERIM_TUR_SINIRI ? { devam: true } : {}) });
  const olmadi = async ({ g, iz }: Is, hata: string): Promise<void> => {
    const ardisik = hata === CALISMA_SURUYOR ? iz?.ardisikHata ?? 0 : (iz?.ardisikHata ?? 0) + 1;
    const sonraki = new Date(o.saat().getTime() + (hata === CALISMA_SURUYOR ? CALISMA_BEKLEMESI_MS : geriCekilmeMs(ardisik)));
    await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => { await bekletmeHatasi(db, g.isEmriId, { hata: kirp(hata), sonraki, ardisik }); } });
    if (hata !== CALISMA_SURUYOR) sayac.hatali++;
  };
  const oldu = ({ g, kapat }: Is): Promise<void> => sonucYaz(vt, o, 'gonderim', { yaz: async (db) => {
    await gidenDenemesiYaz(db, { isEmriId: g.isEmriId, smartesIsEmriNo: g.smartesIsEmriNo, zaman: o.saat(), sonuc: kapat ? { tur: 'kapandi' } : { tur: 'gonderildi', ozet: g.ozet! }, vardi: true });
    if (kapat) await bekletmeKapatti(db, g.isEmriId);
  } });

  const okunanlar: { is: Is; satir: AynaSatiri }[] = [];
  for (const is of bas.isler.slice(0, GONDERIM_TUR_SINIRI)) {
    const no = is.g.smartesIsEmriNo;
    const kayitlar = await kayitlariOku(istemci, no, o.saat(), istemci.liste);
    if (typeof kayitlar === 'string') { await olmadi(is, kayitlar); return sonuc(); }
    const x = hedefKayit({ kayitlar, smartesId: null, baskasinda: await baskasindaMi(vt, { isEmriId: is.g.isEmriId, no, smartesId: null }) });
    if (typeof x === 'string') { await olmadi(is, x); continue; }
    const satir = kayitlar[0]!;
    if (satir.bitti) { await olmadi(is, ZATEN_BITMIS); continue; }
    if (is.kapat && satir.pasif && is.iz?.kapatti == null) { await olmadi(is, ZATEN_PASIF); continue; }
    okunanlar.push({ is, satir });
  }
  const gonder = satirGondericisi(istemci, o, okunanlar.map((x) => x.satir.isEmriTarihi));
  for (const { is, satir } of okunanlar) {
    const { g, kapat } = is;
    const no = g.smartesIsEmriNo;
    if (satir.pasif !== kapat) {
      if (kapat) {
        const suruyor = await calismaSuruyorMu(istemci, no, o.saat());
        if (typeof suruyor === 'string') { await olmadi(is, suruyor); return sonuc(); }
        if (suruyor) { await olmadi(is, CALISMA_SURUYOR); continue; }
      }
      if (!await vt.tx((db) => (kapat ? kapatmayiYaz(db, g.isEmriId, o.saat()) : halaAyni(db, g.isEmriId, false)))) continue;
      const r = await gonder({ smartesId: satir.smartesId, yer: { no, silindi: false, ayniNo: 1 }, ozet: '', adet: null, beklenen: null, kapanis: kapat ? 'pasif' : null, neden: null, ac: !kapat });
      if (r.hata !== null) { await olmadi(is, r.hata); if (r.ulasildi) continue; return sonuc(); }
      const sonra = await kayitlariOku(istemci, no, o.saat(), istemci.liste);
      if (typeof sonra === 'string') { await olmadi(is, `sonucu doğrulanamadı. ${sonra}`); return sonuc(); }
      if (sonra.find((x) => x.smartesId === satir.smartesId)?.pasif !== kapat) { await olmadi(is, `SmartES cevap verdi ama iş ${kapat ? 'açık' : 'pasif'} kaldı`); continue; }
    }
    await oldu(is);
    if (kapat) sayac.kapanan++; else sayac.gonderilen++;
  }
  return sonuc();
}
