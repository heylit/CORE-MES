import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirKaliteListesi, KmEmirKaliteSatiri, KmEmirKaliteSorgusu, KmEmirKilidi, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import { sayfaliListe, uygulananSayfaBoyu } from '#cekirdek/liste.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { istasyonlar } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirlerinTakipLotlari } from '../../stok/disari.ts';
import {
  acikEmirKimlikleri, adimHedefleri, adimUretilenleri, bitenEmirKimlikleri, emirAdimlari, gizliAdimlar, kapanisSonuclari, uretimEmriOzetleri, type EmirAdimi, type UretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import { adimTerminalHalleri, type AdimTerminalHali } from '../adim-terminali.ts';
import { ilkParcaResimleri } from '../ilk-parca-olcusu/servis.ts';
import { opunBalonlari } from '../ilk-parca-olcusu/kurallar.ts';
import { STUDYO_ILETILER, lotAnahtari, lotSikiligi, type MuayenePlani } from '../kurallar.ts';
import { bostaPlanlar } from '../emir-plani/sorgular.ts';
import { adimPlanlari } from '../numune-plani/servis.ts';
import { etkinAqlKurallari, muayenePlaniOner, topluMuayeneOkumasi } from '../servis.ts';
import { balonKarakteristikleri } from '../sorgular.ts';
import { gosterilenRevizyonlar } from '../studyo.ts';
import {
  adimHali, kaliteIsiVar, kuralinBalonlari, lotHali, lotNumuneleri, parcaYeriVar, partiHesabi, partiSayimlari, planEksigi, planKilidi, siradakiKaliteIsi, sonLotKararlari, uretimNumuneleri, type AdimPartisi, type KaliteBalonu,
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
  (hal !== undefined && hal.partiler.length > 0 ? hal.partiler.map((p) => ({ no: p.no, adet: p.adet, sayilan: p.sayilan })) : [{ no: null, adet, sayilan }]);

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
  const { rota, kimlikler, gecerli, emir: emrinPlanlari } = await adimPlanlari(db, adimlar.flatMap((a) => {
    const malzemeNo = ozetler.get(a.uretimEmriId)!.malzemeNo;
    return malzemeNo === null ? [] : [{ isEmriId: a.isEmriId, malzemeNo, opNo: a.opNo }];
  }));
  const resimler = await ilkParcaResimleri(db, nolar);
  const siniflar = new Map((await balonKarakteristikleri(db, [...resimler.values()].flat().flatMap((r) => r.balonlar.map((b) => b.id)))).map((k) => [k.balonId, k.sinif]));
  const hedefler = await adimHedefleri(db, [...ozetler.keys()]);
  const uretilen = await adimUretilenleri(db, isEmriIdleri);
  const terminal = await adimTerminalHalleri(db, isEmriIdleri);
  const olcumler = grupla(await sorgular.parcaOlcumleri(db, isEmriIdleri), (o) => o.isEmriId);
  const sirasizlar = grupla(await sorgular.sirasizOlcumler(db, isEmriIdleri), (o) => o.isEmriId);
  const kararlar = sonLotKararlari(await sorgular.terminalLotKararlari(db, [...ozetler.keys()]));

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
    const lotKurali = numunePlani?.emreOzel === true ? kurallar.find((k) => k.ne === 'aql') : undefined;
    const lotBalonlari = lotKurali === undefined ? balonlar : kuralinBalonlari(lotKurali, balonlar);
    const uretildi = uretilen.get(a.isEmriId), sayilan = uretildi === undefined ? null : uretildi.saglam + uretildi.hatali;
    const adet = hedefler.get(a.isEmriId) ?? e.adet;
    const hal = terminal.get(a.isEmriId), basladi = a.durum !== 'bekliyor';
    const { partiler, partisiz } = !olculur ? { partiler: [], partisiz: 0 } : partiSayimlari(adiminPartileri(hal, adet, sayilan), sayilan, a.durum === 'tamam');
    const aql = aqlKurallari.get(String(a.isEmriId));
    const adiminOlcumleri = olcumler.get(a.isEmriId) ?? [], adiminSirasizlari = sirasizlar.get(a.isEmriId) ?? [], adiminKararlari = kararlar.get(a.isEmriId) ?? [];
    let durduruldu = false, tabanGecti = false, aqlPlani: MuayenePlani | null = null;
    const satirlar: KmEmirAdimi['partiler'] = [];
    for (const p of partiler) {
      let plan: MuayenePlani | null = null;
      if (tur === 'kalite') {
        const oneri = await muayenePlaniOner(db, { parcaNo: parca?.kod ?? '', N: p.adet, ayar: null, aqlKurali: aql?.ayar ?? null }, okuma);
        if ('durduruldu' in oneri) durduruldu = true;
        if ('plan' in oneri) {
          plan = oneri.plan;
          aqlPlani ??= oneri.plan;
          if (aql?.kaynak === 'emir' && !ayniAql(oneri.plan.ayar, aql.ayar)) { tabanGecti = true; aqlPlani = oneri.plan; }
        }
      }
      const numuneler = tur === 'kalite' ? (durduruldu ? { kumeler: [], numuneler: [] } : lotNumuneleri(plan, lotBalonlari, p.adet)) : uretimNumuneleri(kurallar, balonlar, p.adet);
      satirlar.push(partiHesabi({
        parti: p, numuneler, plan, kalite: tur === 'kalite', basladi, balonlar: balonHaritasi, olcumler: adiminOlcumleri.filter((o) => o.parti === p.no),
        sirasiz: adiminSirasizlari.filter((o) => o.parti === p.no), karar: adiminKararlari.find((k) => k.parti === p.no) ?? null,
      }));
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
  const bosta = (await bostaPlanlar(db, uretimEmriId)).filter((p) => !h.bagliPlanlar.has(p.id));
  const hammadde = (await emirlerinTakipLotlari(db, [uretimEmriId])).get(uretimEmriId)?.hammadde ?? [];
  return {
    id: emir.id, emirNo: emir.emirNo, malzemeNo: emir.malzemeNo, parcaNo: satir.parcaNo, parcaAdi: satir.parcaAdi, adet: emir.adet, termin: emir.teslim, durum: emir.durum,
    resimler: resimler.map((r) => ({ id: r.id, ad: r.ad, revizyon: revizyonlar.get(r.id) ?? null })), olcu: satir.olcu,
    malzemeLotlari: [...new Set(hammadde.flatMap((x) => (x.lotNo === null ? [] : [x.lotNo])))], kilit, is: satir.is, adimlar: h.adimlar,
    bostaPlanlar: [...new Set(bosta.map((p) => p.opNo))].sort((x, y) => x - y).map((opNo) => ({ opNo })),
  };
}

export async function parcaninOlcumleri(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number }): Promise<KmParcaOlcumu[]> {
  if (!(await emirAdimlari(db, [g.uretimEmriId])).some((a) => a.isEmriId === g.isEmriId)) throw bulunamadi(STUDYO_ILETILER.isEmriEmirDisi);
  const satirlar = await sorgular.parcaninOlcumleri(db, g);
  const adlar = await kisiAdlari(db, satirlar.map((o) => o.kisiId));
  return satirlar.map(({ kisiId, ...o }) => ({ ...o, kisi: adlar.get(kisiId) ?? null }));
}

// Kontrol lotunun kararı verildikten sonra o lotun parçasına ölçüm yazılmaz ve düzeltilmez: karar bu ölçümlere dayanır.
export async function lotuKararliMi(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null }): Promise<boolean> {
  return (sonLotKararlari(await sorgular.terminalLotKararlari(db, [g.uretimEmriId])).get(g.isEmriId) ?? []).some((k) => k.parti === g.parti);
}

// Ölçüm silinemez: pencere açıkken yeniden bölünen işin eski partisine ya da adedini aşan sıraya yazılmaz.
export async function olcumYeriVar(db: Db, g: { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number }): Promise<boolean> {
  const adet = (await adimHedefleri(db, [g.uretimEmriId])).get(g.isEmriId) ?? (await uretimEmriOzetleri(db, [g.uretimEmriId])).get(g.uretimEmriId)?.adet ?? 0;
  return parcaYeriVar(adiminPartileri((await adimTerminalHalleri(db, [g.isEmriId])).get(g.isEmriId), adet, null), g.parti, g.sira);
}
