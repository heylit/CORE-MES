import type { Db } from '#cekirdek/db.ts';
import { cakisma, yetkiYok } from '#cekirdek/hata.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { KontrolLotu, KontrolLotuKararCevabi, KontrolLotuKararGovdesi } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import { isMerkezleri, istasyonGetir, istasyonlar } from '../istasyonlar/disari.ts';
import { kontrolLotuKusurlari } from '../kalite-merkezi/disari.ts';
import { emriUstuyleKilitle, isEmriOzeti, kapanisSonuclari, kontrolLotlari, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { ILETILER, isEmriPaketKimligi, kontrolLotuEngeli, lotKararlariOku, lotPaketi, olcumdenAzMi, parcaPaketKimligi, sonLotKarariAdedi } from './kurallar.ts';
import { adiminParcalari, lotBelgesi, lotlarinGelmeyeni } from './kontrol-lotlari.ts';
import { lottaKalan, lotSunumlari } from './lot-adedi.ts';
import { belgeYaz, emirKilidiniDene, adiminTaslaklari, kayitEkle, rolGerekli, tmiyleOku } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { isEmriTerminalHalleri } from './terminal-hali.ts';

const EMIR_KILIDI_BEKLEME_MS = 3000;
interface AdimKimligi { uretimEmriId: number; isEmriId: number }
interface OkunanLot extends KontrolLotu { kimlik: string }

// Lotlar terminalin kalite istasyonunda gösterdiği işle aynıdır: paket, bugünkü adet ve sayılmamış kalan oradan okunur.
async function lotlariOku(db: Db, { uretimEmriId, isEmriId }: AdimKimligi): Promise<OkunanLot[]> {
  const adim = await isEmriOzeti(db, isEmriId), emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId);
  if (adim === null || emir === undefined || adim.uretimEmriId !== uretimEmriId) return [];
  if (adim.istasyonId === null || (await istasyonGetir(db, adim.istasyonId))?.tip !== 'kalite') return [];
  const kapandi = (await kapanisSonuclari(db, [uretimEmriId])).get(uretimEmriId) != null;
  const terminalde = (await isEmriTerminalHalleri(db, [isEmriId])).get(isEmriId) === true;
  const paylar = (await adiminParcalari(db, [isEmriId])).get(isEmriId) ?? [];
  const sunumlar = (await lotSunumlari(db, new Map([[isEmriId, paylar]]))).get(isEmriId) ?? [];
  const taslaklar = await adiminTaslaklari(db, isEmriId);
  const haller = (await kontrolLotlari(db, [isEmriId])).get(isEmriId)?.lotlar ?? [];
  const lotlar: OkunanLot[] = [];
  for (const parti of paylar.length === 0 ? [null] : paylar.map((p) => p.no)) {
    const kimlik = parti === null ? isEmriPaketKimligi(isEmriId) : parcaPaketKimligi(isEmriId, parti);
    const belge = await lotBelgesi(db, kimlik);
    const paket = belge === null ? null : (await tmiyleOku(db, { kimlik, surum: belge.surum, govde: belge.govde }, taslaklar.get(kimlik) ?? null)).govde;
    const adet = lotPaketi(paket)?.N ?? paylar.find((p) => p.no === parti)?.adet ?? emir.adet;
    const sonuc = (await sorgular.belge(db, 'results', kimlik))?.govde, kararlar = lotKararlariOku(sonuc), reddedildi = kararlar.at(-1)?.karar === 'Ret';
    const s = sunumlar.find((x) => x.parti === parti), sunum = s === undefined ? null : { onceki: s.onceki, adet: Math.max(0, adet - s.dusen), retAdedi: sonLotKarariAdedi(sonuc) };
    const ayrilan = (paket as { tmi?: { hatali?: unknown } } | null)?.tmi?.hatali;
    const engel = kontrolLotuEngeli({ kapandi, emirDurumu: emir.durum, ustKayit: emir.ustKayit, adimDurumu: adim.durum, terminalde: terminalde && belge !== null, adet, sunum, reddedildi });
    lotlar.push({
      // Bitmiş adımın paketine sayım yazılmaz: lot eksik sayılmış olsa da yalnız karar yazılır.
      kimlik, parti, lot: paylar.find((p) => p.no === parti)?.lot ?? null, adet, kalan: adim.durum === 'tamam' ? 0 : await lottaKalan(db, kimlik, isEmriId, parti, adet), ayrilan: typeof ayrilan === 'number' ? ayrilan : 0, gelmeyen: 0, engel, sunum, kararlar,
    });
  }
  const acik = new Map(lotlar.flatMap((l) => (l.parti === null || l.engel !== null || l.kararlar.at(-1)?.karar === 'Kabul' ? [] : [[l.parti, l.kararlar.map((k) => k.no)] as const])));
  const gelmeyen = await lotlarinGelmeyeni(db, haller, acik, { uretimEmriId, isEmriId, istasyonId: adim.istasyonId });
  return lotlar.map((l) => ({ ...l, gelmeyen: gelmeyen.get(l.parti ?? 0) ?? 0 }));
}
export const adiminKontrolLotlari = async (db: Db, g: AdimKimligi): Promise<KontrolLotu[]> => (await lotlariOku(db, g)).map(({ kimlik: _k, ...l }) => l);

