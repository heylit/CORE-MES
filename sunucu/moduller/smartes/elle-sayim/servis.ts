import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { SmartesSayilarCevabi, SmartesSayilariAlCevabi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { adimUretilenleri, type EmirAdimi, emirAcilmaAni, emirAdimlari, emirNolari, gizliAdimlar, smartesKaynakliEmirler } from '../../uretim-emirleri/disari.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import {
  gecmisSayimPenceresi, ILERLEME_METODU, isEmriDurumuOku, KALITE_AMBAR_AYARI, KALITE_AMBAR_METOTLARI, kaliteAmbarParametreleri, OKUMA_METOTLARI, okumaParametreleri,
  redOku, uretilenOku, uretilenParametreleri, type UretilenSuzgeci,
} from '../kurallar.ts';
import { aktarimAcilisi, baglantiDurumu, hataMetni, istasyonSayimiAlinirMi, istenenSayimlariAl, okumaCagrisi, sayimKipi, sayimlariYaz } from '../servis.ts';
import type { TabloSatiri } from '../soap.ts';
import { acikSayimlar, aktarimSirasiAl, baglantiyiYokla, dogrudanKaynaklari, gidenSatirlari, type GidenSatiri, ilkGonderimAni, yazilanAdet } from '../sorgular.ts';
import { IKINCI_KAYIT } from '../elle-esleme/kurallar.ts';
import { bagHalleri, oncekiSayimlariAc } from '../elle-esleme/sorgular.ts';
import { takiliSayimlar } from '../takili-sayim.ts';
import { acikToplamlari, AL_PENCERE_SINIRI, alBaslangici, alinmazNedeni, pencereSigar, sayimSuzgeci, uretilenAraligi, uretilenler } from './kurallar.ts';

const acikMi = (d: EmirAdimi['emirDurumu']): boolean => d === 'planli' || d === 'basladi';
// SmartES'in kabul ettiği iş emri; hiç kabul edilmemiş adımın numarası yalnız denenmiş numaradır.
const kabulEdilmis = (g: GidenSatiri | undefined): GidenSatiri | null => (g !== undefined && (g.ozet !== null || g.durum !== 'hata') ? g : null);

const YOKLAMA_MS = 5_000;
// SmartES beklenirken işlemin bağlantısı sorgulu kalır: veritabanı boşta bekleyen işlemi keser ve okunanlar yazılamadan kaybolurdu.
async function yoklayarakBekle<T>(db: Db, is: Promise<T>, araMs: number): Promise<T> {
  for (;;) {
    let saat: NodeJS.Timeout | undefined;
    const bitti = await Promise.race([is.then(() => true), new Promise<false>((coz) => { saat = setTimeout(() => { coz(false); }, araMs); })]).finally(() => { clearTimeout(saat); });
    if (bitti) return is;
    await baglantiyiYokla(db);
  }
}

