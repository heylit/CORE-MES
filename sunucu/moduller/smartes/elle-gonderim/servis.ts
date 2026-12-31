import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { SmartesGonderCevabi, SmartesGonderimHali, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { makineler } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { type EmirAdimi, emirAdimlari, emirMalzemeleri, emirNolari, gizliAdimlar, isEmriOzetleri, smartesKaynakliEmirler } from '../../uretim-emirleri/disari.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import { ESLESMEMIS_ILETISI, eskiBicimOzetMi, gonderimDurduMu, smartesIsEmriNo, SURE_AYARI, PROJE_AYARI } from '../kurallar.ts';
import { altParcaAdimlari, baglantiDurumu, farkGunu, type GidecekAday, gidecekIsEmirleri, gonderimDegeri } from '../servis.ts';
import { gidenSatirlari, type GidenSatiri } from '../sorgular.ts';
import { smartesTarihi } from '../soap.ts';
import { adimGidebilirMi, anaFarkVar, elleMi, GONDERIM_KIPI_AYARI, gonderimFarklari, type GonderimFarki } from './kurallar.ts';
import { beklemedeNedeni } from '../bekletme/kurallar.ts';
import { KOPAN_ACIK, numaraBaskasindaIletisi } from '../elle-esleme/kurallar.ts';
import { kopukBaglar, numarasiBaskasinda } from '../elle-esleme/sorgular.ts';
import { SURUYOR } from '../kapatma/kurallar.ts';
import { acikKapatmalar } from '../kapatma/sorgular.ts';
import { acikIstekler, denemeyiSifirla, istekYaz } from './sorgular.ts';

type Adim = SmartesGonderimOnizlemesi['adimlar'][number];
type AdimHali = Omit<Adim, 'parca' | 'makineler'>;
const ALINMIS = 'SmartES\'ten alınan emir SmartES\'e gönderilmez';
const KARAR_BEKLER = 'Parçanın kalite kararı bekleniyor';

export function gitmezNedeni(a: EmirAdimi): string {
  if (a.emirDurumu === 'taslak') return 'Emir plana alınmadı';
  if (a.emirDurumu !== 'planli' && a.emirDurumu !== 'basladi') return 'Emir kapalı';
  if (a.durum === 'tamam') return 'Adım bitti';
  if (a.fason) return 'Fason adım';
  if (a.planDisi) return 'Kontrol adımı SmartES\'e gitmez';
  if (a.rotasiz) return 'Rotasız emir SmartES\'e gitmez';
  return 'İstasyonun SmartES kodu yok';
}

function adimHali(a: EmirAdimi, aday: GidecekAday | undefined, g: GidenSatiri | null, istek: boolean, o: { bugun: string; sureAcik: boolean; elle: boolean; engel: string | null }): AdimHali {
  const smartesNo = g !== null && (g.ozet !== null || g.durum !== 'hata') ? g.smartesIsEmriNo : null;
  const sonuc = (hal: SmartesGonderimHali, farklar: readonly GonderimFarki[] = [], neden: string | null = null): AdimHali => ({
    isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, hal, smartesNo, farklar: farklar.map(({ alan, eski, yeni }) => ({ alan, eski, yeni })), neden,
  });
  if (g !== null && g.durum !== 'kapandi' && eskiBicimOzetMi(g.ozet)) return sonuc('gitmez', [], ESLESMEMIS_ILETISI);
  if (aday === undefined) return sonuc('gitmez', [], gitmezNedeni(a));
  if (o.engel !== null) return sonuc('gitmez', [], o.engel);
  if (aday.beklemede) return sonuc('gitmez', [], beklemedeNedeni(istek || !o.elle));
  if (aday.operasyonTipi === null && g?.smartesId == null) return sonuc('gitmez', [], 'Adımın operasyon tipi yok');
  const { ozet } = gonderimDegeri(aday, g, o.bugun, o.sureAcik, o.elle);
  const sonHata = g?.durum === 'hata' && (istek || gonderimDurduMu(g)) ? g.sonHata : null;
  if (g?.ozet == null) return sonuc(istek ? 'sirada' : 'yeni', gonderimFarklari('[]', ozet, aday.baslangicPlanli, farkGunu).filter((x) => x.ana), sonHata);
  const farklar = gonderimFarklari(g.ozet, ozet, aday.baslangicPlanli, farkGunu);
  if (istek) return sonuc('sirada', farklar, sonHata);
  if (g.durum === 'kapandi') return sonuc('pasif', farklar);
  // Reddedilmiş son değişiklik fark kalmasa da yeniden gönderilebilir: denemenin izi kapanır.
  if (anaFarkVar(farklar) || gonderimDurduMu(g)) return sonuc('degisti', farklar, sonHata);
  return sonuc(farklar.length > 0 ? 'kucuk-degisim' : 'guncel', farklar);
}

// Emirlerin bütün adımları, sıra numarasıyla; SmartES'ten alınan emrin adımları yoktur (çağıran nedeniyle ayırır).
async function adimHalleri(db: Db, emirIdleri: readonly number[], simdi: Date): Promise<(Adim & { emirId: number })[]> {
  const smartesten = await smartesKaynakliEmirler(db, emirIdleri);
  const emirler = new Set(emirIdleri.filter((id) => !smartesten.has(id)));
  const gizli = await gizliAdimlar(db, [...emirler]);
  const adimlar = (await emirAdimlari(db, [...emirler])).filter((a) => !gizli.has(a.isEmriId));
  const parcalar = await altParcaAdimlari(db, adimlar);
  const kartlar = await malzemeOzetleri(db, [...parcalar.values()].map((p) => p.malzemeNo));
  const bugun = smartesTarihi(simdi).slice(0, 10);
  const elle = elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
  const sureAcik = (await sistemAyariOku(db, SURE_AYARI)) === true;
  const adaylar = new Map((await gidecekIsEmirleri(db, bugun, sureAcik, (await sistemAyariOku(db, PROJE_AYARI)) === true, emirler)).map((i) => [i.isEmriId, i]));
  const makineAdlari = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]));
  const idler = adimlar.map((a) => a.isEmriId);
  const gidenler = new Map((await gidenSatirlari(db, idler)).map((g) => [g.isEmriId, g]));
  const istekler = await acikIstekler(db, idler);
  const nolar = new Map([...adaylar.values()].map((i) => [i.isEmriId, smartesIsEmriNo(i.emirNo, i.opNo)]));
  const cakisan = await numarasiBaskasinda(db, [...nolar].map(([isEmriId, no]) => ({ isEmriId, no })));
  const kopuk = await kopukBaglar(db, idler);
  const kapatilan = new Map((await acikKapatmalar(db, idler)).map((k) => [k.isEmriId, SURUYOR[k.islem]]));
  // Numara denetimi yalnız CORE numarasıyla yeni kayıt açacak adımda: numara SmartES'te başka kaydı değiştirirdi.
  const engel = (id: number): string | null => {
    const suren = kapatilan.get(id);
    if (suren !== undefined) return suren;
    const no = nolar.get(id);
    if (no === undefined || gidenler.get(id)?.ozet != null) return null;
    const k = kopuk.get(id);
    return k?.acik === true && k.smartesNo === no ? KOPAN_ACIK : cakisan.has(id) ? numaraBaskasindaIletisi(no) : null;
  };
  // Sıra iş sırasıdır (alt parça önce); emir içi OP numarasıyla dizilse mamulün işlemi alt parçalarının önüne geçerdi.
  return adimlar.map((a) => {
    const parca = parcalar.get(a.isEmriId);
    const kart = parca === undefined ? undefined : kartlar.get(parca.malzemeNo);
    return {
      emirId: a.uretimEmriId, ...adimHali(a, adaylar.get(a.isEmriId), gidenler.get(a.isEmriId) ?? null, istekler.has(a.isEmriId), { bugun, sureAcik, elle, engel: engel(a.isEmriId) }),
      parca: parca === undefined ? null : { dal: `K${parca.dugum.slice(2)}`, kod: kart?.kod ?? null, ad: kart?.ad ?? null, rotaOpNo: parca.rotaOpNo },
      makineler: adaylar.get(a.isEmriId)?.makineler.map((m) => ({ ad: makineAdlari.get(m.id) ?? `#${String(m.id)}`, secilen: m.secilen, smartesKod: m.smartesKod })) ?? null,
    };
  });
}

