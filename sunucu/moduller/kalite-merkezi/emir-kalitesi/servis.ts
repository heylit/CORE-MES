import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirKaliteListesi, KmEmirKaliteSatiri, KmEmirKaliteSorgusu, KmEmirKilidi, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmNumunePlani } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import { sayfaliListe, uygulananSayfaBoyu } from '#cekirdek/liste.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { istasyonlar } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirlerinTakipLotlari } from '../../stok/disari.ts';
import {
  acikEmirKimlikleri, adimHedefleri, adimUretilenleri, bitenEmirKimlikleri, emirAdimlari, gizliAdimlar, isEmriOzeti, kapanisSonuclari, kontrolLotuNumarasiMi, uretimEmriOzetleri, type EmirAdimi, type UretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import { adimTerminalHalleri, type AdimTerminalHali } from '../adim-terminali.ts';
import { ilkParcaResimleri } from '../ilk-parca-olcusu/servis.ts';
import { opunBalonlari } from '../ilk-parca-olcusu/kurallar.ts';
import { AQL_SIKI, STUDYO_ILETILER, lotAnahtari, lotSikiligi, type AqlSinifi, type MuayenePlani } from '../kurallar.ts';
import { bostaPlanlar } from '../emir-plani/sorgular.ts';
import { adimPlanlari } from '../numune-plani/servis.ts';
import { etkinAqlKurallari, muayenePlaniOner, topluMuayeneOkumasi } from '../servis.ts';
import { balonKarakteristikleri } from '../sorgular.ts';
import { gosterilenRevizyonlar } from '../studyo.ts';
import {
  adimHali, kaliteIsiVar, lotHali, lotNumuneleri, lotOlcuSecimi, parcaYeriVar, partiHesabi, partiSayimlari, planEksigi, planKilidi, kararinTuru, lotGecmisleri, siradakiKaliteIsi, uretimNumuneleri, type AdimPartisi, type KaliteBalonu, type LotGecmisi,
} from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const ayniAql = (x: MuayenePlani['ayar'], y: MuayenePlani['ayar']): boolean => x.seviye === y.seviye && x.kr === y.kr && x.mj === y.mj && x.mn === y.mn;

interface EmirHesabi { emir: UretimEmriOzeti; adimlar: KmEmirAdimi[]; satir: KmEmirKaliteSatiri; resimler: number[]; bagliPlanlar: ReadonlySet<number> }

const grupla = <T>(l: readonly T[], anahtar: (x: T) => number): Map<number, T[]> => {
  const m = new Map<number, T[]>();
  for (const x of l) { const k = anahtar(x), v = m.get(k); if (v === undefined) m.set(k, [x]); else v.push(x); }
  return m;
};

// Bölünmemiş adım tek, numarasız partidir.
const adiminPartileri = (hal: AdimTerminalHali | undefined, adet: number, sayilan: number | null): AdimPartisi[] =>
  (hal !== undefined && hal.partiler.length > 0 ? hal.partiler.map((p) => ({ no: p.no, adet: p.adet, sayilan: p.sayilan, lot: p.lot ?? null })) : [{ no: null, adet, sayilan, lot: null }]);

const lotRetleri = (lotlar: ReadonlyMap<number, readonly LotGecmisi[]>): sorgular.LotReddi[] =>
  [...lotlar].flatMap(([isEmriId, l]) => l.flatMap((x) => x.retler.map((an) => ({ isEmriId, parti: x.karar.parti, an }))));
// Reddedilen lotun yeniden karara sunulan adedi; ret yoksa ya da terminal başka bir reti gösteriyorsa null.
function sunulanAdet(p: Pick<AdimPartisi, 'no' | 'adet'>, lot: LotGecmisi | undefined, hal: AdimTerminalHali | undefined): number | null {
  if (lot?.karar.sonuc !== 'Ret') return null;
  const s = hal?.sunumlar?.find((x) => x.parti === p.no && x.onceki === lot.karar.no);
  return s === undefined ? null : Math.max(0, p.adet - s.dusen);
}

// Emirlerin kalite hesabı, verilen sırayla; emir ve adım sayısından bağımsız sayıda sorgu (liste bütün açık emirleri hesaplar).
async function hesapla(db: Db, emirIdleri: readonly number[]): Promise<EmirHesabi[]> {
  const ozetler = await uretimEmriOzetleri(db, emirIdleri);
  if (ozetler.size === 0) return [];
  const gizli = await gizliAdimlar(db, [...ozetler.keys()]);
  const adimlar = (await emirAdimlari(db, [...ozetler.keys()])).filter((a) => a.durum !== 'iptal' && !gizli.has(a.isEmriId));
  const isEmriIdleri = adimlar.map((a) => a.isEmriId);
  const nolar = [...new Set([...ozetler.values()].flatMap((e) => (e.malzemeNo === null ? [] : [e.malzemeNo])))];
  const parcalar = await malzemeOzetleri(db, nolar);
  const istasyonHaritasi = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const { rota, kimlikler, gecerli, parca: parcaninPlanlari, emir: emrinPlanlari } = await adimPlanlari(db, adimlar.flatMap((a) => {
    const malzemeNo = ozetler.get(a.uretimEmriId)!.malzemeNo;
    return malzemeNo === null ? [] : [{ isEmriId: a.isEmriId, malzemeNo, opNo: a.opNo }];
  }));
  const resimler = await ilkParcaResimleri(db, nolar);
  const siniflar = new Map((await balonKarakteristikleri(db, [...resimler.values()].flat().flatMap((r) => r.balonlar.map((b) => b.id)))).map((k) => [k.balonId, k.sinif]));
  const hedefler = await adimHedefleri(db, [...ozetler.keys()]);
  const uretilen = await adimUretilenleri(db, isEmriIdleri);
  const terminal = await adimTerminalHalleri(db, isEmriIdleri);
  const lotlar = lotGecmisleri(await sorgular.terminalLotKararlari(db, [...ozetler.keys()])), retler = lotRetleri(lotlar);
  const olcumler = grupla(await sorgular.parcaOlcumleri(db, isEmriIdleri, retler), (o) => o.isEmriId);
  const sirasizlar = grupla(await sorgular.sirasizOlcumler(db, isEmriIdleri, retler), (o) => o.isEmriId);

  const kaliteMi = (a: EmirAdimi): boolean => !a.fason && a.istasyonId !== null && istasyonHaritasi.get(a.istasyonId)?.tip === 'kalite';
  const kaliteAdimlari = adimlar.filter(kaliteMi);
  const okuma = topluMuayeneOkumasi(db);
  const malzemesi = (a: EmirAdimi): number | null => ozetler.get(a.uretimEmriId)!.malzemeNo;
  const aqlKurallari = await etkinAqlKurallari(db, kaliteAdimlari.flatMap((a) => {
    const malzemeNo = malzemesi(a);
    return malzemeNo === null ? [] : [{ anahtar: String(a.isEmriId), isEmriId: a.isEmriId, malzemeNo, opNo: a.opNo, uretimEmriId: a.uretimEmriId }];
  }));

  const hesaplanan: (KmEmirAdimi & { uretimEmriId: number })[] = [];
  for (const a of adimlar) {
    const malzemeNo = malzemesi(a), parca = malzemeNo === null ? undefined : parcalar.get(malzemeNo);
    // Emrin kendisi plan dışıysa (parçasız, partilere dağıtılmış, arşiv) bütün adımları plan dışıdır; kontrol adımı yalnız kendisi plan dışı olandır.
    const e = ozetler.get(a.uretimEmriId)!, emirPlanDisi = e.arsiv || e.ustKayit || malzemeNo === null;
    const tur = a.fason ? 'fason' : a.planDisi && !emirPlanDisi ? 'muayene' : kaliteMi(a) ? 'kalite' : 'uretim';
    const olculur = tur === 'uretim' || tur === 'kalite';
    const parcaRotasi = (malzemeNo === null ? undefined : rota.get(malzemeNo)) ?? [];
    const operasyon = kimlikler.get(a.isEmriId) ?? null;
    // Kimliksiz adımın (rotasız emir) operasyonu, bugün o numarayı taşıyan operasyondur (ilk parça ölçüsüyle aynı).
    const etkinOperasyon = operasyon ?? parcaRotasi.find((o) => o.opNo === a.opNo)?.operasyonId ?? null;
    const balonlar: KaliteBalonu[] = !olculur || malzemeNo === null ? [] : (resimler.get(malzemeNo) ?? []).flatMap((r) => opunBalonlari(r, etkinOperasyon)).map((b) => ({ ...b, sinif: siniflar.get(b.id) ?? null }));
    const balonHaritasi = new Map(balonlar.map((b) => [b.id, b]));
    const numunePlani = gecerli.get(a.isEmriId), kurallar = numunePlani?.kurallar ?? [];
    const lotKurali = (l: KmNumunePlani['kurallar'] | null | undefined) => l?.find((k) => k.ne === 'aql');
    const emrinLotKurali = lotKurali(emrinPlanlari.get(a.isEmriId)?.kurallar), gecenLotKurali = emrinLotKurali ?? lotKurali(parcaninPlanlari.get(a.isEmriId)?.kurallar);
    const uretildi = uretilen.get(a.isEmriId), sayilan = uretildi === undefined ? null : uretildi.saglam + uretildi.hatali;
    const adet = hedefler.get(a.isEmriId) ?? e.adet;
    const hal = terminal.get(a.isEmriId), basladi = a.durum !== 'bekliyor';
    const { partiler, partisiz } = !olculur ? { partiler: [], partisiz: 0 } : partiSayimlari(adiminPartileri(hal, adet, sayilan), sayilan, a.durum === 'tamam');
    const aql = aqlKurallari.get(String(a.isEmriId));
    const adiminOlcumleri = olcumler.get(a.isEmriId) ?? [], adiminSirasizlari = sirasizlar.get(a.isEmriId) ?? [], adiminLotlari = lotlar.get(a.isEmriId) ?? [];
    let durduruldu = false, tabanGecti = false, aqlPlani: MuayenePlani | null = null;
    const satirlar: KmEmirAdimi['partiler'] = [];
    const lotPlani = (no: number | null, N: number, yenidenSunum: boolean) =>
      muayenePlaniOner(db, { parcaNo: parca?.kod ?? '', N, ayar: null, aqlKurali: aql?.ayar ?? null, ...(kontrolLotuNumarasiMi(no) ? { kontrolLotu: { isEmriId: a.isEmriId, no } } : {}), ...(yenidenSunum ? { yenidenSunum: true as const } : {}) }, okuma);
    const lotOlculeri = async (plan: MuayenePlani | null) =>
      lotOlcuSecimi(gecenLotKurali, (plan?.siddet ?? lotSikiligi(await okuma.lotlar(), lotAnahtari(parca?.kod ?? '', ''))) === AQL_SIKI, balonlar);
    const hesap = (parti: AdimPartisi, lot: LotGecmisi | undefined, tur1: number, plan: MuayenePlani | null, numuneler: ReturnType<typeof lotNumuneleri>, istenen?: readonly KaliteBalonu[]) => partiHesabi({
      parti, numuneler, plan, ...(istenen === undefined ? {} : { istenen }), kalite: tur === 'kalite', basladi, balonlar: balonHaritasi, olcumler: adiminOlcumleri.filter((o) => o.parti === parti.no && o.tur === tur1),
      sirasiz: adiminSirasizlari.filter((o) => o.parti === parti.no && o.tur === tur1), karar: lot?.karar ?? null,
    });
    for (const p of partiler) {
      const lot = adiminLotlari.find((l) => l.karar.parti === p.no), lotAdedi = lot?.adet ?? p.adet;
      let plan: MuayenePlani | null = null;
      if (tur === 'kalite') {
        const oneri = await lotPlani(p.no, lotAdedi, lot?.adet != null);
        if ('durduruldu' in oneri) durduruldu = true;
        if ('plan' in oneri) {
          plan = oneri.plan;
          aqlPlani ??= oneri.plan;
          if (aql?.kaynak === 'emir' && !ayniAql(oneri.plan.ayar, aql.ayar)) { tabanGecti = true; aqlPlani = oneri.plan; }
        }
      }
      const lotunkiler = tur === 'kalite' ? await lotOlculeri(plan) : undefined;
      if (lotunkiler?.cikarilan === true && emrinLotKurali !== undefined) tabanGecti = true;
      const numuneler = lotunkiler === undefined ? uretimNumuneleri(kurallar, balonlar, p.adet) : durduruldu ? { kumeler: [], numuneler: [] } : lotNumuneleri(plan, lotunkiler.balonlar, lotAdedi);
      const satir = hesap(p, lot, kararinTuru(lot), plan, numuneler, lotunkiler?.balonlar);
      // Ayıklanan lot yeniden karara sunulur: numunesi ve ölçümü kalan adet için baştan alınır, reddedilen turun ölçümü durur.
      const sunulan = a.durum === 'tamam' ? null : sunulanAdet(p, lot, hal);
      if (sunulan === null || lot === undefined) { satirlar.push(satir); continue; }
      const oneri = await lotPlani(p.no, sunulan, true), yeniPlan = 'plan' in oneri ? oneri.plan : null, yeniOlculer = (await lotOlculeri(yeniPlan)).balonlar;
      const { siniflar: s, kumeler, numuneler: n, yapilan, sinirDisi, olculecek } = hesap({ ...p, adet: sunulan }, undefined, lot.retler.length, yeniPlan, lotNumuneleri(yeniPlan, yeniOlculer, sunulan), yeniOlculer);
      satirlar.push({ ...satir, yeniden: { onceki: lot.karar.no, adet: sunulan, siniflar: s, kumeler, numuneler: n, yapilan, sinirDisi, olculecek } });
    }
    const { taban: _taban, ...aqlAyari } = aql?.ayar ?? { taban: null };
    const lotAyari = aqlPlani?.ayar ?? (aql === undefined ? null : aqlAyari as MuayenePlani['ayar']);
    const planli = tur === 'kalite' || kurallar.length > 0;
    const gecerliPartiler = new Set(partiler.map((p) => p.no));
    const guncel = (malzemeNo === null ? undefined : resimler.get(malzemeNo))?.flatMap((r) => r.balonlar.map((b) => b.id)) ?? [];
    const guncelBalonlar = new Set(guncel);
    hesaplanan.push({
      uretimEmriId: a.uretimEmriId, isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, istasyon: a.istasyonId === null ? null : istasyonHaritasi.get(a.istasyonId)?.ad ?? null, tur, durum: a.durum,
      sayilan, adet, balonlar: balonlar.map((b) => b.id), kritik: balonlar.filter((b) => b.kritik).length,
      plan: !olculur || !planli ? null : {
        kaynak: tur === 'uretim' ? (numunePlani?.emreOzel === true ? 'emir' : 'parca') : aql === undefined ? 'genel' : aql.kaynak === 'op' ? 'parca' : aql.kaynak, kurallar,
        aql: tur !== 'kalite' ? null : lotAyari as NonNullable<KmEmirAdimi['plan']>['aql'], tabanGecti: tur === 'kalite' && tabanGecti,
        siddet: tur !== 'kalite' ? null : lotSikiligi(await okuma.lotlar(), lotAnahtari(parca?.kod ?? '', '')),
      },
      planKilidi: olculur ? planKilidi(a.durum, satirlar) : null,
      terminalEski: tur === 'uretim' && numunePlani?.emreOzel === false && (hal?.numuneSurumleri ?? []).some((x) => x !== numunePlani.surum),
      terminalde: hal?.terminalde ?? false, ...adimHali({ tur, balon: balonlar.length, planli, durduruldu, basladi, partiler: satirlar }),
      sirasiz: adiminSirasizlari.reduce((t, s) => t + s.adet, 0) + adiminOlcumleri.filter((o) => !gecerliPartiler.has(o.parti)).length,
      eskiRevizyon: new Set(adiminOlcumleri.filter((o) => !guncelBalonlar.has(o.balonId)).map((o) => `${String(o.parti)}:${String(o.sira)}`)).size,
      partisiz, partiler: satirlar,
    });
  }
  const bagliPlanlar = new Set([...emrinPlanlari.values()].map((p) => p.id));
  const emrinAdimlari = grupla(hesaplanan, (a) => a.uretimEmriId);
  return [...new Set(emirIdleri)].flatMap((id): EmirHesabi[] => {
    const e = ozetler.get(id);
    if (e === undefined) return [];
    const kendi = (emrinAdimlari.get(id) ?? []).map(({ uretimEmriId: _u, ...a }): KmEmirAdimi => a);
    const parca = e.malzemeNo === null ? undefined : parcalar.get(e.malzemeNo);
    const parcaResimleri = (e.malzemeNo === null ? undefined : resimler.get(e.malzemeNo)) ?? [];
    const olcu = parcaResimleri.reduce((t, r) => t + r.balonlar.length, 0);
    const olculenler = kendi.filter((a) => a.tur === 'uretim' || a.tur === 'kalite'), partiler = kendi.flatMap((a) => a.partiler);
    const suAnki = [...kendi].reverse().find((a) => (a.sayilan ?? 0) > 0) ?? kendi[0];
    return [{
      emir: e, bagliPlanlar, adimlar: kendi, resimler: parcaResimleri.map((r) => r.id),
      satir: {
        id, emirNo: e.emirNo, parcaNo: parca?.kod ?? null, parcaAdi: parca?.ad ?? null, adet: e.adet, termin: e.teslim, durum: e.durum,
        suAnki: suAnki === undefined ? null : { opNo: suAnki.opNo, ad: suAnki.ad, sayilan: suAnki.sayilan },
        olcu, planli: olculenler.filter((a) => a.plan !== null && a.balonlar.length > 0).length, olculen: olculenler.length,
        olcum: {
          yapilan: partiler.reduce((t, p) => t + p.yapilan, 0), toplam: partiler.reduce((t, p) => t + p.numuneler.length, 0), sinirDisi: partiler.reduce((t, p) => t + p.sinirDisi, 0),
        },
        lot: lotHali(kendi), is: siradakiKaliteIsi(olcu, kendi),
      },
    }];
  });
}

const terminSirasi = (x: KmEmirKaliteSatiri, y: KmEmirKaliteSatiri): number =>
  (x.termin ?? '9999').localeCompare(y.termin ?? '9999') || turkceKarsilastir(x.emirNo, y.emirNo);

export async function emirKaliteListesi(db: Db, g: KmEmirKaliteSorgusu): Promise<KmEmirKaliteListesi> {
  // Deneme işaretli emir listelerde görünmez (3395 madde 2); bağlantısı açılır.
  const gizli = new Set(await denemeIsaretliKimlikler(db, 'uretim_emri'));
  const aranan = (g.ara ?? '').toLocaleLowerCase('tr');
  const acik = (await hesapla(db, (await acikEmirKimlikleri(db)).flatMap((e) => (gizli.has(e.id) ? [] : [e.id])))).map((h) => h.satir)
    .filter((s) => aranan === '' || [s.emirNo, s.parcaNo, s.parcaAdi].some((m) => m !== null && m.toLocaleLowerCase('tr').includes(aranan))).sort(terminSirasi);
  const suzulen = { is: acik.filter((s) => kaliteIsiVar(s.is)), plan: acik.filter(planEksigi), acik };
  const sayilar = { is: suzulen.is.length, plan: suzulen.plan.length, acik: acik.length };
  if (g.goster === 'biten') {
    const biten = await bitenEmirKimlikleri(db, { ara: g.ara || null, sayfa: g.sayfa, sayfaBoyu: uygulananSayfaBoyu(g.sayfaBoyu) });
    return { ...biten, satirlar: (await hesapla(db, biten.satirlar)).map((h) => h.satir), sayilar };
  }
  const l = suzulen[g.goster];
  return { ...await sayfaliListe(g, { say: () => Promise.resolve(l.length), satirlar: (d) => Promise.resolve(l.slice(d.atla, d.atla + d.sinir)) }), sayilar };
}

export async function emirKalitesi(db: Db, uretimEmriId: number): Promise<KmEmirKalitesi> {
  const [h] = await hesapla(db, [uretimEmriId]);
  if (h === undefined) throw bulunamadi(STUDYO_ILETILER.emirYok);
  const { emir, satir } = h;
  const kapandi = (await kapanisSonuclari(db, [uretimEmriId])).get(uretimEmriId) != null;
  const kilit: KmEmirKilidi | null = kapandi ? 'kapandi' : emir.durum === 'iptal' ? 'iptal' : emir.ustKayit ? 'partilerde' : null;
  const resimler = await sorgular.resimKunyeleri(db, h.resimler);
  const revizyonlar = await gosterilenRevizyonlar(db, resimler);
  const bosta = (await bostaPlanlar(db, [uretimEmriId])).filter((p) => !h.bagliPlanlar.has(p.id));
  const hammadde = (await emirlerinTakipLotlari(db, [uretimEmriId])).get(uretimEmriId)?.hammadde ?? [];
  return {
    id: emir.id, emirNo: emir.emirNo, malzemeNo: emir.malzemeNo, parcaNo: satir.parcaNo, parcaAdi: satir.parcaAdi, adet: emir.adet, termin: emir.teslim, durum: emir.durum,
    resimler: resimler.map((r) => ({ id: r.id, ad: r.ad, revizyon: revizyonlar.get(r.id) ?? null })), olcu: satir.olcu,
    malzemeLotlari: [...new Set(hammadde.flatMap((x) => (x.lotNo === null ? [] : [x.lotNo])))], kilit, is: satir.is, adimlar: h.adimlar,
    bostaPlanlar: [...new Set(bosta.map((p) => p.opNo))].sort((x, y) => x - y).map((opNo) => ({ opNo })),
  };
}

export async function parcaninOlcumleri(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number; yeniden: boolean }): Promise<KmParcaOlcumu[]> {
  if (!(await emirAdimlari(db, [g.uretimEmriId])).some((a) => a.isEmriId === g.isEmriId)) throw bulunamadi(STUDYO_ILETILER.isEmriEmirDisi);
  const lotlar = lotGecmisleri(await sorgular.terminalLotKararlari(db, [g.uretimEmriId])), lot = lotlar.get(g.isEmriId)?.find((l) => l.karar.parti === g.parti);
  const satirlar = await sorgular.parcaninOlcumleri(db, { ...g, tur: g.yeniden ? lot?.retler.length ?? 0 : kararinTuru(lot), retler: lotRetleri(lotlar) });
  const adlar = await kisiAdlari(db, satirlar.map((o) => o.kisiId));
  return satirlar.map(({ kisiId, ...o }) => ({ ...o, kisi: adlar.get(kisiId) ?? null }));
}