// Karar terminalin sonuç belgesine, kabul edilen adet terminalin sayım defterine yazılır; ikisi de terminalin kendi yazımından geçer. Sayım
// reddedilirse ya da beklerse karar da yazılmaz. Kilit sırası: emir, sonuç belgesi, Kalite Merkezi.
export async function kontrolLotunaKararVer(db: Db, kullanici: Kullanici, y: AdimKimligi, g: KontrolLotuKararGovdesi, gunluk: Gunluk): Promise<KontrolLotuKararCevabi> {
  if (!islemVarMi(kullanici, 'arkon.kalite')) throw yetkiYok(ILETILER.lotIzni);
  await rolGerekli(db, kullanici);
  if (!(await emirKilidiniDene(db, y.uretimEmriId, EMIR_KILIDI_BEKLEME_MS, gunluk))) throw cakisma(ILETILER.emirMesgul);
  await emriUstuyleKilitle(db, y.uretimEmriId);
  const lot = (await lotlariOku(db, y)).find((l) => l.parti === g.parti);
  if (lot === undefined || lot.engel !== null) throw cakisma(ILETILER.lotEngeli);
  const son = lot.kararlar.at(-1);
  if (son?.karar === 'Kabul' || (son?.no ?? null) !== g.onceki) throw cakisma(ILETILER.lotKarariVar);
  if ((lot.sunum?.adet ?? lot.adet) !== g.lotAdedi) throw cakisma(ILETILER.yenidenLotAdedi);
  if (olcumdenAzMi(g.bulunan, await kontrolLotuKusurlari(db, { ...y, parti: g.parti }))) throw cakisma(ILETILER.lotOlcumu);

  const { kimlik } = lot, simdi = Date.now();
  const surum = await sorgular.surumKilitle(db, 'results', kimlik), paket = await lotBelgesi(db, kimlik);
  const emirNo = (await uretimEmriOzetleri(db, [y.uretimEmriId])).get(y.uretimEmriId)!.emirNo;
  const onceki = surum === null ? { id: kimlik, no: emirNo, meas: {}, pins: [] } : (await sorgular.belge(db, 'results', kimlik))!.govde as object;
  const lotKarari = { karar: g.karar, bulunan: g.bulunan, not: g.not === '' ? null : g.not, at: simdi, ...(g.onceki === null ? {} : { yeniden: g.onceki, N: g.lotAdedi }) };
  const yazildi = await belgeYaz(db, kullanici, 'results', kimlik, { taban: surum, govde: { ...onceki, lotKarari, at: simdi }, kaynak: 'tmi' });
  if (yazildi.sonuc !== 'yazildi') throw cakisma(ILETILER.emirMesgul);
  const karar = lotKararlariOku((await sorgular.belge(db, 'results', kimlik))?.govde).at(-1)!;

  const sayilan = karar.karar === 'Kabul' ? Math.min(g.kabulAdedi, lot.kalan, g.lotAdedi) : 0;
  if (sayilan > 0) await kabuluSay(db, kullanici, { kimlik, emirNo, istasyonKodu: lotPaketi(paket?.govde)!.istasyonKodu, cid: `lot:${karar.no}`, adet: sayilan, simdi }, gunluk);
  return { karar, sayilan };
}

async function kabuluSay(db: Db, kullanici: Kullanici, g: { kimlik: string; emirNo: string; istasyonKodu: string; cid: string; adet: number; simdi: number }, gunluk: Gunluk): Promise<void> {
  const isMerkeziId = (await istasyonlar(db, { pasiflerDahil: true })).find((i) => i.kod === g.istasyonKodu)?.isMerkeziId;
  const isMerkezi = (await isMerkezleri(db, { pasiflerDahil: true })).find((m) => m.id === isMerkeziId)?.kod ?? null;
  const satir = {
    cid: g.cid, at: g.simdi, machine: g.istasyonKodu, wc: isMerkezi, mc: null, orderNo: g.emirNo, pkgId: g.kimlik, kind: 'good', delta: g.adet, cycleMs: null, planMs: null,
    toplu: true, emirdenKabul: true,
  };
  await kayitEkle(db, kullanici, 'counts', [satir], 'tmi', gunluk);
  const sonuc = await sorgular.sayimYansimasi(db, g.cid);
  if (sonuc?.sonuc !== 'yazildi') throw cakisma(`${ILETILER.lotSayilamadi}${sonuc?.neden ? ` ${sonuc.neden}` : ''}`);
}
