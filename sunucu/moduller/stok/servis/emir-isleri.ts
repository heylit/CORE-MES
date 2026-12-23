import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { EmirMalzemeHazirlaCevabi, EmirMalzemeHazirlaGovdesi, MalzemeIstegiDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirTedarikDurumlari } from '../../satin-alma/disari.ts';
import { acikEmirKimlikleri, bolunmeAileleri, emirlerinAdimIstasyonlari, emirlerinMalzemeIhtiyaci, hataliKolTekrarlari, type AcikEmirKimligi } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, bolunenVerilenler, emreVerilen, ilkAdimaGiren, ilkHmAdimi, istegeKalan, istekAcilisDurumu, type EmirIsiGirdisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { belgeNo } from './ortak.ts';
import { depodakiMiktar, malzemeIstegiGecir } from './teslim.ts';

// 4638 D3: emrin ilk hammadde adımının malzemesi; malzeme adıma verilince (V2: teslim alınan ile net sarfın büyüğü ihtiyacı karşılayınca)
// verilmiş sayılır. Üst kayıt (partilere dağıtılmış ana emir) okunmaz; kolları kendi emridir. 4655 D5: emir satırı yalnız Üretim emri
// işleri sayfasındadır (Depo işlerinden kalktı, karar 4655 a madde 3).
const ACIK_ISTEK: readonly MalzemeIstegiDurumu[] = ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'];

