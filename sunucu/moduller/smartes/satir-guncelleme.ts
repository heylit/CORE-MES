import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { YonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { type DevralinanSmartesAdimi, devralinanSmartesAdimlari } from '../uretim-emirleri/disari.ts';
import {
  aynaParametreleri, aynaSatiriOku, geriCekilmeMs, GONDERIM_TUR_SINIRI, gonderimAdDenetimi, ILERLEME_METODU, isEmriMetodu, kirp, kodParametreleri, satirProjeIdsi, servisSirasinaDiz,
  skalerBasariliMi, stokListesiEksigi, type SmartesProjeleri, type SmartesStoklari,
} from './kurallar.ts';
import {
  GUNCELLEME_AYARI, SATIR_COK, SATIR_KAPALI, SATIR_YOK, satirBekliyorMu, satirIstegi, type SatirIstegi, type SatirKapanisi, satirParametreleri,
} from './satir-guncelleme-kurallar.ts';
import { engel, type GonderimSonucu, hataMetni, okumaCagrisi, servisTanimi, smartesProjeleri, smartesStoklari, sonucYaz, turBasi, type TurOrtami } from './servis.ts';
import { smartesinBitirdikleri } from './sorgular.ts';
import type { SmartesIstemcisi } from './istemci.ts';
import { aynaYerleri, type AynaYeri, kapanisiBosalt, satirGitmedi, satirGitti, satirIzleri, tabanYaz } from './sorgular/satir-guncelleme/sorgular.ts';

// 4850: devralınmış emrin SmartES'teki var olan satırına adet ve kapanış. Satırlar turun başında SmartES'ten bir kez okunur; numarası orada tek satırda
// değilse hiçbir şey gitmez (SmartES bilmediği numarayla yeni iş emri açardı).
const GUN = 86_400_000;
interface Adim extends DevralinanSmartesAdimi { kapali: boolean }
interface Is extends SatirIstegi { adim: Adim; yer: AynaYeri | undefined; ardisikHata: number }

// SmartES'te çalışma satırı vardiya sonunda da biter ve CORE adımı bitmiş sayar; iş sürüyordur, iş emrini kapatmak geri alınamaz. Bitişi SmartES'ten
// gelen adım, emir iptal edilmedikçe orada kapatılmaz.
async function adimlariOku(db: Db, emirId: number | null = null): Promise<Adim[]> {
  const l = await devralinanSmartesAdimlari(db, emirId);
  const smartesten = await smartesinBitirdikleri(db, l.filter((a) => a.kapanis === 'bitti' && !a.emirIptal).map((a) => a.isEmriId));
  return l.map((a) => ({ ...a, kapali: a.kapanis !== null, kapanis: smartesten.has(a.isEmriId) ? null : a.kapanis }));
}

async function isleriBul(db: Db, simdi: Date): Promise<Is[]> {
  const adimlar = (await adimlariOku(db)).filter((a) => a.sayim === 'al');
  await tabanYaz(db, adimlar);
  let izler = await satirIzleri(db, adimlar.map((a) => a.isEmriId));
  // CORE'da yeniden açılan adımın satırı SmartES'te elle açılırsa değişiklikler yeniden gider.
  const acilan = adimlar.filter((a) => !a.kapali && izler.get(a.isEmriId)?.kapanis != null).map((a) => a.isEmriId);
  if (acilan.length > 0) {
    await kapanisiBosalt(db, acilan);
    izler = await satirIzleri(db, adimlar.map((a) => a.isEmriId));
  }
  const isler = adimlar.flatMap((adim) => {
    const iz = izler.get(adim.isEmriId)!;
    const istek = satirIstegi(adim, iz);
    return istek === null || satirBekliyorMu(iz, istek.ozet, simdi) ? [] : [{ ...istek, adim, ardisikHata: iz.ardisikHata }];
  });
  const yerler = await aynaYerleri(db, isler.map((x) => x.adim.smartesId));
  return isler.map((x) => ({ ...x, yer: yerler.get(x.adim.smartesId) }));
}

// SmartES'teki var olan satıra adet ve kapanış yazar. Bütün satırlar tek okumadan: en eski iş emri tarihinden bugüne (tarihi bilinmeyen 30 gün önce sayılır).
// Döner: SmartES'e ulaşıldı mı. Ulaşılamadıysa tur durur; öteki satırlar da aynı nedenle gitmezdi.
// ac: kapanis null iken pasif satır da yazılır, yani yeniden açılır; bitmiş satır açılmaz.
export interface SatirIsi extends SatirIstegi { ac?: boolean; smartesId: number; yer: Pick<AynaYeri, 'no' | 'silindi' | 'ayniNo'> | undefined }
export type SatirSonucu = { hata: string | null; kapali?: SatirKapanisi; ulasildi: boolean };
export function satirGondericisi(istemci: SmartesIstemcisi, o: TurOrtami, tarihler: readonly (Date | null)[]): (is: SatirIsi) => Promise<SatirSonucu> {
  let stoklar: SmartesStoklari | string | null = null;
  let projeler: { liste: SmartesProjeleri | null } | null = null;
  const listeyiOku = (simdi: Date) => {
    const anlar = tarihler.map((t) => (t ?? new Date(simdi.getTime() - 30 * GUN)).getTime());
    return okumaCagrisi(istemci, ILERLEME_METODU, aynaParametreleri(new Date(Math.min(...anlar) - GUN), new Date(Math.max(simdi.getTime(), ...anlar) + (Math.max(...anlar) > simdi.getTime() ? GUN : 0))), simdi);
  };
  let liste: Awaited<ReturnType<typeof listeyiOku>> | null = null;
  return async (is) => {
    const ret = (hata: string, ulasildi = true) => ({ hata, ulasildi });
    if (is.neden !== null) return ret(is.neden);
    if (is.yer === undefined || is.yer.silindi) return ret(SATIR_YOK);
    if (is.yer.ayniNo !== 1) return ret(SATIR_COK);
    const { no } = is.yer;
    stoklar ??= await smartesStoklari(istemci, o.saat());
    if (typeof stoklar === 'string') return ret(stoklar, false);
    const simdi = o.saat();
    liste ??= await listeyiOku(simdi);
    const r = liste;
    if (r.tur !== 'basarili') return ret(hataMetni(r), false);
    const stokHatasi = stokListesiEksigi(stoklar, r.deger);
    if (stokHatasi !== null) return ret(stokHatasi, false);
    const st = stoklar;
    const satirlar = r.deger.flatMap((ham) => { const x = aynaSatiriOku(ham, st); return x !== null && x.no === no ? [x] : []; });
    if (satirlar.length > 1) return ret(SATIR_COK);
    const satir = satirlar[0];
    if (satir === undefined || satir.smartesId !== is.smartesId) return ret(SATIR_YOK);
    if (satir.bitti || (satir.pasif && !(is.ac === true && is.kapanis === null))) return is.kapanis === null ? ret(SATIR_KAPALI) : { hata: null, kapali: satir.bitti ? 'bitti' : 'pasif', ulasildi: true };
    if (satirProjeIdsi(satir.ham) !== null) projeler ??= { liste: await smartesProjeleri(istemci, simdi) };
    const p = satirParametreleri({ satir: satir.ham, no, semaSutunlari: r.deger.semaSutunlari ?? [], stoklar, projeler: projeler === null ? new Map() : projeler.liste }, is);
    if (typeof p === 'string') return ret(p);
    const metot = isEmriMetodu(p);
    const denetim = gonderimAdDenetimi(kodParametreleri().get(metot) ?? [], await servisTanimi(istemci, metot, o.saat()), metot);
    if (denetim.tur === 'fark') return ret(denetim.ileti);
    const c = await istemci.skaler(metot, servisSirasinaDiz(p, denetim.sira), { yinele: true });
    if (c.tur !== 'basarili') return ret(hataMetni(c), c.tur !== 'ag' && c.tur !== 'zaman-asimi');
    return skalerBasariliMi(c.deger) ? { hata: null, ulasildi: true } : ret(`SmartES reddetti: ${c.deger.hata ?? ''}`);
  };
}

export async function satirGuncellemeTuru(vt: Veritabani, o: TurOrtami): Promise<GonderimSonucu> {
  const bas = await turBasi(vt, o, 'gonderim', async (db) => await engel(db, o.istemci, GUNCELLEME_AYARI) ?? { tur: 'hazir' as const, isler: await isleriBul(db, o.saat()) });
  if (bas.tur !== 'hazir') return bas;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const sayac = { gonderilen: 0, kapanan: 0, hatali: 0 };
  const turdakiler = bas.isler.slice(0, GONDERIM_TUR_SINIRI);
  const gonder = satirGondericisi(istemci, o, turdakiler.flatMap((x) => (x.neden !== null || x.yer === undefined ? [] : [x.yer.isEmriTarihi])));

  for (const is of turdakiler) {
    const r = await gonder({ ...is, smartesId: is.adim.smartesId });
    const zaman = o.saat();
    const isEmriId = is.adim.isEmriId;
    if (r.hata === null) {
      // Satır SmartES'te zaten kapalıysa istek atılmamıştır.
      await sonucYaz(vt, o, 'gonderim', { yaz: (db) => satirGitti(db, { isEmriId, coreAdet: is.adim.adet, kapanis: r.kapali ?? is.kapanis, zaman: r.kapali === undefined ? zaman : null }) });
      if (r.kapali === undefined) { if (is.kapanis === null) sayac.gonderilen++; else sayac.kapanan++; }
    } else {
      const { hata } = r;
      await sonucYaz(vt, o, 'gonderim', { yaz: (db) => satirGitmedi(db, { isEmriId, denenen: is.ozet, hata: kirp(hata), sonraki: new Date(zaman.getTime() + geriCekilmeMs(is.ardisikHata + 1)) }) });
      sayac.hatali++;
    }
    if (!r.ulasildi) break;
  }
  return { tur: 'islendi', ...sayac };
}

// Emir sayfası: devralınmış emrin SmartES'teki satırları ve gidip gitmediği.
export async function satirDurumlari(db: Db, uretimEmriId: number): Promise<YonetimKayitlariCevabi['satirlar']> {
  const adimlar = await adimlariOku(db, uretimEmriId);
  const [yerler, izler] = [await aynaYerleri(db, adimlar.map((a) => a.smartesId)), await satirIzleri(db, adimlar.map((a) => a.isEmriId))];
  const acik = await sistemAyariOku(db, 'smartes.baglanti') && await sistemAyariOku(db, GUNCELLEME_AYARI);
  return adimlar.flatMap((a) => {
    const yer = yerler.get(a.smartesId);
    if (yer === undefined) return [];
    const iz = izler.get(a.isEmriId);
    const guncellenir = acik && a.sayim === 'al';
    // CORE'un kapattığı satır aynada bir sonraki okumaya kadar açık görünür.
    return [{
      opNo: a.opNo, smartesNo: yer.no, acik: yer.acik && iz?.kapanis == null, guncellenir, adimKapali: a.kapali, sonGonderim: iz?.sonGonderim?.toISOString() ?? null,
      bekliyor: guncellenir && iz !== undefined && satirIstegi(a, iz) !== null, neden: guncellenir ? iz?.hata ?? null : null,
    }];
  });
}
