import * as akis from '../moduller/akis/disari.ts';
import { firmaOzeti } from '../moduller/musteri-tedarikci/disari.ts';
import { acilSiparisOnaylandi, teklifDene } from '../moduller/plan/disari.ts';
import { bekleyenBelgeler, siparislerinLogoEksikleri } from '../moduller/logo/disari.ts';
import * as projeler from '../moduller/projeler/disari.ts';
import { satisSatiriAcikTalepleriKilitle, satisSatiriAcikTalepNolari, satisSatiriBagliKalemler } from '../moduller/satin-alma/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import {
  musteriProjesiOkuyucuKaydet, satisProjesiAciciKaydet, satisProjesiAdYaziciKaydet, satisProjesiOkuyucuKaydet, silinenTeklifArsivleyiciKaydet, siparisProjeBaglayiciKaydet,
} from '../moduller/siparisler/disari.ts';
import { acikSevkIsleri, ayirmaNotu, talepNotu, adetEtkisiCozucusu, type AdetEtkisiCozucusu, bagliSevkCozucusu, bagliTalepCozucusu, fazlaliSiparisCozucusu, iadeEkli, satirIadeleri, siparisIadeCozucusu, iadeYerineCozuculeri, bekleyenLogoBelgeleriOkuyucuKaydet, siparisLogoEksigiOkuyucuKaydet, rfqDegistiDinle, rfqKlasorOzeti, bagliEmirCozucusu, kalemEmirCozucusu, takvimEmirCozucusu, kapanisEksigiCozucusu, siparisAyrintisi, siparisDegistiDinle, siparisIptalEdildiDinle, siparisKapandiDinle, siparisOnayiGeriAlindiDinle, siparisOnaylandiDinle, siparisRevizeEdildiDinle, teklifDenemeCozucusu, rfqToplantiCozucusu, teslimSevkiCozucusu, type TeslimSevki } from '../moduller/siparisler/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import { rfqToplantilari as toplantiRfqToplantilari } from '../moduller/toplantilar/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';
import { type Zincir, musteriMi, firmaBilgisi, siparisBilgisi, siparisOku, esitle } from './ortak.ts';