export interface IlkAdim { girdi: EmirIsiGirdisi; istasyonId: number | null; acikIstekler: AcikIstek[] }
// Yolda teslimi yoksa kalan isteğin miktarıdır; tamamı yoldaysa sıfırdır.
export interface AcikIstek { id: number; no: string; malzemeId: number; miktar: string; yoldaTeslimNo: string | null; yolda: bigint; kalan: bigint }
type TedarikOku = typeof emirTedarikDurumlari;
export async function ilkAdimlar(db: Db, emirler: readonly AcikEmirKimligi[], tedarikOku: TedarikOku = emirTedarikDurumlari): Promise<IlkAdim[]> {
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
  const sarflar = await sorgular.emirlerinNetSarfi(db, okunan);
  const istekler = (await sorgular.emirIstekleri(db, okunan)).filter((i) => ACIK_ISTEK.includes(i.durum));
  const yoldaki = new Map((await sorgular.yoldaTeslimleri(db, istekler.map((i) => i.istekId))).map((t) => [t.istekId, t]));
  const fisler = new Map((await sorgular.emirlerinSonRezerveFisi(db, ids)).map((f) => [f.emirId, f.belgeNo]));
  // 4638 D4: satın alma okunamazsa kaynak düşer (okuma işleminde ara nokta yok); tedarik boş uydurulmaz, tür "okunamadı" olur.
  const tedarikler = await tedarikOku(db, ids, []);
  const ilkler = uygun.flatMap((e) => { const ilk = ilkHmAdimi(ihtiyaclar.get(e.id) ?? [], (m) => kartlar.get(m)?.tur === 'hammadde'); return ilk === null ? [] : [{ e, ilk }]; });
  const rezerveler = await sorgular.rezerveler(db, [...new Set(ilkler.flatMap((x) => [...x.ilk.ihtiyac.keys()]))]);
  const acikMiktar = (i: { istekId: number; miktar: string }): { no: string | null; yolda: bigint; kalan: bigint } => {
    const y = yoldaki.get(i.istekId);
    return { no: y?.no ?? null, yolda: binde(y?.yolda ?? '0'), kalan: y === undefined ? binde(i.miktar) : istegeKalan(i.miktar, y) };
  };
  const verileni = (emirId: number, malzemeId: number): bigint =>
    emreVerilen(...([teslimler, sarflar] as const).map((l) => binde(l.find((t) => t.emirId === emirId && t.malzemeId === malzemeId)?.miktar ?? '0')) as [bigint, bigint]);
  const istenen = (emirId: number, malzemeId: number): bigint =>
    istekler.filter((i) => i.uretimEmriId === emirId && i.malzemeId === malzemeId).reduce((t, i) => { const m = acikMiktar(i); return t + m.yolda + m.kalan; }, 0n);
  const aileler = new Map([...new Set(ilkler.flatMap((x) => [...x.ilk.ihtiyac.keys()]))].map((m) => {
    const uyeler = aile.map((x) => ({ ...x, ihtiyac: ilkHmAdimi(hamIhtiyaclar.get(x.id) ?? [], (n) => n === m)?.ihtiyac.get(m) ?? 0n, verilen: verileni(x.id, m) }));
    return [m, { verilen: bolunenVerilenler(uyeler), istenen: bolunenVerilenler(uyeler.map((x) => ({ ...x, verilen: x.verilen + istenen(x.id, m) }))) }] as const;
  }));
  const sonuc: IlkAdim[] = [];
  for (const { e, ilk } of ilkler) {
    const malzemeler = [...ilk.ihtiyac].map(([malzemeId, ihtiyac]) => {
      const rezerve = rezerveler.filter((r) => r.uretimEmriId === e.id && r.malzemeId === malzemeId).reduce((a, r) => a + binde(r.miktar), 0n);
      const k = kartlar.get(malzemeId);
      const a = aileler.get(malzemeId);
      const verilen = a?.verilen.get(e.id) ?? verileni(e.id, malzemeId);
      const ustteIstenen = (a?.istenen.get(e.id) ?? 0n) - verilen - istenen(e.id, malzemeId);
      return { malzemeId, ad: k?.ad ?? k?.kod ?? null, birim: k?.birim ?? null, ihtiyac, verilen, rezerve, ustteIstenen: ustteIstenen > 0n ? ustteIstenen : 0n };
    });
    const acik = istekler.filter((i) => i.uretimEmriId === e.id && ilk.ihtiyac.has(i.malzemeId)).map((i): AcikIstek & { durum: MalzemeIstegiDurumu } => {
      const y = acikMiktar(i);
      return { id: i.istekId, no: i.no, malzemeId: i.malzemeId, miktar: i.miktar, durum: i.durum, yoldaTeslimNo: y.no, yolda: y.yolda, kalan: y.kalan };
    });
    // Sıradaki iş kalanı olan istektir; hepsi yoldaysa istasyonun teslim alması beklenir.
    const siradaki = acik.find((i) => i.kalan > 0n) ?? acik[0];
    const istasyon = adimlar.get(e.id)?.adimlar.find((a) => a.opNo === ilk.opNo)?.istasyon ?? null;
    sonuc.push({
      girdi: {
        emirId: e.id, emirNo: e.emirNo, acilma: e.acilma, opNo: ilk.opNo, istasyonAd: istasyon?.ad ?? null, malzemeler,
        istek: siradaki === undefined ? null : { id: siradaki.id, durum: siradaki.durum, yolda: siradaki.yolda, kalan: siradaki.kalan }, rezerveFisNo: fisler.get(e.id) ?? null,
        tedarik: tedarikler.filter((t) => t.uretimEmriId === e.id && t.malzemeNo !== null && ilk.ihtiyac.has(t.malzemeNo))
          .map((t) => ({ asama: t.asama, talepNo: t.talepNo, talepDurumu: t.talepDurumu, siparisNo: t.siparisNo, termin: t.termin })),
      },
      istasyonId: istasyon?.id ?? null,
      acikIstekler: acik.map(({ durum: _durum, ...i }) => i),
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
  await islemKilidiAl(db, 'stok.emir-malzeme-hazirla', emirId);
  const [e] = await acikEmirKimlikleri(db, emirId);
  if (e === undefined) throw gecersiz('Emir açık değil; malzeme hazırlanmaz.');
  const [a] = await ilkAdimlar(db, [e]);
  if (a === undefined) throw gecersiz(`Emir ${e.emirNo}: hammadde bileşeni olan adım yok.`);
  const kok = `emir:${emirId}:${g.kaynakKimligi.trim()}`;
  const onceki = await sorgular.istekleriKoktan(db, `${kok}:`);
  if (onceki.length > 0) return { istekler: onceki.map((i) => ({ id: i.id, no: i.no, malzemeId: i.malzemeId })).sort((x, y) => x.id - y.id) };
  const acilan: EmirMalzemeHazirlaCevabi['istekler'] = [];
  for (const m of a.girdi.malzemeler) {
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
  if (acilan.length === 0) throw cakisma(`Emir ${e.emirNo}: ilk adımın malzemesi zaten istendi ya da verildi.`);
  return { istekler: acilan };
}
