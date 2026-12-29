import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { EmirMalzemeHazirlaCevabi, EmirMalzemeHazirlaGovdesi, MalzemeIstegiDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirTedarikDurumlari } from '../../satin-alma/disari.ts';
import { acikEmirKimlikleri, bolunmeAileleri, emriStoktanOnceKilitle, emirlerinAdimIstasyonlari, emirlerinMalzemeIhtiyaci, hataliKolTekrarlari, type AcikEmirKimligi } from '../../uretim-emirleri/disari.ts';
import { ADIMA_VERILEN_TURLER, adimaVerilen, binde, bindenMetin, bolunenVerilenler, emreVerilen, ilkAdimaGiren, ilkHmAdimi, istegeKalan, istegiAdiminMi, istekAcilisDurumu, malzemeAdimlari, malzemeEngeli, type EmirIsiGirdisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { istekSirasiAl } from './baska-istek.ts';
import { firmadakiHamlar } from './firmadaki-ham.ts';
import { belgeNo } from './ortak.ts';
import { depodakiMiktar, malzemeIstegiGecir } from './teslim.ts';
import { emirlerinParcaBirimleri, type ParcaBirimi } from './uretim.ts';
import { ihtiyacaVerilen } from './verilen.ts';

// 4638 D3: emrin ilk hammadde adımının malzemesi; malzeme adıma verilince (V2: teslim alınan ile net sarfın büyüğü ihtiyacı karşılayınca)
// verilmiş sayılır. Üst kayıt (partilere dağıtılmış ana emir) okunmaz; kolları kendi emridir. 4655 D5: emir satırı yalnız Üretim emri
// işleri sayfasındadır (Depo işlerinden kalktı, karar 4655 a madde 3).
const ACIK_ISTEK: readonly MalzemeIstegiDurumu[] = ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'];

export interface IlkAdim { girdi: EmirIsiGirdisi; istasyonId: number | null; acikIstekler: AcikIstek[] }
// Yolda teslimi yoksa kalan isteğin miktarıdır; tamamı yoldaysa sıfırdır.
export interface AcikIstek { id: number; no: string; malzemeId: number; miktar: string; durum: MalzemeIstegiDurumu; yoldaTeslimNo: string | null; yolda: bigint; kalan: bigint }
type TedarikOku = typeof emirTedarikDurumlari;
export const ilkAdimlar = (db: Db, emirler: readonly AcikEmirKimligi[], tedarikOku: TedarikOku = emirTedarikDurumlari): Promise<IlkAdim[]> => malzemeAdimiOku(db, emirler, tedarikOku, false);
// 4746: emrin malzeme isteyen bütün adımları (hammadde, yarımamul, ticari mal). Emrin kendi parçası (adım çıktısı, ürün) malzeme sayılmaz:
// onun işi parçanındır (parca-hazirla).
export const emirMalzemeAdimlari = (db: Db, emirler: readonly AcikEmirKimligi[], tedarikOku: TedarikOku = emirTedarikDurumlari): Promise<IlkAdim[]> => malzemeAdimiOku(db, emirler, tedarikOku, true);
async function malzemeAdimiOku(db: Db, emirler: readonly AcikEmirKimligi[], tedarikOku: TedarikOku, hepsi: boolean): Promise<IlkAdim[]> {
  const uygun = emirler.filter((e) => e.malzemeNo !== null);
  const ids = uygun.map((e) => e.id);
  if (ids.length === 0) return [];
  // 4722: hatalı parçanın kolunda tekrarlanan adımın malzemesi parçanın kendisidir; depo yeniden vermez.
  const tekrarlar = new Set((await hataliKolTekrarlari(db, ids)).map((t) => `${String(t.emirId)}|${String(t.opNo)}`));
  // Bölünen emirde verilen ailece okunur: üste verilen malzeme partilerindir (kapalı ve dağıtılmış üyeler dahil).
  const aile = await bolunmeAileleri(db, ids);
  const okunan = [...new Set([...ids, ...aile.map((x) => x.id)])];
  const hamIhtiyaclar = await emirlerinMalzemeIhtiyaci(db, okunan);
  const ihtiyaclar = new Map([...hamIhtiyaclar].map(([id, l]) => [id, (l ?? []).filter((x) => !tekrarlar.has(`${String(id)}|${String(x.opNo)}`))]));
  const kartlar = await malzemeOzetleri(db, [...new Set([...ihtiyaclar.values()].flatMap((l) => l.map((x) => x.malzemeNo)))]);
  const adimlar = await emirlerinAdimIstasyonlari(db, ids);
  const teslimler = await sorgular.emirlerinTeslimAlinani(db, okunan);
  // 5028: istasyondan çekilen de verilendir; ağaçta paylaştırılmış gelir, burada yeniden dağıtılmaz.
  const cekilenler = new Map((await ihtiyacaVerilen(db, okunan)).map((v) => [`${String(v.emirId)}|${String(v.malzemeId)}`, v]));
  const firmada = await firmadakiHamlar(db, [...ihtiyaclar.values()].flatMap((l) => l.map((x) => x.malzemeNo)));
  const istekler = (await sorgular.emirIstekleri(db, okunan)).filter((i) => ACIK_ISTEK.includes(i.durum));
  const yoldaki = new Map((await sorgular.yoldaTeslimleri(db, istekler.map((i) => i.istekId))).map((t) => [t.istekId, t]));
  const fisler = new Map((await sorgular.emirlerinSonRezerveFisi(db, ids)).map((f) => [f.emirId, f.belgeNo]));
  // 4638 D4: satın alma okunamazsa kaynak düşer (okuma işleminde ara nokta yok); tedarik boş uydurulmaz, tür "okunamadı" olur.
  const tedarikler = await tedarikOku(db, ids, []);
  const kendiParcasi = hepsi ? await emirlerinParcaBirimleri(db, ids) : new Map<number, ParcaBirimi[]>();
  const verilirMi = (e: AcikEmirKimligi, m: number): boolean =>
    m !== e.malzemeNo && ADIMA_VERILEN_TURLER.has(kartlar.get(m)?.tur ?? '') && !(kendiParcasi.get(e.id) ?? []).some((p) => p.malzemeId === m && p.statuId === null && p.opNo !== null);
  const ilkler = uygun.flatMap((e) => {
    const satirlar = ihtiyaclar.get(e.id) ?? [];
    const istasyonu = (opNo: number) => adimlar.get(e.id)?.adimlar.find((a) => a.opNo === opNo)?.istasyon ?? null;
    const tum = malzemeAdimlari(satirlar, (m) => verilirMi(e, m)).map((a) => ({ ...a, istasyonId: istasyonu(a.opNo)?.id ?? null }));
    const ilk = ilkHmAdimi(satirlar, (m) => kartlar.get(m)?.tur === 'hammadde');
    return (hepsi ? tum : ilk === null ? [] : [ilk]).map((a) => ({ e, ilk: a, tum, istasyon: istasyonu(a.opNo) }));
  });
  const rezerveler = await sorgular.rezerveler(db, [...new Set(ilkler.flatMap((x) => [...x.ilk.ihtiyac.keys()]))]);
  const acikMiktar = (i: { istekId: number; miktar: string }): { no: string | null; yolda: bigint; kalan: bigint } => {
    const y = yoldaki.get(i.istekId);
    return { no: y?.no ?? null, yolda: binde(y?.yolda ?? '0'), kalan: y === undefined ? binde(i.miktar) : istegeKalan(i.miktar, y) };
  };
  const teslimi = (emirId: number, malzemeId: number): bigint => binde(teslimler.find((t) => t.emirId === emirId && t.malzemeId === malzemeId)?.miktar ?? '0');
  const cekileni = (emirId: number, malzemeId: number): { miktar: bigint; gercek: bigint } => {
    const v = cekilenler.get(`${String(emirId)}|${String(malzemeId)}`);
    // Gönderimle firmaya geçen ham madde işe verilmiştir, dönüşte sarfa yazılır; depo ikinci kez vermez (5464).
    const miktar = binde(v?.miktar ?? '0') + firmada.isin(malzemeId, emirId);
    return { miktar, gercek: miktar - binde(v?.kapanan ?? '0') };
  };
  const istenen = (emirId: number, malzemeId: number): bigint =>
    istekler.filter((i) => i.uretimEmriId === emirId && i.malzemeId === malzemeId).reduce((t, i) => { const m = acikMiktar(i); return t + m.yolda + m.kalan; }, 0n);
  const aileler = new Map([...new Set(ilkler.flatMap((x) => [...x.ilk.ihtiyac.keys()]))].map((m) => {
    const uyeler = aile.map((x) => ({ ...x, ihtiyac: malzemeAdimlari(hamIhtiyaclar.get(x.id) ?? [], (n) => n === m).reduce((t, a) => t + a.ihtiyac.get(m)!, 0n), verilen: teslimi(x.id, m), cekilen: cekileni(x.id, m).gercek }));
    return [m, { verilen: bolunenVerilenler(uyeler), istenen: bolunenVerilenler(uyeler.map((x) => ({ ...x, verilen: x.verilen + istenen(x.id, m) }))) }] as const;
  }));
  const gereken = [...new Set(ilkler.flatMap((x) => [...x.ilk.ihtiyac.keys()]))];
  const serbestler = new Map<number, bigint>();
  for (const b of await sorgular.istekStoklari(db, gereken)) serbestler.set(b.malzemeId, (serbestler.get(b.malzemeId) ?? 0n) + binde(b.miktar));
  const karantinalar = new Map((await sorgular.depodakiKararBekleyen(db, gereken)).map((b) => [b.malzemeId, binde(b.miktar)]));
  const sonuc: IlkAdim[] = [];
  for (const { e, ilk, tum, istasyon } of ilkler) {
    const malzemeler = [...ilk.ihtiyac].map(([malzemeId, ihtiyac]) => {
      const rezerve = rezerveler.filter((r) => r.uretimEmriId === e.id && r.malzemeId === malzemeId).reduce((a, r) => a + binde(r.miktar), 0n);
      const k = kartlar.get(malzemeId);
      const a = aileler.get(malzemeId);
      const teslim = a?.verilen.get(e.id) ?? teslimi(e.id, malzemeId);
      const cekilen = cekileni(e.id, malzemeId);
      const toplam = emreVerilen(teslim, cekilen.miktar);
      const verilen = adimaVerilen(toplam, tum, ilk.opNo, malzemeId);
      const kapanan = tum.find((t) => t.ihtiyac.has(malzemeId))?.opNo === ilk.opNo ? toplam - emreVerilen(teslim, cekilen.gercek) : 0n;
      const ustteIstenen = (a?.istenen.get(e.id) ?? 0n) - teslim - istenen(e.id, malzemeId);
      const siparis = tedarikler.find((t) => t.uretimEmriId === e.id && t.malzemeNo === malzemeId && t.asama === 'siparis');
      const engel = malzemeEngeli({
        serbest: serbestler.get(malzemeId) ?? 0n, karantinada: karantinalar.get(malzemeId) ?? 0n, birim: k?.birim ?? null,
        siparis: siparis === undefined ? null : { no: siparis.siparisNo, termin: siparis.termin },
      });
      return { malzemeId, ad: k?.ad ?? k?.kod ?? null, birim: k?.birim ?? null, ihtiyac, verilen, kapanan, rezerve, ustteIstenen: ustteIstenen > 0n ? ustteIstenen : 0n, engel };
    });
    const acik = istekler.filter((i) => i.uretimEmriId === e.id && ilk.ihtiyac.has(i.malzemeId) && istegiAdiminMi(i, tum, ilk.opNo)).map((i): AcikIstek => {
      const y = acikMiktar(i);
      return { id: i.istekId, no: i.no, malzemeId: i.malzemeId, miktar: i.miktar, durum: i.durum, yoldaTeslimNo: y.no, yolda: y.yolda, kalan: y.kalan };
    });
    // Sıradaki iş kalanı olan istektir; hepsi yoldaysa istasyonun teslim alması beklenir.
    const siradaki = acik.find((i) => i.kalan > 0n) ?? acik[0];
    sonuc.push({
      girdi: {
        emirId: e.id, emirNo: e.emirNo, acilma: e.acilma, opNo: ilk.opNo, istasyonAd: istasyon?.ad ?? null, malzemeler,
        istek: siradaki === undefined ? null : { id: siradaki.id, durum: siradaki.durum, yolda: siradaki.yolda, kalan: siradaki.kalan }, rezerveFisNo: fisler.get(e.id) ?? null,
        tedarik: tedarikler.filter((t) => t.uretimEmriId === e.id && t.malzemeNo !== null && ilk.ihtiyac.has(t.malzemeNo))
          .map((t) => ({ asama: t.asama, talepNo: t.talepNo, talepDurumu: t.talepDurumu, siparisNo: t.siparisNo, termin: t.termin })),
      },
      istasyonId: istasyon?.id ?? null,
      acikIstekler: acik,
    });
  }
  return sonuc;
}

// 4695 D5: ilk adıma giren parça ve ilk teslim alımının anı; kayıt eksikse (teslim yok, yolda, açık istek) null. Yalnız okur.
export interface IlkGirenIstegi { uretimEmriId: number; bilesenler: readonly { malzemeId: number; miktar: string }[] }
export async function ilkAdimGireni(db: Db, g: IlkGirenIstegi): Promise<{ giren: number; ilkAlim: string } | null> {
  if (g.bilesenler.length === 0) return null;
  const kartlar = await malzemeOzetleri(db, g.bilesenler.map((b) => b.malzemeId));
  const hammaddeler = g.bilesenler.filter((b) => kartlar.get(b.malzemeId)?.tur === 'hammadde');
  if (hammaddeler.length === 0) return null;
  const teslimler = await sorgular.emrinNetTeslimi(db, g.uretimEmriId, hammaddeler.map((b) => b.malzemeId));
  const ilkAlim = teslimler.map((t) => t.ilkAlim).filter((z) => z !== null).sort()[0];
  if (ilkAlim === undefined) return null;
  const acik = new Set((await sorgular.emirIstekleri(db, [g.uretimEmriId])).filter((i) => ACIK_ISTEK.includes(i.durum)).map((i) => i.malzemeId));
  const giren = ilkAdimaGiren(hammaddeler, teslimler, acik);
  return giren === null ? null : { giren, ilkAlim };
}

// "Malzeme hazırla" (V3, Risk 2-3): ilk adımın eksik her malzemesi için istek depo kişisi adına açılır ve aynı işlemde hazırlanır; hazırlama
// reddedilirse istekler de açılmaz (işlem geri döner). İki yetki ayrı denetlenir: uç stok.transfer'i, burada stok.istek. Kimlik basış
// başınadır: aynı anahtar aynı istekleri döner; istek iptal edilip yeniden basılınca yeni anahtar yeni istek açar.
export async function emirMalzemesiHazirla(db: Db, k: Kullanici, emirId: number, g: EmirMalzemeHazirlaGovdesi): Promise<EmirMalzemeHazirlaCevabi> {
  if (!islemVarMi(k, 'stok.istek')) throw yetkiYok();
  // Eksik, açık isteklerden hesaplanır; iki ayrı basış aynı anda okursa ikisi de aynı eksiği açar. Emir başına sıraya girer.
  await istekSirasiAl(db, emirId);
  await emriStoktanOnceKilitle(db, emirId);
  const [e] = await acikEmirKimlikleri(db, emirId);
  if (e === undefined) throw gecersiz('Emir açık değil; malzeme hazırlanmaz.');
  const a = g.opNo === undefined ? (await ilkAdimlar(db, [e]))[0] : (await emirMalzemeAdimlari(db, [e])).find((x) => x.girdi.opNo === g.opNo);
  if (a === undefined) throw gecersiz(g.opNo === undefined ? `Emir ${e.emirNo}: hammadde bileşeni olan adım yok.` : `Emir ${e.emirNo}: OP ${String(g.opNo)} depodan malzeme istemiyor.`);
  const kok = `emir:${emirId}:${g.kaynakKimligi.trim()}`;
  const onceki = await sorgular.istekleriKoktan(db, `${kok}:`);
  if (onceki.length > 0) return { istekler: onceki.map((i) => ({ id: i.id, no: i.no, malzemeId: i.malzemeId })).sort((x, y) => x.id - y.id) };
  const acilan: EmirMalzemeHazirlaCevabi['istekler'] = [];
  for (const m of a.girdi.malzemeler.filter((x) => g.malzemeId === undefined || x.malzemeId === g.malzemeId)) {
    const istenen = a.acikIstekler.filter((i) => i.malzemeId === m.malzemeId).reduce((t, i) => t + binde(i.miktar), 0n);
    const eksik = m.ihtiyac - m.verilen - istenen - (m.ustteIstenen ?? 0n);
    if (eksik <= 0n) continue;
    const miktar = bindenMetin(eksik);
    const id = await sorgular.istekAc(db, {
      no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi: `${kok}:${m.malzemeId}`, malzemeId: m.malzemeId, miktar,
      istasyonId: a.istasyonId, uretimEmriId: emirId, aciklama: `Depo hazırladı (emir ${e.emirNo}, OP ${a.girdi.opNo}).`, kisiId: k.id,
      durum: istekAcilisDurumu(await depodakiMiktar(db, m.malzemeId), miktar),
    });
    if (id === null) continue;
    const i = (await sorgular.istekBul(db, id))!;
    await malzemeIstegiGecir(db, k, id, 'hazirla', { surum: i.surum });
    acilan.push({ id, no: i.no, malzemeId: m.malzemeId });
  }
  if (acilan.length === 0) throw cakisma(`Emir ${e.emirNo}: ${g.opNo === undefined ? 'ilk adımın' : `OP ${String(g.opNo)}`} malzemesi zaten istendi ya da verildi.`);
  return { istekler: acilan };
}