export async function gonderimOnizle(db: Db, emirId: number, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<SmartesGonderimOnizlemesi> {
  const emirNo = (await emirNolari(db, [emirId])).get(emirId);
  if (emirNo === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  if ((await smartesKaynakliEmirler(db, [emirId])).has(emirId)) throw cakisma(`${ALINMIS}.`);
  const malzemeNo = (await emirMalzemeleri(db, [emirId])).get(emirId)?.malzemeNo ?? null;
  const urun = malzemeNo === null ? undefined : (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  return {
    emirId, emirNo, urun: { kod: urun?.kod ?? null, ad: urun?.ad ?? null }, baglantiAcik: baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik',
    elle: elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI)),
    adimlar: (await adimHalleri(db, [emirId], simdi)).map(({ emirId: _e, ...a }) => a),
  };
}

// Yalnız istek yazar; SmartES'e giden değer gönderim anında yeniden kurulur. Zaten sırada olan adım yeniden istenince bekleme süresi dolmadan denenir.
export async function gonderimIste(db: Db, kisiId: number, isEmirleri: readonly number[], istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<SmartesGonderCevabi> {
  if (baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) !== 'acik') throw cakisma('SmartES bağlantısı kapalı; iş emri gönderilemez.');
  const secilen = await isEmriOzetleri(db, [...new Set(isEmirleri)]);
  if (secilen.size === 0) throw bulunamadi('İş emri bulunamadı.');
  const haller = new Map((await adimHalleri(db, [...new Set([...secilen.values()].map((o) => o.uretimEmriId))], simdi)).map((a) => [a.isEmriId, a]));
  const smartesten = await smartesKaynakliEmirler(db, [...new Set([...secilen.values()].map((o) => o.uretimEmriId))]);
  const uygunlar: number[] = [];
  const atlanan: SmartesGonderCevabi['atlanan'] = [];
  for (const [id, o] of secilen) {
    const a = haller.get(id);
    if (a !== undefined && adimGidebilirMi(a.hal)) uygunlar.push(id);
    else atlanan.push({ isEmriId: id, opNo: o.opNo, emirNo: o.emirNo, neden: a === undefined ? (smartesten.has(o.uretimEmriId) ? ALINMIS : KARAR_BEKLER) : a.hal === 'guncel' ? 'Gönderilecek değişiklik yok' : a.neden ?? 'Gönderilmez' });
  }
  if (uygunlar.length === 0) throw cakisma(`${atlanan[0]!.emirNo} OP ${String(atlanan[0]!.opNo)}: ${atlanan[0]!.neden}.`);
  await istekYaz(db, uygunlar, kisiId);
  await denemeyiSifirla(db, uygunlar);
  return { istenen: uygunlar.length, atlanan };
}
