import type { Db, Veritabani } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { SMARTES_ESKI_ACIK_AZAMI, type SmartesEskiAcikCevabi, type SmartesEskiAcikKapatCevabi } from '#paylasilan/sozlesme/smartes-eski-acik.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { emirAdimlari, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { elleMi, GONDERIM_KIPI_AYARI } from '../elle-gonderim/kurallar.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import { hareketler } from '../kapatma/sorgular.ts';
import { eskiBicimOzetMi } from '../kurallar.ts';
import { baglantiDurumu, gidecekIsEmirleri, ozetAlanlari, type TurOrtami } from '../servis.ts';
import { smartesTarihi } from '../soap.ts';
import { numarasiYenidenKullanilan } from '../sorgular.ts';
import { eskiAcikDurumu, eskiAcikNedeni } from './kurallar.ts';
import { aynadaAcikMi, calismaOkumasi, type EskiAcik, eskiAcikIste, eskiAciklar, eskiAcikSil } from './sorgular.ts';

// Kapanışı kişiyi bekleyen işler; öteki imli satırlar (yürüyen, kapanmış, numarası başka adıma geçmiş) `dusen`dir.
async function ayir(db: Db, imliler: readonly EskiAcik[], simdi: Date) {
  const ozetler = await isEmriOzetleri(db, imliler.map((x) => x.isEmriId));
  const emirNo = new Map([...ozetler.values()].map((x) => [x.uretimEmriId, x.emirNo]));
  const adimlar = new Map((await emirAdimlari(db, [...emirNo.keys()])).map((a) => [a.isEmriId, a]));
  const elle = elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
  const listede = new Set(elle ? [] : (await gidecekIsEmirleri(db, smartesTarihi(simdi).slice(0, 10), false, false, new Set(emirNo.keys()))).map((a) => a.isEmriId));
  const devredilen = await numarasiYenidenKullanilan(db, imliler.filter((x) => !adimlar.has(x.isEmriId)).map((x) => x.isEmriId));
  const dusen: number[] = [];
  const bekleyen = imliler.flatMap((g) => {
    const adim = adimlar.get(g.isEmriId);
    const neden = g.durum === 'kapandi' || g.eslenmis || devredilen.has(g.isEmriId) ? null : eskiAcikNedeni(adim, { elle, listede: listede.has(g.isEmriId) });
    if (neden === null) { dusen.push(g.isEmriId); return []; }
    return [{ g, neden, adim: adim === undefined ? null : { emirId: adim.uretimEmriId, emirNo: emirNo.get(adim.uretimEmriId) ?? null, opNo: adim.opNo, ad: adim.ad } }];
  });
  return { bekleyen, dusen };
}
type Bekleyen = Awaited<ReturnType<typeof ayir>>['bekleyen'][number];
// 16.12'nin numarasız kaydı numarası düzelene dek kapatılamaz.
const kapatilabilir = (x: Bekleyen): boolean => !eskiBicimOzetMi(x.g.ozet);

// Yalnız CORE'un tablosuna dokunur, bağlantı kapalıyken de koşar: kurulumdan sonra biten iş eski sayılmasın.
export async function eskiAcikTuru(vt: Veritabani, o: Pick<TurOrtami, 'saat'>): Promise<void> {
  await vt.tx(async (db) => {
    const imliler = await eskiAciklar(db);
    if (imliler.length > 0) await eskiAcikSil(db, (await ayir(db, imliler, o.saat())).dusen);
  });
}

export async function eskiAcikListesi(db: Db, simdi: Date = new Date()): Promise<SmartesEskiAcikCevabi> {
  const imliler = await eskiAciklar(db);
  if (imliler.length === 0) return { toplam: 0, calismaOkumasi: null, satirlar: [] };
  const hepsi = (await ayir(db, imliler, simdi)).bekleyen.filter(kapatilabilir);
  const l = hepsi.slice(0, SMARTES_ESKI_ACIK_AZAMI);
  const nolar = l.map((x) => x.g.no);
  const [ayna, hareket] = [await aynadaAcikMi(db, nolar), await hareketler(db, nolar)];
  return {
    toplam: hepsi.length,
    calismaOkumasi: (await calismaOkumasi(db))?.toISOString() ?? null,
    satirlar: l.map(({ g, neden, adim }) => {
      const durum = eskiAcikDurumu(g, g.istendi, simdi);
      const planli = ozetAlanlari(g.ozet).get('WorkOrdersDate');
      const an = planli === undefined || planli === '' ? NaN : Date.parse(planli);
      return {
        isEmriId: g.isEmriId, smartesNo: g.no, emirId: adim?.emirId ?? null, emirNo: adim?.emirNo ?? null, opNo: adim?.opNo ?? null, ad: adim?.ad ?? null, neden,
        planli: Number.isNaN(an) ? null : new Date(an).toISOString(), smartesAcik: ayna.get(g.no) ?? null, calisiyor: hareket.get(g.no)?.suren === true,
        durum, hata: durum === 'olmadi' ? g.sonHata : null, sonrakiDeneme: durum === 'olmadi' ? g.sonrakiDeneme?.toISOString() ?? null : null,
      };
    }),
  };
}

export interface IstenenKapanis { smartesNo: string; emirNo: string | null; opNo: number | null }
// Yalnız istek yazar, hepsi ya da hiçbiri; kapanış gönderim turunda, bugün biten işinkiyle aynı yoldan gider.
export async function eskiAcikKapat(db: Db, isEmirleri: readonly number[], istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<SmartesEskiAcikKapatCevabi & { satirlar: IstenenKapanis[] }> {
  if (baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) !== 'acik') throw cakisma('SmartES bağlantısı kapalı; iş kapatılamaz.');
  const bekleyen = (await ayir(db, await eskiAciklar(db, isEmirleri), simdi)).bekleyen.filter(kapatilabilir);
  const eksik = isEmirleri.length - bekleyen.length;
  if (eksik > 0) throw cakisma(`Seçilen işlerden ${String(eksik)} tanesi artık bu listede değil; hiçbiri kapatılmadı. Sayfayı yenileyin.`);
  await eskiAcikIste(db, isEmirleri, simdi);
  return { istenen: bekleyen.length, satirlar: bekleyen.map(({ g, adim }) => ({ smartesNo: g.no, emirNo: adim?.emirNo ?? null, opNo: adim?.opNo ?? null })) };
}