async function emriBul(db: Db, emirId: number): Promise<{ emirNo: string; adimlar: EmirAdimi[] }> {
  const emirNo = (await emirNolari(db, [emirId])).get(emirId);
  if (emirNo === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  if ((await smartesKaynakliEmirler(db, [emirId])).has(emirId)) throw cakisma('SmartES\'ten alınan emrin sayıları kendiliğinden okunur.');
  const gizli = await gizliAdimlar(db, [emirId]);
  return { emirNo, adimlar: (await emirAdimlari(db, [emirId])).filter((a) => !gizli.has(a.isEmriId)).sort((a, b) => a.opNo - b.opNo) };
}

type Okunan = { tur: 'okundu'; bul: ReturnType<typeof uretilenler> } | { tur: 'okunamadi'; neden: string };
// Elle eşlenen kaydın takip numarası emrinki değildir: kendi numarasıyla ayrıca okunur.
async function uretilenleriOku(istemci: SmartesIstemcisi, suzgecler: readonly UretilenSuzgeci[], aralik: { bas: Date; son: Date }, simdi: Date): Promise<Okunan> {
  const listeler: Record<'saglam' | 'toplam', NonNullable<ReturnType<typeof uretilenOku>>[]> = { saglam: [], toplam: [] };
  for (const suzgec of suzgecler) {
    for (const ne of ['saglam', 'toplam'] as const) {
      const r = await okumaCagrisi(istemci, ILERLEME_METODU, uretilenParametreleri(suzgec, aralik.bas, aralik.son, ne === 'toplam'), simdi, istemci.anlik);
      if (r.tur !== 'basarili') return { tur: 'okunamadi', neden: hataMetni(r) };
      listeler[ne].push(...r.deger.flatMap((x) => uretilenOku(x) ?? []));
    }
  }
  return { tur: 'okundu', bul: uretilenler(listeler.saglam, listeler.toplam) };
}

// SmartES'ten o anda okur, hiçbir şey yazmaz.
export async function sayilariGoster(db: Db, emirId: number, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<SmartesSayilarCevabi> {
  const { emirNo, adimlar } = await emriBul(db, emirId);
  const idler = adimlar.map((a) => a.isEmriId);
  const gidenler = new Map((await gidenSatirlari(db, idler)).map((g) => [g.isEmriId, g]));
  const emirAcik = adimlar.some((a) => acikMi(a.emirDurumu));
  const core = await adimUretilenleri(db, idler);
  const acik = await acikSayimlar(db, idler);
  const takili = await takiliSayimlar(db, adimlar.map((a) => ({ isEmriId: a.isEmriId, emirKapali: !emirAcik })));
  const baglantiAcik = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik';
  const kabuller = adimlar.flatMap((a) => kabulEdilmis(gidenler.get(a.isEmriId)) ?? []);
  const okunan: Okunan | null = kabuller.length === 0 ? null
    : istemci === null || !baglantiAcik ? { tur: 'okunamadi', neden: 'SmartES bağlantısı kapalı' }
      : await uretilenleriOku(istemci, [
        ...(kabuller.some((g) => g.smartesId === null) ? [{ ad: 'TrackingNo' as const, deger: emirNo }] : []),
        ...new Map(kabuller.flatMap((g) => (g.smartesId === null ? [] : [[g.smartesIsEmriNo, { ad: 'WorkOrderNo' as const, deger: g.smartesIsEmriNo }] as const]))).values(),
      ], uretilenAraligi(kabuller.map((g) => g.ozet), await emirAcilmaAni(db, emirId) ?? simdi, simdi, kabuller.map((g) => g.smartesTarihi)), simdi);
  const baglar = await bagHalleri(db, idler);
  const satirlar: SmartesSayilarCevabi['adimlar'] = [];
  for (const a of adimlar) {
    const g = kabulEdilmis(gidenler.get(a.isEmriId));
    const smartes = g === null || okunan?.tur !== 'okundu' ? null : okunan.bul(g.smartesIsEmriNo, g.smartesId);
    const alinir = g !== null && a.istasyonId !== null && await istasyonSayimiAlinirMi(db, { isEmriId: a.isEmriId, uretimEmriId: a.uretimEmriId, istasyonId: a.istasyonId });
    const t = takili.get(a.isEmriId);
    satirlar.push({
      isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, smartesNo: g?.smartesIsEmriNo ?? null, smartes: smartes?.adet ?? null,
      core: core.get(a.isEmriId) ?? { saglam: 0, hatali: 0 },
      bekleyen: acik.filter((x) => x.isEmriId === a.isEmriId).reduce((n, x) => n + Math.abs(x.adet), 0),
      bekleyenNedenleri: t === undefined ? [] : [t.ayrinti],
      neden: g === null ? 'SmartES\'e gönderilmemiş' : baglar.get(a.isEmriId)?.ikinci === true ? IKINCI_KAYIT : smartes?.neden ?? (alinir || await aktarimAcilisi(db) === null ? null : 'Bu istasyonda üretim terminalden sayılıyor; SmartES sayısı alınmaz'),
      alinir,
    });
  }
  return {
    emirId, emirNo, okunamadi: okunan?.tur === 'okunamadi' ? okunan.neden : null,
    alinmaz: alinmazNedeni({ emirAcik, baglantiAcik, aktarimAcik: await aktarimAcilisi(db) !== null, adimlar: satirlar }), adimlar: satirlar,
  };
}

// Emrin SmartES kayıtları ilk gönderimden bugüne günlük pencerelerle okunur ve olağan okumanın yolundan yazılır. Aynı kayıt SmartES kimliğiyle
// tekildir, yalnız fark yazılır: iki kez almak ya da olağan okumayla birlikte almak adedi iki kez yazmaz. Pencereler okunduktan sonra kilit alınır.
// SmartES burada işlem açıkken beklenir: ucun yetki, denetim ve yineleme kaydı aynı işlemdedir. SmartES'e yazılmaz, okuma bitmeden satır kilitlenmez.
export async function sayilariAl(
  db: Db, k: { emirId: number; devam: Date | null }, istemci: SmartesIstemcisi | null, saat: () => Date = () => new Date(), yoklamaMs = YOKLAMA_MS,
): Promise<SmartesSayilariAlCevabi> {
  const { emirNo, adimlar } = await emriBul(db, k.emirId);
  if (!adimlar.some((a) => acikMi(a.emirDurumu))) throw cakisma('Emir kapalı; kapalı emre sayım yazılmaz.');
  if (istemci === null || baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) !== 'acik') throw cakisma('SmartES bağlantısı kapalı; sayılar alınamaz.');
  const acilis = await aktarimAcilisi(db);
  if (acilis === null) throw cakisma('SmartES sayım aktarımı kapalı; sayılar alınamaz.');
  const idler = adimlar.map((a) => a.isEmriId);
  const kabuller = (await gidenSatirlari(db, idler)).flatMap((g) => kabulEdilmis(g) ?? []);
  const nolar = new Set(kabuller.map((g) => g.smartesIsEmriNo));
  const elleler = kabuller.filter((g) => g.smartesId !== null);
  const suzgec = sayimSuzgeci(emirNo, elleler.map((g) => g.smartesIsEmriNo), elleler.length < kabuller.length);
  const ilk = await ilkGonderimAni(db, idler);
  if (nolar.size === 0 || ilk === null) throw cakisma('Emrin SmartES\'te iş emri yok.');
  const hataliOku = (await sistemAyariOku(db, KALITE_AMBAR_AYARI)) === true;

  const okumaBasi = saat();
  const durum: TabloSatiri[] = [];
  const red: TabloSatiri[] = [];
  // Aktarım açılmadan önce başlamış çalışma alınmaz: yıllar önce açılmış eşlenen kaydın o günleri okunmaz.
  let okunan = alBaslangici(new Date(Math.max(ilk.getTime(), elleler.length === 0 ? 0 : acilis.getTime())), k.devam, okumaBasi);
  let bitti = false;
  let hata: string | null = null;
  for (let i = 0; i < AL_PENCERE_SINIRI && !bitti && pencereSigar(saat().getTime() - okumaBasi.getTime()); i++) {
    const p = gecmisSayimPenceresi(okunan, okumaBasi);
    const d = await yoklayarakBekle(db, okumaCagrisi(istemci, OKUMA_METOTLARI['is-emri-durumu'], okumaParametreleri('is-emri-durumu', p).map(([ad, x]) => [ad, ad === suzgec.ad ? suzgec.deger : x]), okumaBasi, istemci.anlik), yoklamaMs);
    const r = d.tur === 'basarili' && hataliOku ? await yoklayarakBekle(db, istemci.anlik(KALITE_AMBAR_METOTLARI.red, kaliteAmbarParametreleri('red', p)), yoklamaMs) : null;
    if (d.tur !== 'basarili') { hata = hataMetni(d); break; }
    if (r !== null && r.tur !== 'basarili') { hata = hataMetni(r); break; }
    // Süzgeç SmartES'te çalışmasa da başka emrin kaydı alınmaz; red listesinin emir süzgeci yoktur.
    durum.push(...d.deger.filter((x) => nolar.has(isEmriDurumuOku(x)?.isEmriNo ?? '')));
    red.push(...(r?.deger ?? []).filter((x) => nolar.has(redOku(x)?.isEmriNo ?? '')));
    okunan = p.son;
    bitti = p.bitti;
  }

  const zaman = saat();
  await aktarimSirasiAl(db);
  const once = await yazilanAdet(db, idler);
  const alinan = await istenenSayimlariAl(db, { durum, red, okumaBasi, zaman });
  // Eşlemeden önce üretilmiş adet kişi isteyince yazılır.
  await oncekiSayimlariAc(db, elleler.map((g) => g.isEmriId));
  const kaynaklar = await dogrudanKaynaklari(db, alinan.smartesIdleri);
  await sayimlariYaz(db, zaman, {
    yeniden: true,
    kaynaklar: { smartesIdleri: [...new Set([...kaynaklar.smartesIdleri, ...alinan.smartesIdleri])], redIdleri: [...new Set([...kaynaklar.redIdleri, ...alinan.redIdleri])] },
  });
  return {
    okunan: okunan.toISOString(), devam: bitti || hata !== null ? null : okunan.toISOString(), hata, hataliOkundu: hataliOku,
    yazilan: await yazilanAdet(db, idler) - once, ...acikToplamlari(await acikSayimlar(db, idler), await sayimKipi(db) === 'onayla'),
  };
}