// Kontrol lotunun kararı verildikten sonra o lotun parçasına ölçüm yazılmaz ve düzeltilmez: karar bu ölçümlere dayanır. Reddedilen lot yeniden
// sunuluyorsa ölçüm, sunulan adedin parçasına yeni turla yazılır.
export async function lotuKararliMi(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number }): Promise<boolean> {
  const lot = lotGecmisleri(await sorgular.terminalLotKararlari(db, [g.uretimEmriId])).get(g.isEmriId)?.find((l) => l.karar.parti === g.parti);
  if (lot === undefined) return false;
  if (lot.karar.sonuc === 'Kabul' || (await isEmriOzeti(db, g.isEmriId))?.durum === 'tamam') return true;
  const hal = (await adimTerminalHalleri(db, [g.isEmriId])).get(g.isEmriId);
  const parti = adiminPartileri(hal, await adiminAdedi(db, g), null).find((p) => p.no === g.parti);
  const sunulan = parti === undefined ? null : sunulanAdet(parti, lot, hal);
  return sunulan === null || g.sira > sunulan;
}

// Emir sayfasından verilen lot kararı, o lotta ölçülüp sınır dışı çıkan parçadan az kusurlu yazamaz.
export async function kontrolLotuKusurlari(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null }): Promise<Record<AqlSinifi, number>> {
  const [h] = await hesapla(db, [g.uretimEmriId]);
  const parti = h?.adimlar.find((a) => a.isEmriId === g.isEmriId)?.partiler.find((p) => p.no === g.parti);
  const bulunan = new Map((parti?.yeniden ?? parti)?.siniflar?.map((s) => [s.sinif, s.bulunan]));
  return { Kritik: bulunan.get('Kritik') ?? 0, Majör: bulunan.get('Majör') ?? 0, Minör: bulunan.get('Minör') ?? 0 };
}

// Ölçüm silinemez: pencere açıkken yeniden bölünen işin eski partisine ya da adedini aşan sıraya yazılmaz.
export async function olcumYeriVar(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number }): Promise<boolean> {
  return parcaYeriVar(adiminPartileri((await adimTerminalHalleri(db, [g.isEmriId])).get(g.isEmriId), await adiminAdedi(db, g), null), g.parti, g.sira);
}
const adiminAdedi = async (db: Db, g: { uretimEmriId: number; isEmriId: number }): Promise<number> =>
  (await adimHedefleri(db, [g.uretimEmriId])).get(g.isEmriId) ?? (await uretimEmriOzetleri(db, [g.uretimEmriId])).get(g.uretimEmriId)?.adet ?? 0;
export const adimdaOlcumVarMi = (db: Db, isEmriId: number): Promise<boolean> => sorgular.adimdaOlcumVarMi(db, isEmriId);