// Tip denetimi derlemede yakalar; işlevin çalışma anında yokluğu (ihraç adı değişti, modül yarım yüklendi) burada yakalanır.
// 4324 D1: teslim performansının fiili sevki depo çıkışıdır. Ürün çıkışı emrinin satırına ve takvim satırına, sipariş kalemi çıkışı
// kendi satırına bağlanır; gün tesis günüdür.
const teslimSevkleri = sevkiyat.siparisDepoCikislari && uretimEmirleri.siparisSatirlarininEmirTakvimleri && (async (db: Db, satirIdleri: readonly number[]): Promise<TeslimSevki[]> => {
  const emirler = new Map((await uretimEmirleri.siparisSatirlarininEmirTakvimleri(db, satirIdleri)).map((e) => [e.emirId, e]));
  const cikislar = await sevkiyat.siparisDepoCikislari(db, satirIdleri, [...emirler.keys()]);
  return cikislar.flatMap((c) => {
    const emir = c.uretimEmriId === null ? undefined : emirler.get(c.uretimEmriId);
    const satirId = emir?.satirId ?? c.satisSiparisSatiriId;
    if (satirId === null) return [];
    return [{ kalemId: c.kalemId, satirId, takvimId: emir === undefined ? c.satisTakvimId : emir.takvimId, adet: c.adet, gun: tesisGunu(Date.parse(c.depoZamani)), zaman: c.depoZamani, emirden: emir !== undefined }];
  });
});
// 3429-3 F2: stok ile siparişler birbirini ithal etmez; sipariş kalemleri stoka buradan verilir.
const siparisStokAyirmasi = siparisAyrintisi && teslimSevkleri && stok.siparisAyirmalariniEsitle && (async (db: Db, olay: { siparisId: number; kullanici: { id: number }; adediArtanlar?: readonly number[] | undefined }) => {
  const sp = await siparisAyrintisi(db, olay.siparisId);
  const cikan = new Map<number, number>();
  for (const s of await teslimSevkleri(db, sp.satirlar.map((k) => k.id))) cikan.set(s.satirId, (cikan.get(s.satirId) ?? 0) + Number(s.adet));
  // 5818: ayırma, iadenin yerine gidecek adedi de kapsar.
  const iadeler = await satirIadeleri(db, sp.satirlar.map((k) => k.id));
  await stok.siparisAyirmalariniEsitle(db, olay.kullanici.id, {
    siparisId: sp.id, siparisNo: sp.no, firmaId: sp.firmaId, onayli: sp.durum === 'onayli',
    kalemler: sp.satirlar.map((k) => ({
      id: k.id, malzemeNo: k.malzemeNo, ad: k.malzemeAdi ?? k.malzemeKodu ?? `Kart ${String(k.malzemeNo)}`, miktar: iadeEkli({ miktar: k.miktar, takvim: [] }, iadeler.get(k.id)).miktar, birim: k.birim, stoktan: k.karsilama === 'stok', cikan: cikan.get(k.id) ?? 0,
      artti: olay.adediArtanlar?.includes(k.id) === true,
    })),
  });
});
// 4895: sipariş adedi. Kilit sırası sipariş, kalemlerin emirleri, siparişin bütün satış satırları; depo çıkışı da emir, satış satırı sırasındadır.
const siparisAdedi = uretimEmirleri.siparisAdediHesapla && stok.siparisSatirininAyirmasi && satisSatiriAcikTalepNolari && uretimEmirleri.siparisEmirleriniKilitle && sevkiyat.siparisinSevkleriniKilitle && sevkiyat.satirlarinSayilanSevkleri && (((db, kullanici, siparisId) => ({
  kilitle: async (satirIdleri) => {
    await uretimEmirleri.siparisEmirleriniKilitle(db, satirIdleri);
    await sevkiyat.siparisinSevkleriniKilitle(db, siparisId);
  },
  hesapla: (g) => uretimEmirleri.siparisAdediHesapla(db, kullanici, { ...g, siparisId }),
  sevkler: async (satirIdleri) => {
    const sayilan = await sevkiyat.satirlarinSayilanSevkleri(db, satirIdleri);
    const emirSatiri = new Map((await uretimEmirleri.siparisSatirlarininEmirTakvimleri(db, satirIdleri)).map((e) => [e.emirId, e.satirId]));
    const acik = (await sevkiyat.siparisinSevkleri(db, siparisId)).filter((s) => s.durum !== 'yolda' && s.durum !== 'tamamlandi');
    return new Map(satirIdleri.map((id) => [id, {
      sayilan: (sayilan.get(id) ?? []).reduce((t, s) => t + s.adet, 0),
      acikIsler: acikSevkIsleri(acik.filter((s) => (s.uretimEmriId === null ? s.satisSiparisSatiriId : emirSatiri.get(s.uretimEmriId)) === id)),
    }]));
  },
  karsilamaNotlari: async (kalemler) => {
    const notlar = new Map<number, string>();
    for (const k of kalemler) {
      const not = k.karsilama === 'stok' ? ayirmaNotu(k.yeni, k.eski, k.cikan, await stok.siparisSatirininAyirmasi(db, k.satirId), k.birim)
        : k.karsilama === 'satin-al' && k.yeni !== k.eski ? talepNotu(await satisSatiriAcikTalepNolari(db, [k.satirId]), k.yeni < k.eski) : null;
      if (not !== null) notlar.set(k.satirId, not);
    }
    return notlar;
  },
})) satisfies AdetEtkisiCozucusu);
async function siparisZinciri(db: Db, id: number): Promise<Zincir | null> {
  const sp = await siparisOku(db, id);
  const f = sp === null ? null : await firmaOzeti(db, sp.firmaId);
  return sp === null || f === null ? null : { tur: 'siparis', firma: firmaBilgisi(f), siparis: siparisBilgisi(sp) };
}
// 3829 dilim 2b: RFQ belge klasörü müşterinin "Satış RFQ" klasörü altında; RFQ yalnız müşteri firmasına açılır (SIP-RFQ).
async function rfqZinciri(db: Db, id: number): Promise<Zincir | null> {
  const r = await rfqKlasorOzeti(db, id);
  const f = r === null ? null : await firmaOzeti(db, r.firmaId);
  return r === null || f === null || !musteriMi(f.tur) ? null : { tur: 'rfq', firma: firmaBilgisi(f), rfq: { id: r.id, no: r.no, musteriRfqNo: r.musteriRfqNo, konu: r.konu, iptal: r.iptal } };
}
const siparisEsitle = esitle(siparisZinciri);
const rfqEsitle = esitle(rfqZinciri);

