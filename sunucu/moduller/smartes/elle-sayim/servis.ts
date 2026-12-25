import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { SmartesSayilarCevabi, SmartesSayilariAlCevabi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { adimUretilenleri, type EmirAdimi, emirAcilmaAni, emirAdimlari, emirNolari, smartesKaynakliEmirler } from '../../uretim-emirleri/disari.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import {
  gecmisSayimPenceresi, ILERLEME_METODU, isEmriDurumuOku, KALITE_AMBAR_AYARI, KALITE_AMBAR_METOTLARI, kaliteAmbarParametreleri, OKUMA_METOTLARI, okumaParametreleri,
  redOku, uretilenOku, uretilenParametreleri,
} from '../kurallar.ts';
import { aktarimAcilisi, baglantiDurumu, hataMetni, istasyonSayimiAlinirMi, istenenSayimlariAl, okumaCagrisi, sayimKipi, sayimlariYaz } from '../servis.ts';
import type { TabloSatiri } from '../soap.ts';
import { acikSayimlar, aktarimSirasiAl, dogrudanKaynaklari, gidenSatirlari, type GidenSatiri, ilkGonderimAni, yazilanAdet } from '../sorgular.ts';
import { takiliSayimlar } from '../takili-sayim.ts';
import { acikToplamlari, AL_PENCERE_SINIRI, AL_SURE_SINIRI_MS, alBaslangici, alinmazNedeni, uretilenAraligi, uretilenler } from './kurallar.ts';

const acikMi = (d: EmirAdimi['emirDurumu']): boolean => d === 'planli' || d === 'basladi';
// SmartES'in kabul ettiği iş emri; hiç kabul edilmemiş adımın numarası yalnız denenmiş numaradır.
const kabulEdilmis = (g: GidenSatiri | undefined): GidenSatiri | null => (g !== undefined && (g.ozet !== null || g.durum !== 'hata') ? g : null);
// İstek kişiyi bekletir: uzun liste süresi ve yineleme yerine kısa süreli tek deneme.
const anlikIstemci = (i: SmartesIstemcisi): SmartesIstemcisi => ({ ...i, liste: i.anlik });

async function emriBul(db: Db, emirId: number): Promise<{ emirNo: string; adimlar: EmirAdimi[] }> {
  const emirNo = (await emirNolari(db, [emirId])).get(emirId);
  if (emirNo === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  if ((await smartesKaynakliEmirler(db, [emirId])).has(emirId)) throw cakisma('SmartES\'ten alınan emrin sayıları kendiliğinden okunur.');
  return { emirNo, adimlar: (await emirAdimlari(db, [emirId])).sort((a, b) => a.opNo - b.opNo) };
}

type Okunan = { tur: 'okundu'; bul: ReturnType<typeof uretilenler> } | { tur: 'okunamadi'; neden: string };
async function uretilenleriOku(istemci: SmartesIstemcisi, emirNo: string, aralik: { bas: Date; son: Date }, simdi: Date): Promise<Okunan> {
  const oku = async (hataliDahil: boolean) => okumaCagrisi(istemci, ILERLEME_METODU, uretilenParametreleri(emirNo, aralik.bas, aralik.son, hataliDahil), simdi);
  const saglam = await oku(false);
  if (saglam.tur !== 'basarili') return { tur: 'okunamadi', neden: hataMetni(saglam) };
  const toplam = await oku(true);
  if (toplam.tur !== 'basarili') return { tur: 'okunamadi', neden: hataMetni(toplam) };
  const satirlar = (l: readonly TabloSatiri[]) => l.flatMap((x) => uretilenOku(x) ?? []);
  return { tur: 'okundu', bul: uretilenler(satirlar(saglam.deger), satirlar(toplam.deger)) };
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
      : await uretilenleriOku(anlikIstemci(istemci), emirNo, uretilenAraligi(kabuller.map((g) => g.ozet), await emirAcilmaAni(db, emirId) ?? simdi, simdi), simdi);
  const satirlar: SmartesSayilarCevabi['adimlar'] = [];
  for (const a of adimlar) {
    const g = kabulEdilmis(gidenler.get(a.isEmriId));
    const smartes = g === null || okunan?.tur !== 'okundu' ? null : okunan.bul(g.smartesIsEmriNo);
    const alinir = g !== null && a.istasyonId !== null && await istasyonSayimiAlinirMi(db, { isEmriId: a.isEmriId, uretimEmriId: a.uretimEmriId, istasyonId: a.istasyonId });
    const t = takili.get(a.isEmriId);
    satirlar.push({
      isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, smartesNo: g?.smartesIsEmriNo ?? null, smartes: smartes?.adet ?? null,
      core: core.get(a.isEmriId) ?? { saglam: 0, hatali: 0 },
      bekleyen: acik.filter((x) => x.isEmriId === a.isEmriId).reduce((n, x) => n + Math.abs(x.adet), 0),
      bekleyenNedenleri: t === undefined ? [] : [t.ayrinti],
      neden: g === null ? 'SmartES\'e gönderilmemiş' : smartes?.neden ?? (alinir || await aktarimAcilisi(db) === null ? null : 'Bu istasyonda üretim terminalden sayılıyor; SmartES sayısı alınmaz'),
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
export async function sayilariAl(
  db: Db, k: { emirId: number; devam: Date | null }, istemci: SmartesIstemcisi | null, saat: () => Date = () => new Date(),
): Promise<SmartesSayilariAlCevabi> {
  const { emirNo, adimlar } = await emriBul(db, k.emirId);
  if (!adimlar.some((a) => acikMi(a.emirDurumu))) throw cakisma('Emir kapalı; kapalı emre sayım yazılmaz.');
  if (istemci === null || baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) !== 'acik') throw cakisma('SmartES bağlantısı kapalı; sayılar alınamaz.');
  if (await aktarimAcilisi(db) === null) throw cakisma('SmartES sayım aktarımı kapalı; sayılar alınamaz.');
  const idler = adimlar.map((a) => a.isEmriId);
  const nolar = new Set((await gidenSatirlari(db, idler)).flatMap((g) => kabulEdilmis(g)?.smartesIsEmriNo ?? []));
  const ilk = await ilkGonderimAni(db, idler);
  if (nolar.size === 0 || ilk === null) throw cakisma('Emrin SmartES\'te iş emri yok.');
  const hataliOku = (await sistemAyariOku(db, KALITE_AMBAR_AYARI)) === true;

  const anlik = anlikIstemci(istemci);
  const okumaBasi = saat();
  const durum: TabloSatiri[] = [];
  const red: TabloSatiri[] = [];
  let okunan = alBaslangici(ilk, k.devam, okumaBasi);
  let bitti = false;
  let hata: string | null = null;
  for (let i = 0; i < AL_PENCERE_SINIRI && !bitti && saat().getTime() - okumaBasi.getTime() < AL_SURE_SINIRI_MS; i++) {
    const p = gecmisSayimPenceresi(okunan, okumaBasi);
    const d = await okumaCagrisi(anlik, OKUMA_METOTLARI['is-emri-durumu'], okumaParametreleri('is-emri-durumu', p).map(([ad, x]) => [ad, ad === 'TrackingNo' ? emirNo : x]), okumaBasi);
    const r = d.tur === 'basarili' && hataliOku ? await anlik.liste(KALITE_AMBAR_METOTLARI.red, kaliteAmbarParametreleri('red', p)) : null;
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