// `siparisler` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function siparislerBaglari(): Bag[] {
  return [
    // 4612 a: teklifin müşteri projesi projelerde açılır, okunur, adı yazılır; silinen teklifin bağsız projesi arşive gider.
    bag('sipariş listesi -> bekleyen Logo belgeleri', bekleyenLogoBelgeleriOkuyucuKaydet, bekleyenBelgeler),
    bag('sipariş listesi -> siparişin Logo\'da kalan satırları', siparisLogoEksigiOkuyucuKaydet, siparislerinLogoEksikleri),
    bag('teklif -> müşteri projesi açılışı', satisProjesiAciciKaydet, projeler.satisProjesiAc),
    bag('teklif -> proje bilgisi', satisProjesiOkuyucuKaydet, projeler.satisProjeleri),
    bag('teklif -> müşterinin projeleri', musteriProjesiOkuyucuKaydet, projeler.musteriSatisProjeleri),
    bag('teklif -> proje adı', satisProjesiAdYaziciKaydet, projeler.satisProjesiAdiYaz),
    bag('teklif silindi -> proje arşivi', silinenTeklifArsivleyiciKaydet, projeler.silinenTeklifProjeleriniArsivle),
    bag('sipariş kaydı -> proje sipariş bağı', siparisProjeBaglayiciKaydet, projeler.satisSiparisiniBagla),
    bag('sipariş onaylandı -> plan acil sipariş', siparisOnaylandiDinle, acilSiparisOnaylandi),
    // 3272: onayda proje ve emirler kendiliğinden açılır (acil siparişin emri açıldıktan sonra: o kalem yeniden açılmaz). Onay geri alınınca
    // dokunulmamış emir kalemden çözülür, iptalde iptal olur (3272-3 a). Rota, satın alma ve stok uretim-emirlerini ithal eder; çözücüyle gelir.
    bag('sipariş onaylandı -> proje ve emir açılışı', siparisOnaylandiDinle, uretimEmirleri.siparisOnaylandiAc),
    bag('sipariş onayı geri alındı -> emirler kalemden çözülür', siparisOnayiGeriAlindiDinle, uretimEmirleri.siparisOnayiGeriAlindiCoz),
    bag('sipariş iptal edildi -> dokunulmamış emirler iptal', siparisIptalEdildiDinle, uretimEmirleri.siparisIptalEdildiIptal),
    bag('sipariş kapandı -> başlamamış emirler iptal', siparisKapandiDinle, uretimEmirleri.siparisKapandiIptal),
    // 4819: ayırma eşitlemesinden önce: satış satırı kilidi ayırma kilidinden önce alınır, depo çıkışı da bu sırayladır; ters sıra ikisini
    // birbirine kilitlerdi.
    bag('sipariş değişti -> sevkiyat sipariş kalemi', siparisDegistiDinle, sevkiyat.siparisDegistiYansit),
    // 3429-3 F2: "Stoktan" kalemin depoya ayırma isteği siparişin her değişikliğinde (açılış, düzenleme, her durum geçişi) eşitlenir: onayda açılır,
    // onay geri alınınca, iptalde ve kapanışta kapanır. Yeni sürüm (SIP-40) kalem, miktar ve yolu değiştirmez. Eşitleme tekrarlanabilir.
    bag('sipariş değişti -> stok ayırma isteği', siparisDegistiDinle, siparisStokAyirmasi),
    // 3244 b, 3254 a: yeniden onaylanan siparişin termini bağlı proje bitişine ve başlamamış emir teslimine kayar; elle değişen bağsızdır.
    bag('sipariş onaylandı -> proje bitişi', siparisOnaylandiDinle, projeler.projeBitisiniSiparisTermineKaydir),
    bag('sipariş onaylandı -> emir teslimi', siparisOnaylandiDinle, uretimEmirleri.emirTeslimleriniSiparisTermineKaydir),
    // 3427-4 a: onaylı siparişin yeni sürümünde termin değişmiş olabilir; proje bitişi ve başlamamış emir teslimi onaydaki gibi kayar.
    bag('sipariş yeni sürüm -> proje bitişi', siparisRevizeEdildiDinle, projeler.projeBitisiniSiparisTermineKaydir),
    bag('sipariş yeni sürüm -> emir teslimi', siparisRevizeEdildiDinle, uretimEmirleri.emirTeslimleriniSiparisTermineKaydir),
    // 3429-3 F3: satın alma talebine bağlı "Satın al" kalemi de emre bağlı kalem gibi kilitlidir (SIP-19).
    // 3429-3 F4: işe girmiş emirsiz sevk kalemi de aynı kilidi verir.
    bag('emre, talebe ya da sevk işine bağlı kalemler -> sipariş düzenleme', kalemEmirCozucusu,
      uretimEmirleri.emreBagliSiparisSatirlari && satisSatiriBagliKalemler && sevkiyat.sevkeBagliSiparisSatirlari && (async (db: Db, satirIdleri: readonly number[]) => new Set([
        ...await uretimEmirleri.emreBagliSiparisSatirlari(db, satirIdleri), ...await satisSatiriBagliKalemler(db, satirIdleri),
        ...await sevkiyat.sevkeBagliSiparisSatirlari(db, satirIdleri),
      ]))),
    // 4323 a: parti emri teslim takvimi satırına bağlıdır; bağlı satırın adedi sipariş düzenlemesinde değişmez.
    bag('emre bağlı teslim takvimi satırları -> sipariş düzenleme', takvimEmirCozucusu, uretimEmirleri.emreBagliTakvimSatirlari),
    bag('talebe bağlı kalemler -> sipariş iptali', bagliTalepCozucusu, satisSatiriAcikTalepleriKilitle),
    bag('siparişin sevkleri -> sipariş iptali', bagliSevkCozucusu, sevkiyat.siparisinSevkleriniKilitle),
    bag('sipariş adedi -> emirler ve sevkler', adetEtkisiCozucusu, siparisAdedi),
    bag('sipariş akışı eksikleri -> sipariş kapatma', kapanisEksigiCozucusu, akis.siparisKapanisEksikleri),
    bag('teslim performansı -> depo çıkışları (sevkiyat, emir takvim bağı)', teslimSevkiCozucusu, teslimSevkleri),
    bag('müşteri iadeleri -> siparişin kalanı ve iade kararı (5818)', siparisIadeCozucusu, stok.siparisIadeleri),
    bag('müşteriden dönenin yerine üretim emri (5818)', iadeYerineCozuculeri, uretimEmirleri.iadeYerineUretimleri && uretimEmirleri.iadeYerineEngeli && uretimEmirleri.iadeYerineEmriAcabilir && uretimEmirleri.iadeYerineKilidi && uretimEmirleri.iadeYerineEmriAc && stok.yeniIseSerbest && (() => ({
      uretimler: uretimEmirleri.iadeYerineUretimleri, engel: uretimEmirleri.iadeYerineEngeli, acabilir: uretimEmirleri.iadeYerineEmriAcabilir, kilitle: uretimEmirleri.iadeYerineKilidi, ac: uretimEmirleri.iadeYerineEmriAc,
      serbest: async (db: Db, k: { satirId: number; malzemeNo: number }) => (await stok.yeniIseSerbest(db, [k.malzemeNo], { iadesizSatir: k.satirId })).get(k.malzemeNo)?.serbest ?? 0,
    }))),
    bag('sipariş listesinin fazla süzgeci -> sevkiyat', fazlaliSiparisCozucusu, sevkiyat.fazlaliSiparisler),
    bag('teklif denemesi -> siparişler (planlama motoru)', teklifDenemeCozucusu, teklifDene),
    bag('RFQ toplantıları -> siparişler (4001-7)', rfqToplantiCozucusu, toplantiRfqToplantilari),
    // 2103-2 b: satıra bağlı emirlere siparişten açılan projelerin emirleri eklenir (iş emri olmayan emir proje okumasında yoktur).
    bag('bağlı emirler -> sipariş iptali', bagliEmirCozucusu, uretimEmirleri.siparisSatirlarininEmirleri && projeler.siparisinProjeleri && uretimEmirleri.dokunulmamisEmirIdleri && uretimEmirleri.baskaSiparisinEmirleri && (async (
      db: Db, g: { siparisId: number; satirIdleri: readonly number[] },
    ) => {
      const idler = [...(await uretimEmirleri.siparisSatirlarininEmirleri(db, g.satirIdleri)).values()].flat();
      const durumlar = await uretimEmirleri.emirDurumlari(db, idler);
      const nolar = await uretimEmirleri.emirNolari(db, idler);
      const emirler = new Map(idler.flatMap((id) => { const durum = durumlar.get(id); return durum === undefined ? [] : [[id, { emirNo: nolar.get(id) ?? String(id), durum }] as const]; }));
      for (const p of await projeler.siparisinProjeleri(db, g.siparisId)) {
        const isler = await uretimEmirleri.projeninIsEmirleri(db, p.id);
        // 5827: ortak projedeki başka siparişin işi bu siparişin iptalini durdurmaz (2103-2 b yalnız sahibi bilinmeyen emirde sürer).
        const baskasinin = await uretimEmirleri.baskaSiparisinEmirleri(db, g.siparisId, isler.map((x) => x.uretimEmriId));
        for (const ie of isler) {
          if (!baskasinin.has(ie.uretimEmriId) && !emirler.has(ie.uretimEmriId)) emirler.set(ie.uretimEmriId, { emirNo: ie.emirNo, durum: ie.emirDurumu });
        }
      }
      // 3272-3 a: siparişten açılmış, dokunulmamış emir iptali kilitlemez; sipariş iptalinde o emir de iptal olur.
      const dokunulmamis = await uretimEmirleri.dokunulmamisEmirIdleri(db, [...emirler.keys()]);
      return [...emirler].flatMap(([id, e]) => (dokunulmamis.has(id) ? [] : [e]));
    })),
    bag('sipariş değişti -> ortak dosyalar sipariş klasörü', siparisDegistiDinle, (db: Db, o: { siparisId: number; kullanici: { id: number } }) => siparisEsitle(db, o.kullanici.id, o.siparisId)),
    bag('RFQ değişti -> ortak dosyalar RFQ belge klasörü', rfqDegistiDinle, (db: Db, o: { rfqId: number; kullanici: { id: number } }) => rfqEsitle(db, o.kullanici.id, o.rfqId)),
  ];
}
