import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type {
  PpapAdayCevabi, PpapDosyaCevabi, PpapIcerik, PpapDosyaOzeti, PpapListeCevabi, PpapOgesi, PpapPaketCevabi, PpapPaketListesiCevabi, PpapPswDurumu, PpapMusteriKarari,
  ppapAcGovdesi, ppapEkGovdesi, ppapMusteriKarariGovdesi, ppapOgeGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { PPAP_ICERIKLI_OGELER, PPAP_OGE_SAYISI, PPAP_PAKET_BICIMI, PPAP_DEGISIKLIK_SINIRI, PPAP_PARTI_BELGE_SINIRI, type ppapSecimGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { DEGISIKLIK_YONETIMI_ISLEMLERI } from '#paylasilan/islemler/degisiklik-yonetimi.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { KM_YETERLILIK_OLCUM_SINIRI } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import type { z } from 'zod';
import { aletlerVeKayitlari } from '../../kalibrasyon/disari.ts';
import { izleriEkle, kayitOnaylari, kisiAdlari, kisiGorevi } from '../../kisiler/disari.ts';
import { firmaAdlari, firmaAra, firmaOzeti } from '../../musteri-tedarikci/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emrinPartiBelgeleri, emrinPartileri, partiKimlikleri } from '../../stok/disari.ts';
import { emirNolari } from '../../uretim-emirleri/disari.ts';
import { resimCalismalari } from '../msa/servis.ts';
import * as yeterlilikSorgulari from '../yeterlilik/sorgular.ts';
import * as studyoSorgulari from '../sorgular.ts';
import { gosterilenRevizyonlar, parcaninEskiResimleri, parcaPfmeasi } from '../studyo.ts';
import {
  PPAP_ILETILER, PPAP_OGE_ADLARI, agirlikMetni, aitOlmayanVar, halkadan, hazirlik, kapaliMi, msadan, ogeDurumu, ogeGeregi, ogeKaynagi, ogeYazmaReddi, pfmeadan, pswden,
  aletKalibrasyonu, ekOgesiMi, kararNotuGerekir, paketEksikSayisi, ppapEkKaydi, ppapMusteriPswKaydi, pswGeriGecisiMi, ppapPaketEkKaydi, ppapPaketPdfKaydi, resimden, sarfAyir, secimReddi, yazmaReddi, type KaynakSonucu,
} from './kurallar.ts';
import { KM_DOSYA_SINIRI, KM_MODULU, eskiRevizyonlar } from '../kurallar.ts';
import { denetimSatiri, dosyaTutamagi } from '../../dosya/disari.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import * as sorgular from './sorgular.ts';

// Proses parça dosyasının halkaları (rota, kontrol planı, ilk parça, bağlama). Proses Kalite Merkezi'ni ithal ettiği için çözücüyle
// bağlanır (kablolama). Bağlanmamışsa halkalar bilinmez (null) ve öğeler elle işarete düşmez, durum null kalır.
// 4206 D2a: aynı çözücünün rota revizyonu ve operasyonları 5. öğenin (proses akışı) içeriğidir; çözücü Proses parça dosyasının kendisidir.
export interface PpapProsesHalkasi { anahtar: string; durum: string; ozet: string | null; yol: string | null }
export interface PpapProsesAdimi { opNo: number; ad: string; fason: boolean; tezgah: string | null; olusan: number | null; kontrolEdilen: number | null }
export type PpapProsesCozucusu = (db: Db, malzemeNo: number) => Promise<{
  halkalar: readonly PpapProsesHalkasi[]; rota?: { revizyon: string } | null; operasyonlar?: readonly PpapProsesAdimi[];
}>;
let prosesCozucusu: PpapProsesCozucusu | null = null;
export const ppapProsesCozucusuKaydet = (c: PpapProsesCozucusu | null): void => { prosesCozucusu = c; };

// Parçanın PFMEA yayınları Proses'ten aynı yolla gelir; bağlanmamışsa PFMEA öğesi bilinmez (null).
export type PpapPfmeaCozucusu = (db: Db, malzemeNo: number) => Promise<readonly { revizyon: number }[]>;
let pfmeaCozucusu: PpapPfmeaCozucusu | null = null;
export const ppapPfmeaCozucusuKaydet = (c: PpapPfmeaCozucusu | null): void => { pfmeaCozucusu = c; };

// 4206 D2b-2b: parçanın değişiklik kayıtları Değişiklik Yönetimi'nden çözücüyle gelir (doğrudan ithal döngü kurar: DY -> satın alma -> KM).
export type PpapDegisiklikCozucusu = (db: Db, malzemeNo: number, sinir: number) => Promise<{
  toplam: number; kayitlar: readonly { tur: 'emir' | 'talep'; no: string; baslik: string; sinif: string | null; durum: string; acilis: string; kapanis: string | null }[];
}>;
let degisiklikCozucusu: PpapDegisiklikCozucusu | null = null;
export const ppapDegisiklikCozucusuKaydet = (c: PpapDegisiklikCozucusu | null): void => { degisiklikCozucusu = c; };

const ret = (anahtar: keyof typeof PPAP_ILETILER, alan?: string) => dogrulama(PPAP_ILETILER[anahtar], alan);
const KISITLAR = { kalite_merkezi_ppap_dosyasi_acik_tek: { ileti: PPAP_ILETILER.acikDosyaVar, alan: 'resimId' } } as const;

async function ozetler(db: Db, satirlar: readonly sorgular.DosyaSatiri[]): Promise<PpapDosyaOzeti[]> {
  const kartlar = await malzemeOzetleri(db, satirlar.map((s) => s.malzemeNo));
  const revler = await gosterilenRevizyonlar(db, satirlar.map((s) => ({ id: s.resimId, merkezBelgeId: s.merkezBelgeId, ozet: s.ozet })));
  return satirlar.map((s) => ({
    id: s.id, resimId: s.resimId, malzemeNo: s.malzemeNo, parcaKodu: kartlar.get(s.malzemeNo)?.kod ?? null, parcaAdi: kartlar.get(s.malzemeNo)?.ad ?? null,
    revizyon: revler.get(s.resimId) ?? null, seviye: s.seviye, neden: s.neden, pswDurumu: s.pswDurumu, acilis: s.acilis,
  }));
}

export async function liste(db: Db, malzemeNo: number | null): Promise<PpapListeCevabi> {
  const dosyalar = await ozetler(db, await sorgular.dosyalar(db, malzemeNo));
  const idler = dosyalar.map((d) => d.id);
  const izli = await izleriEkle(db, dosyalar, await sorgular.dosyaIzleri(db, idler));
  const paketler = new Map((await sorgular.sonPaketOnaylari(db, idler)).map((p) => [p.dosyaId, p]));
  const onaylar = await kayitOnaylari(db, idler.map((id) => { const p = paketler.get(id); return p === undefined ? [] : [p]; }));
  return { dosyalar: izli.map((d, i) => ({ ...d, onaylar: onaylar[i] })) };
}

// 3975-2: APQP sekmesi parçanın en yeni PPAP dosyasını gösterir (açık ya da kapalı); dosya yoksa null.
// 4206 D6: dosyanın son paketi de gider (numara, onay, PDF, gönderim, müşteri kararı); not ve imzalı PSW gitmez (Risk 24).
export interface PpapSonPaketi { no: number; onayli: boolean; pdfVar: boolean; gonderme: string | null; musteriKarari: PpapMusteriKarari | null }
export async function parcaninSonPpapDosyasi(
  db: Db, malzemeNo: number,
): Promise<{ id: number; revizyon: string | null; pswDurumu: PpapPswDurumu; sonPaket: PpapSonPaketi | null } | null> {
  const [son] = await ozetler(db, (await sorgular.dosyalar(db, malzemeNo)).slice(0, 1));
  if (son === undefined) return null;
  const [p] = await sorgular.paketler(db, son.id);
  const sonPaket = p === undefined ? null
    : { no: p.no, onayli: p.onaylandi !== null, pdfVar: p.pdfOzeti !== null, gonderme: p.gonderme, musteriKarari: p.musteriKarari };
  return { id: son.id, revizyon: son.revizyon, pswDurumu: son.pswDurumu, sonPaket };
}

// 4280 D6a: parçanın onaylı ya da şartlı PSW'li herhangi bir PPAP dosyası var mı (yeni revizyon hazırlanırken eskisi geçerli kalır; Risk notu).
// Onaylı varsa 'onaylandi', yalnız şartlı varsa 'sartli', yoksa null.
export async function parcaninOnayliPpapDurumu(db: Db, malzemeNo: number): Promise<'onaylandi' | 'sartli' | null> {
  const l = (await sorgular.dosyalar(db, malzemeNo)).map((d) => d.pswDurumu);
  return l.includes('onaylandi') ? 'onaylandi' : l.includes('sartli') ? 'sartli' : null;
}

async function halkalar(db: Db, malzemeNo: number): Promise<ReadonlyMap<string, PpapProsesHalkasi> | null> {
  if (prosesCozucusu === null) return null;
  return new Map((await prosesCozucusu(db, malzemeNo)).halkalar.map((h) => [h.anahtar, h]));
}

export async function dosyaOku(db: Db, id: number): Promise<PpapDosyaCevabi> {
  const d = await sorgular.dosya(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  const [ozet] = await ozetler(db, [d]);
  const elle = new Map((await sorgular.ogeler(db, id)).map((o) => [o.oge, o]));
  const kisiler = await kisiAdlari(db, [d.acanId, ...[...elle.values()].map((o) => o.guncelleyenId)]);
  const balon = (await studyoSorgulari.resimBalonlari(db, [d.resimId])).length;
  const msa = (await resimCalismalari(db, d.resimId)).calismalar.map((c) => c.durum);
  const h = await halkalar(db, d.malzemeNo);
  const pfmea = pfmeaCozucusu === null ? null : await pfmeaCozucusu(db, d.malzemeNo);
  const kaynakSonucu = (oge: number): KaynakSonucu | null => {
    const k = ogeKaynagi(oge);
    if (k.tur === 'resim') return resimden(ozet?.revizyon ?? null, balon);
    if (k.tur === 'msa') return msadan(msa);
    if (k.tur === 'psw') return pswden(d.pswDurumu);
    if (k.tur === 'pfmea') return pfmeadan(pfmea, d.malzemeNo);
    if (k.tur === 'proses') return h === null ? { durum: null, ozet: null, yol: null } : halkadan(h.get(k.halka) ?? null);
    return null;
  };
  const ogeler: PpapOgesi[] = Array.from({ length: PPAP_OGE_SAYISI }, (_, i) => {
    const oge = i + 1;
    const e = elle.get(oge) ?? null;
    const { kaynak, sonuc } = ogeDurumu(ogeKaynagi(oge).tur, kaynakSonucu(oge), e?.durum ?? null);
    return {
      oge, ad: PPAP_OGE_ADLARI[oge] ?? `Öğe ${String(oge)}`, gerek: ogeGeregi(oge, d.seviye, e?.musteriGeregi ?? null), kaynak,
      durum: sonuc.durum, ozet: sonuc.ozet, yol: sonuc.yol, elleDurum: e?.durum ?? null, musteriGeregi: e?.musteriGeregi ?? null,
      aciklama: e?.aciklama ?? null, guncelleyenAd: e === null ? null : (kisiler.get(e.guncelleyenId) ?? null), guncelleme: e?.guncelleme ?? null,
    };
  });
  return {
    dosya: {
      ...ozet!, aciklama: d.aciklama, acanAd: kisiler.get(d.acanId) ?? null, surum: d.surum, kapali: kapaliMi(d.pswDurumu), ...hazirlik(ogeler),
      musteriFirmaId: d.musteriFirmaId, musteriAd: d.musteriFirmaId === null ? null : ((await firmaAdlari(db, [d.musteriFirmaId])).get(d.musteriFirmaId) ?? null),
      siparisNo: d.siparisNo, parcaAgirligiKg: agirlikMetni(d.parcaAgirligiKg),
    },
    ogeler,
  };
}

async function balonSatirlari(db: Db, resimId: number) {
  const balonlar = await studyoSorgulari.resimBalonlari(db, [resimId]);
  const sinif = new Map((await studyoSorgulari.balonKarakteristikleri(db, balonlar.map((b) => b.id))).map((k) => [k.balonId, k.sinif]));
  return balonlar.map((b) => ({ no: b.no, nominal: b.nominal, tolerans: b.tolerans, alt: b.alt, ust: b.ust, tur: b.tur, kritik: b.kritik, sinif: sinif.get(b.id) ?? null }));
}
async function secimBilgisi(db: Db, secim: readonly sorgular.SecimSatiri[]): Promise<{ secenAd: string | null; secildi: string } | null> {
  const ilk = secim[0];
  if (ilk === undefined) return null;
  return { secenAd: (await kisiAdlari(db, [ilk.secenId])).get(ilk.secenId) ?? null, secildi: ilk.secildi };
}

// 4206 D1a: öğe ayrıntısındaki gerçek veri. Dosyanın resmi (parça revizyonu) esastır; MSA ve numune o resmin balonlarıdır.
const NUMUNE_SINIRI = 200;
export async function ogeIcerigi(db: Db, id: number, oge: number): Promise<{ icerik: PpapIcerik }> {
  const d = await sorgular.dosya(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  const tur = (PPAP_ICERIKLI_OGELER as Partial<Record<number, PpapIcerik['tur']>>)[oge] ?? 'yok';
  if (tur === 'resim') {
    const [ozet] = await ozetler(db, [d]);
    return { icerik: { tur, resimId: d.resimId, revizyon: ozet?.revizyon ?? null, balonlar: await balonSatirlari(db, d.resimId) } };
  }
  if (tur === 'akis') {
    if (prosesCozucusu === null) return { icerik: { tur, bagli: false, rotaRevizyonu: null, adimlar: [] } };
    const p = await prosesCozucusu(db, d.malzemeNo);
    return { icerik: {
      tur, bagli: true, rotaRevizyonu: p.rota?.revizyon ?? null,
      adimlar: (p.operasyonlar ?? []).map((a) => ({ opNo: a.opNo, ad: a.ad, fason: a.fason, tezgah: a.tezgah, olusan: a.olusan, kontrolEdilen: a.kontrolEdilen })),
    } };
  }
  if (tur === 'degisiklik') {
    if (degisiklikCozucusu === null) return { icerik: { tur, bagli: false, toplam: 0, kayitlar: [] } };
    const { toplam, kayitlar } = await degisiklikCozucusu(db, d.malzemeNo, PPAP_DEGISIKLIK_SINIRI);
    return { icerik: { tur, bagli: true, toplam, kayitlar: [...kayitlar] } };
  }
  if (tur === 'pfmea') {
    const { pfmea, bagli } = await parcaPfmeasi(db, d.malzemeNo);
    return { icerik: { tur, bagli, pfmea: pfmea === null ? null : { yayinliRevizyon: pfmea.yayinliRevizyon, zincirler: pfmea.zincirler } } };
  }
  if (tur === 'ek') {
    const ekler = await dosyaTutamak.bagliDosyalar(db, ppapEkKaydi(id, oge));
    const adlar = await kisiAdlari(db, ekler.map((e) => e.ekleyenId));
    return { icerik: {
      tur, kapali: yazmaReddi(d.pswDurumu) !== null,
      ekler: ekler.map((e) => ({ ozet: e.ozet, ad: e.ad, boyut: e.boyut, tur: e.tur, ekleyenAd: adlar.get(e.ekleyenId) ?? null, zaman: e.zaman })),
    } };
  }
  if (tur === 'aparat') {
    const balonlar = await studyoSorgulari.resimBalonlari(db, [d.resimId]);
    const aletler = new Map<string, number[]>();
    const aletsiz: number[] = [];
    for (const b of [...balonlar].sort((x, y) => x.no - y.no)) {
      const a = b.alet?.trim() ?? '';
      if (a === '') aletsiz.push(b.no);
      else aletler.set(a, [...(aletler.get(a) ?? []), b.no]);
    }
    const h = (await halkalar(db, d.malzemeNo))?.get('baglama') ?? null;
    const kalibrasyon = aletler.size === 0 ? [] : await aletlerVeKayitlari(db, 0);
    return { icerik: {
      tur,
      aletler: [...aletler].map(([alet, nolar]) => ({ alet, balonlar: nolar, kalibrasyon: aletKalibrasyonu(alet, kalibrasyon) }))
        .sort((x, y) => x.alet.localeCompare(y.alet, 'tr')),
      aletsiz, balonSayisi: balonlar.length, baglama: h === null ? null : { durum: h.durum, ozet: h.ozet },
    } };
  }
  // Seçim gönderilen ya da kapalı dosyada yazılmaz (PPAP-13); ekran seçimi kapalı gösterir.
  const kapali = yazmaReddi(d.pswDurumu) !== null;
  if (tur === 'kontrol-plani') {
    const yayinlar = await sorgular.parcaYayinlari(db, d.malzemeNo);
    const resimler: studyoSorgulari.ResimSatiri[] = [];
    for (const r of new Set(yayinlar.map((y) => y.resimId))) {
      const x = await studyoSorgulari.resim(db, r);
      if (x !== null) resimler.push(x);
    }
    const revler = await gosterilenRevizyonlar(db, resimler);
    const secim = await sorgular.secimler(db, id, 7);
    return { icerik: {
      tur, kapali, yayinlar: yayinlar.map((y) => ({ ...y, cizimRevizyonu: revler.get(y.resimId) ?? null })),
      seciliRevizyon: secim[0]?.yayinRevizyon ?? null, secim: await secimBilgisi(db, secim),
    } };
  }
  if (tur === 'boyutsal') {
    const n = await sorgular.resimNumuneleri(db, d.resimId, NUMUNE_SINIRI);
    const nolar = await emirNolari(db, [...new Set(n.map((x) => x.uretimEmriId))]);
    const secim = await sorgular.secimler(db, id, 9);
    const secili = secim.map((x) => x.numuneId).filter((x) => x !== null);
    return { icerik: {
      tur, kapali, numuneler: n.map(({ uretimEmriId, ...x }) => ({ ...x, emirNo: nolar.get(uretimEmriId) ?? null })), secili,
      secim: await secimBilgisi(db, secim), olcumler: await sorgular.numuneOlcumleri(db, d.resimId, secili),
    } };
  }
  if (tur === 'malzeme') {
    // Kaynak öğe 9'un seçimidir; ayrı seçim yok. Emir tekilleşir; partisiz sarf listeye girmez, sayılır.
    const secili = (await sorgular.secimler(db, id, 9)).map((x) => x.numuneId).filter((x) => x !== null);
    const emirler = await sorgular.numuneEmirleri(db, d.resimId, secili);
    const nolar = await emirNolari(db, emirler);
    const sarflar: (Awaited<ReturnType<typeof emrinPartileri>>[number] & { emirId: number })[] = [];
    for (const e of emirler) for (const p of await emrinPartileri(db, e)) sarflar.push({ ...p, emirId: e });
    const { partili, partisiz } = sarfAyir(sarflar);
    const kimlik = await partiKimlikleri(db, partili.map((p) => p.partiId));
    const belgeler = new Map<number, Map<number, { belgeId: number; ad: string; revKodu: string | null }>>();
    for (const e of emirler) {
      for (const b of await emrinPartiBelgeleri(db, e)) {
        const m = belgeler.get(b.partiId) ?? new Map();
        m.set(b.belgeId, { belgeId: b.belgeId, ad: b.ad, revKodu: b.revKodu });
        belgeler.set(b.partiId, m);
      }
    }
    const partininBelgeleri = (partiId: number) => [...(belgeler.get(partiId)?.values() ?? [])].sort((a, b) => a.belgeId - b.belgeId).slice(0, PPAP_PARTI_BELGE_SINIRI);
    const kartlar = await malzemeOzetleri(db, partili.map((p) => p.malzemeId));
    return { icerik: {
      tur, numuneSayisi: secili.length, emirSayisi: emirler.length, partisizSarf: partisiz,
      satirlar: partili.map((p) => ({
        emirNo: nolar.get(p.emirId) ?? null, malzemeKodu: kartlar.get(p.malzemeId)?.kod ?? null, malzemeAdi: kartlar.get(p.malzemeId)?.ad ?? null,
        lotNo: p.lotNo, tedarikciPartiNo: p.tedarikciPartiNo, dokumNo: p.dokumNo, sertifikaNo: kimlik.get(p.partiId)?.sertifikaNo ?? null, miktar: p.miktar,
        birim: kartlar.get(p.malzemeId)?.birim ?? null,
        partiId: p.partiId, belgeSayisi: partininBelgeleri(p.partiId).length, belgeler: partininBelgeleri(p.partiId),
      })),
    } };
  }
  if (tur === 'yeterlilik') {
    const satirlar = await yeterlilikSorgulari.resimOlcumleri(db, d.resimId, KM_YETERLILIK_OLCUM_SINIRI);
    return { icerik: {
      tur, balonlar: await balonSatirlari(db, d.resimId),
      olcumler: satirlar.map((x) => ({ no: x.no, degerler: x.degerler, emirSayisi: x.emirSayisi, ilk: x.ilk, son: x.son, kirpildi: x.toplam > x.degerler.length })),
      esikler: {
        ppkEnAz: await sistemAyariOku(db, 'kalite-merkezi.yeterlilik-ppk-en-az'),
        enAzOlcum: await sistemAyariOku(db, 'kalite-merkezi.yeterlilik-en-az-olcum'),
      },
    } };
  }
  if (tur === 'msa') {
    const m = await resimCalismalari(db, d.resimId);
    return { icerik: { tur, calismalar: m.calismalar.map((c) => ({
      id: c.id, balonNo: c.balonNo, olcu: c.olcu, alet: c.alet, yuzdeGrr: c.sonuc?.yuzdeGrr ?? null, yuzdeGrrTolerans: c.sonuc?.yuzdeGrrTolerans ?? null,
      ndc: c.sonuc?.ndc ?? null, durum: c.durum, guncellendi: c.guncellendi,
    })) } };
  }
  if (tur === 'numune') {
    const n = await sorgular.resimNumuneleri(db, d.resimId, NUMUNE_SINIRI);
    const nolar = await emirNolari(db, [...new Set(n.map((x) => x.uretimEmriId))]);
    return { icerik: { tur, numuneler: n.map(({ uretimEmriId, ...x }) => ({ ...x, emirNo: nolar.get(uretimEmriId) ?? null })) } };
  }
  return { icerik: { tur: 'yok' } };
}

export async function adaylar(db: Db): Promise<PpapAdayCevabi> {
  const satirlar = await sorgular.adayResimler(db);
  const eski = eskiRevizyonlar(satirlar.map((s) => ({ id: s.resimId, merkezBelgeId: s.merkezBelgeId, ozet: s.ozet, aktif: true })));
  const guncel = satirlar.filter((s) => !eski.has(s.resimId));
  const kartlar = await malzemeOzetleri(db, guncel.map((s) => s.malzemeNo));
  const revler = await gosterilenRevizyonlar(db, guncel.map((s) => ({ id: s.resimId, merkezBelgeId: s.merkezBelgeId, ozet: s.ozet })));
  const acik = new Map((await sorgular.acikDosyalar(db, guncel.map((s) => s.resimId))).map((a) => [a.resimId, a.id]));
  return {
    resimler: guncel.map((s) => ({
      resimId: s.resimId, malzemeNo: s.malzemeNo, parcaKodu: kartlar.get(s.malzemeNo)?.kod ?? null, parcaAdi: kartlar.get(s.malzemeNo)?.ad ?? null,
      revizyon: revler.get(s.resimId) ?? null, acikDosyaId: acik.get(s.resimId) ?? null,
    })),
  };
}

export async function dosyaAc(db: Db, kisiId: number, g: z.output<typeof ppapAcGovdesi>): Promise<PpapDosyaCevabi> {
  const r = await studyoSorgulari.resim(db, g.resimId);
  if (r === null) throw bulunamadi(PPAP_ILETILER.resimYok);
  if (!r.aktif || r.tur !== 'resim' || (await parcaninEskiResimleri(db, r.malzemeNo)).has(r.id)) throw ret('resimUygunDegil', 'resimId');
  const id = await kisitKorumali(KISITLAR, () => sorgular.dosyaEkle(db, { resimId: g.resimId, seviye: g.seviye, neden: g.neden, aciklama: g.aciklama, kisiId }));
  return dosyaOku(db, id);
}

// PSW yazımı yalnız kapalı dosyada durur; seviye ve öğe gönderilen dosyada da durur (PPAP-13).
async function yazilabilir(db: Db, id: number, surum: number, icerik: boolean): Promise<sorgular.DosyaSatiri> {
  const d = await sorgular.dosyaKilitle(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  if (d.surum !== surum) throw cakisma(PPAP_ILETILER.surumDegisti);
  const red = yazmaReddi(d.pswDurumu);
  if (red === 'kapali' || (red !== null && icerik)) throw ret(red);
  return d;
}

export async function seviyeYaz(db: Db, kisiId: number, id: number, seviye: number, surum: number): Promise<PpapDosyaCevabi> {
  await yazilabilir(db, id, surum, true);
  if (!(await sorgular.dosyaGuncelle(db, id, surum, { seviye }, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  return dosyaOku(db, id);
}

// 4206 D5 (KURGU 23, Risk 23.1 cevap 1): bu uçta yalnız geri geçişler kalır (Gönderildi ya da Şartlı onaydan Hazırlanıyor'a). Gönderim
// ve müşteri kararı kendi komutlarıyla (kapı ve paket izi); serbest geçiş kapıyı delerdi. Gönderilen paketin izi silinmez.
export async function pswYaz(db: Db, kisiId: number, id: number, durum: PpapPswDurumu, surum: number): Promise<PpapDosyaCevabi> {
  const d = await yazilabilir(db, id, surum, false);
  if (!pswGeriGecisiMi(d.pswDurumu, durum)) throw ret('pswGecisi', 'durum');
  if (!(await sorgular.dosyaGuncelle(db, id, surum, { pswDurumu: durum }, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  return dosyaOku(db, id);
}

// Öğe işareti dosyanın sürümünü artırır: dosyayı açan herkes aynı sürümle yazar, araya giren değişiklik 409 alır.
export async function ogeYaz(db: Db, kisiId: number, id: number, oge: number, g: z.output<typeof ppapOgeGovdesi>): Promise<PpapDosyaCevabi> {
  const d = await yazilabilir(db, id, g.surum, true);
  const red = ogeYazmaReddi(oge, d.seviye, g);
  if (red !== null) throw ret(red, red === 'musteriGeregiSeviye4' ? 'musteriGeregi' : red === 'gerekceZorunlu' ? 'aciklama' : 'durum');
  await sorgular.ogeYaz(db, id, oge, { durum: g.durum, musteriGeregi: g.musteriGeregi, aciklama: g.aciklama }, kisiId);
  if (!(await sorgular.dosyaGuncelle(db, id, g.surum, {}, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  return dosyaOku(db, id);
}

// 4206 D1b: pakete girecek kaynak seçimi. Dosya sürümü önce artırılır (satır kilitli, eşzamanlı ikinci yazma 409), sonra öğenin satırları
// bütün yazılır. Yayın dosyanın parçasının, numune dosyanın resminin olmalı.
export async function secimYaz(
  db: Db, kisiId: number, id: number, oge: number, g: z.output<typeof ppapSecimGovdesi>,
): Promise<{ icerik: PpapIcerik }> {
  const red = secimReddi(oge, g.kayitlar);
  if (red !== null) throw ret(red, 'kayitlar');
  const d = await yazilabilir(db, id, g.surum, true);
  if (!(await sorgular.dosyaGuncelle(db, id, g.surum, {}, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  const ait = oge === 7 ? await sorgular.parcaninYayinlari(db, d.malzemeNo, g.kayitlar) : await sorgular.resmeAitNumuneler(db, d.resimId, g.kayitlar);
  if (aitOlmayanVar(g.kayitlar, ait)) throw ret(oge === 7 ? 'yayinParcayaAitDegil' : 'numuneResmeAitDegil', 'kayitlar');
  await sorgular.secimYaz(db, id, oge === 7 ? 7 : 9, d.malzemeNo, g.kayitlar, kisiId);
  return ogeIcerigi(db, id, oge);
}

// 4206 D2c: ek öğelerinin kanıt dosyaları Kalite Merkezi'nin dosya bağıdır (çekirdek `dosya`), kayıt anahtarı `ppap/<dosya>/<öğe>`.
// Ekleme ve kaldırma seçim gibi yazılır: dosya kilitlenir, gönderilen ya da kapanan dosyada yazılmaz, sürüm önce artar (eşzamanlı ikinci
// yazma 409). Aynı öğede birden çok ek olur; kaldırma yalnız bu kaydın bağını kaldırır, içerik ve başka kayıtların bağı yerinde kalır.
const dosyaTutamak = dosyaTutamagi(KM_MODULU);
type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;

export async function ekBagla(
  db: Db, kullanici: Kullanici, id: number, oge: number, g: z.output<typeof ppapEkGovdesi>, denetimEki: DenetimEki,
): Promise<{ icerik: PpapIcerik }> {
  if (!ekOgesiMi(oge)) throw ret('ekOgesiDegil');
  await yazilabilir(db, id, g.surum, true);
  if (!(await sorgular.dosyaGuncelle(db, id, g.surum, {}, kullanici.id))) throw cakisma(PPAP_ILETILER.surumDegisti);
  const bag = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet: g.ozet, kayit: ppapEkKaydi(id, oge), ad: g.ad, belgeTuru: null }, KM_DOSYA_SINIRI);
  denetimEki([denetimSatiri('bagla', bag)]);
  return ogeIcerigi(db, id, oge);
}

export async function ekKaldir(
  db: Db, kisiId: number, id: number, oge: number, ozet: string, surum: number, denetimEki: DenetimEki,
): Promise<{ icerik: PpapIcerik }> {
  if (!ekOgesiMi(oge)) throw ret('ekOgesiDegil');
  await yazilabilir(db, id, surum, true);
  if (!(await sorgular.dosyaGuncelle(db, id, surum, {}, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  const kaldirilan = await dosyaTutamak.bagKaldir(db, ppapEkKaydi(id, oge), ozet);
  if (kaldirilan.length === 0) throw bulunamadi(PPAP_ILETILER.ekYok);
  denetimEki(kaldirilan.map((x) => denetimSatiri('kaldir', x)));
  return ogeIcerigi(db, id, oge);
}

// Yalnız bu dosyanın bu öğesine bağlı özet akar; dosyanın varlığı önce denetlenir (başka dosyanın kimliğiyle kayıt uydurulamaz).
export async function ekOku(db: Db, id: number, oge: number, ozet: string): Promise<IkiliCevap> {
  if (!ekOgesiMi(oge)) throw ret('ekOgesiDegil');
  if ((await sorgular.dosya(db, id)) === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  const akis = await dosyaTutamak.dosyaAkisi(db, ppapEkKaydi(id, oge), ozet);
  if (akis === null) throw bulunamadi(PPAP_ILETILER.ekYok);
  return akis;
}

// 4206 D3a: paketi hazırla. Dosya satırı kilitlenir ve sürüm önce artar: aynı anda gelen seçim, öğe ya da ek yazması sıraya girer, araya
// giren 409 alır. Okumalar READ COMMITTED'dir (çekirdek yazma işlemi işleyiciden önce sorgu koştuğu için yalıtım değişmez): dosyanın kendi
// yazmaları kilitle sıralı, başka modülün verisi işlem sırasında değişirse paket o anki karışık durumu taşır; yeni paket düzeltir.
// İçerik okuma ucunun çıktısıdır (7 seçili ya da son yayın, 9 numuneler ve ölçümleri, 10 çözülmüş partiler, 11 ham ölçüm, 16 kalibrasyon,
// ekler). Her ek paket anahtarına da bağlanır: öğeden kaldırılsa da içeriği silinmez.
// Okuyanın göremeyeceği başka modül verisi tek noktada düşer; canlı okuma da paket okuma da bundan geçer (Risk 19.1 ve 20).
// Öğe 10: sertifika belge adları yalnız Stok'un parti belge ucunu okuyabilene (stok/uclar.ts OKUMA ile aynı liste); öteki sayıyı görür.
// Öğe 2: değişiklik kayıtları yalnız Değişiklik Yönetimi okuma işlemlerinden biri olana (degisiklik-yonetimi/uclar.ts OKUMA ile aynı
// paylaşılan liste); öteki toplamı görür. Paket tam dondurur; süzme okurken, okuyana göre. Paket içeriği gevşektir (eski biçim,
// bilinmeyen alan): yalnız beklenen biçimdeki parça süzülür, öteki olduğu gibi döner.
const STOK_BELGE_OKUMA = ['sayfa.stok', ...STOK_ISLEMLERI] as const;
const okurMu = (k: Kullanici, islemler: readonly Islem[]): boolean => islemler.some((i) => islemVarMi(k, i));
function icerigiSuz(k: Kullanici, icerik: unknown): unknown {
  if (typeof icerik !== 'object' || icerik === null) return icerik;
  const x = icerik as Record<string, unknown>;
  if (x['tur'] === 'malzeme' && Array.isArray(x['satirlar']) && !okurMu(k, STOK_BELGE_OKUMA)) {
    return { ...x, satirlar: (x['satirlar'] as unknown[]).map((s) => {
      if (typeof s !== 'object' || s === null) return s;
      const { belgeler: _b, ...geri } = s as Record<string, unknown>;
      return geri;
    }) };
  }
  if (x['tur'] === 'degisiklik' && !okurMu(k, DEGISIKLIK_YONETIMI_ISLEMLERI)) {
    const { kayitlar: _k, ...geri } = x;
    return geri;
  }
  return icerik;
}
export async function ogeIcerigiOku(db: Db, kullanici: Kullanici, id: number, oge: number): Promise<{ icerik: PpapIcerik }> {
  const { icerik } = await ogeIcerigi(db, id, oge);
  return { icerik: icerigiSuz(kullanici, icerik) as PpapIcerik };
}
function paketiSuz(k: Kullanici, icerik: unknown): unknown {
  if (typeof icerik !== 'object' || icerik === null) return icerik;
  const ogeler = (icerik as { ogeler?: unknown }).ogeler;
  if (typeof ogeler !== 'object' || ogeler === null || Array.isArray(ogeler)) return icerik;
  return { ...icerik, ogeler: Object.fromEntries(Object.entries(ogeler).map(([oge, i]) => [oge, icerigiSuz(k, i)])) };
}

export async function paketHazirla(db: Db, kullanici: Kullanici, id: number, surum: number, denetimEki: DenetimEki): Promise<PpapPaketListesiCevabi> {
  await yazilabilir(db, id, surum, true);
  if (!(await sorgular.dosyaGuncelle(db, id, surum, {}, kullanici.id))) throw cakisma(PPAP_ILETILER.surumDegisti);
  const dosya = await dosyaOku(db, id);
  const ogeler: Record<string, PpapIcerik> = {};
  for (const oge of Object.keys(PPAP_ICERIKLI_OGELER).map(Number)) ogeler[String(oge)] = (await ogeIcerigi(db, id, oge)).icerik;
  const no = await sorgular.paketEkle(db, id, { bicim: PPAP_PAKET_BICIMI, dosya, ogeler }, kullanici.id, await kisiGorevi(db, kullanici.id), dosya.dosya.surum);
  const baglar: DenetimSecimi[] = [];
  for (const [oge, icerik] of Object.entries(ogeler)) {
    if (icerik.tur !== 'ek') continue;
    for (const e of icerik.ekler) {
      baglar.push(denetimSatiri('bagla', await dosyaTutamak.kayittanKaydaBagla(db, ppapEkKaydi(id, Number(oge)), ppapPaketEkKaydi(id, no, Number(oge)), e.ozet, kullanici.id)));
    }
  }
  if (baglar.length > 0) denetimEki(baglar);
  return paketListesi(db, id);
}

async function paketOzetleri(db: Db, satirlar: readonly sorgular.PaketSatiri[]) {
  const adlar = await kisiAdlari(db, satirlar.flatMap((p) => [p.hazirlayanId, p.onaylayanId, p.gonderenId, p.kararVerenId].filter((k) => k !== null)));
  const ad = (k: number | null): string | null => (k === null ? null : (adlar.get(k) ?? null));
  return satirlar.map((p) => ({
    no: p.no, hazirlayanAd: ad(p.hazirlayanId), hazirlama: p.hazirlama, pdfOzeti: p.pdfOzeti, hazirlayanUnvan: p.hazirlayanUnvan,
    onaylayanAd: ad(p.onaylayanId), onaylayanUnvan: p.onaylayanUnvan, onaylandi: p.onaylandi,
    gonderenAd: ad(p.gonderenId), gonderme: p.gonderme, musteriKarari: p.musteriKarari, musteriKararNotu: p.musteriKararNotu,
    kararVerenAd: ad(p.kararVerenId), kararZamani: p.kararZamani, musteriPswVar: p.musteriPswOzeti !== null,
  }));
}

export async function paketListesi(db: Db, id: number): Promise<PpapPaketListesiCevabi> {
  if ((await sorgular.dosya(db, id)) === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  return { paketler: await paketOzetleri(db, await sorgular.paketler(db, id)) };
}

// İçerik bugünkü okuma şemasıyla doğrulanmaz (eski paket şema değişince de okunur); istemci öğe içeriğini kendi dener.
export async function paketOku(db: Db, kullanici: Kullanici, id: number, no: number): Promise<PpapPaketCevabi> {
  const p = await sorgular.paket(db, id, no);
  if (p === null) throw bulunamadi(PPAP_ILETILER.paketYok);
  const [ozet] = await paketOzetleri(db, [p]);
  return { paket: ozet!, icerik: paketiSuz(kullanici, p.icerik) as typeof p.icerik };
}

// Paketin eki yalnız paket anahtarından akar; öğedeki bugünkü bağ aranmaz.
export async function paketEkOku(db: Db, id: number, no: number, oge: number, ozet: string): Promise<IkiliCevap> {
  if (!ekOgesiMi(oge)) throw ret('ekOgesiDegil');
  if ((await sorgular.paket(db, id, no)) === null) throw bulunamadi(PPAP_ILETILER.paketYok);
  const akis = await dosyaTutamak.dosyaAkisi(db, ppapPaketEkKaydi(id, no, oge), ozet);
  if (akis === null) throw bulunamadi(PPAP_ILETILER.ekYok);
  return akis;
}

// 4206 D3c: paketin PDF'i. PDF süzülmemiş içerikten üretilir (öğe 10 belge adları, öğe 2 kayıtları): üretmek, yazmak ve indirmek
// stok belge okuma ve değişiklik okuma izinlerinin ikisini de ister (Risk 21.1 a); öteki yalnız "PDF var"ı listede görür.
// Yazma yalnız dosya yazılabilirken ve yalnız son pakete (21.1 b): gönderilen dosyada yanlış PDF düzeltilemezdi. Özet bir kez yazılır;
// ikinci yazma 409 ve işlem geri alınır (bağ da), yüklenen içerik sahipsiz kalıp temizlenir.
const PDF_SINIRI = { turler: ['pdf'] as const, azamiBayt: KM_DOSYA_SINIRI.azamiBayt };
function pdfOkurMu(k: Kullanici): void {
  if (!okurMu(k, STOK_BELGE_OKUMA) || !okurMu(k, DEGISIKLIK_YONETIMI_ISLEMLERI)) throw yetkiYok(PPAP_ILETILER.pdfOkumaIzni);
}

export async function paketPdfYaz(db: Db, kullanici: Kullanici, id: number, no: number, ozet: string, denetimEki: DenetimEki): Promise<PpapPaketListesiCevabi> {
  pdfOkurMu(kullanici);
  const d = await sorgular.dosyaKilitle(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  const red = yazmaReddi(d.pswDurumu);
  if (red !== null) throw ret(red);
  const p = await sorgular.paket(db, id, no);
  if (p === null) throw bulunamadi(PPAP_ILETILER.paketYok);
  if (p.pdfOzeti !== null) throw cakisma(PPAP_ILETILER.pdfVar);
  if ((await sorgular.sonPaketNo(db, id)) !== no) throw ret('sonPaketDegil');
  if (p.onaylayanId === null) throw ret('onaysizPdf');
  const bag = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet, kayit: ppapPaketPdfKaydi(id, no), ad: `PPAP-${String(id)} P${String(no)}.pdf`, belgeTuru: null }, PDF_SINIRI);
  if (!(await sorgular.paketPdfYaz(db, id, no, ozet, kullanici.id))) throw cakisma(PPAP_ILETILER.pdfVar);
  denetimEki([denetimSatiri('bagla', bag)]);
  return paketListesi(db, id);
}

export async function paketPdfOku(db: Db, kullanici: Kullanici, id: number, no: number): Promise<IkiliCevap> {
  pdfOkurMu(kullanici);
  const p = await sorgular.paket(db, id, no);
  if (p === null) throw bulunamadi(PPAP_ILETILER.paketYok);
  if (p.pdfOzeti === null) throw bulunamadi(PPAP_ILETILER.pdfYok);
  const akis = await dosyaTutamak.dosyaAkisi(db, ppapPaketPdfKaydi(id, no), p.pdfOzeti);
  if (akis === null) throw bulunamadi(PPAP_ILETILER.pdfYok);
  return akis;
}

// 4206 D4 (KURGU 22): PSW alanları. Yalnız yazılabilir dosyada ve sürümle; müşteri yalnız aktif, müşteri türünde firma. Gövde denetim
// kaydına tam girer (PSW'ye basılan alanı kimin değiştirdiği okunur, Risk 22.1 b).
export async function pswAlanlariYaz(
  db: Db, kisiId: number, id: number, g: { musteriFirmaId: number | null; siparisNo: string | null; parcaAgirligiKg: string | null; surum: number },
): Promise<PpapDosyaCevabi> {
  await yazilabilir(db, id, g.surum, true);
  if (g.musteriFirmaId !== null) {
    const f = await firmaOzeti(db, g.musteriFirmaId);
    if (f === null) throw ret('musteriYok', 'musteriFirmaId');
    if (!f.aktif) throw ret('musteriPasif', 'musteriFirmaId');
    if (f.tur === 'tedarikci') throw ret('musteriDegil', 'musteriFirmaId');
  }
  if (!(await sorgular.pswAlanlariYaz(db, id, g.surum, g, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  return dosyaOku(db, id);
}

// 4206 D5 (KURGU 23): gönderim kapısı. Son paket onaylı, PDF'li, donmuş içeriğinde eksik öğesi yok (Risk 23.1 a) ve hazırlandığından beri
// dosya değişmemiş olmalı (hazırlanan sürüm = bugünkü sürüm; D5 öncesi paket sürümsüzdür, eski sayılır: Risk 23.1 b). Dosya önce kilitlenir
// ve sürümü artar; pakete gönderen ve zaman bir kez yazılır (eşzamanlı ikinci 409).
export async function gonder(db: Db, kisiId: number, id: number, surum: number): Promise<PpapDosyaCevabi> {
  const d = await sorgular.dosyaKilitle(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  if (d.surum !== surum) throw cakisma(PPAP_ILETILER.surumDegisti);
  if (d.pswDurumu !== 'hazirlaniyor') throw ret(kapaliMi(d.pswDurumu) ? 'kapali' : d.pswDurumu === 'gonderildi' ? 'gonderildi' : 'gonderHazirlaniyor');
  const no = await sorgular.sonPaketNo(db, id);
  const p = no === null ? null : await sorgular.paket(db, id, no);
  if (no === null || p === null) throw ret('gonderPaketYok');
  if (p.onaylayanId === null) throw ret('gonderOnaysiz');
  if (p.pdfOzeti === null) throw ret('gonderPdfsiz');
  if (p.gonderenId !== null) throw ret('paketGonderildi');
  if (p.hazirlananSurum !== d.surum) throw ret('paketEski');
  const eksik = paketEksikSayisi(p.icerik);
  if (eksik === null || eksik > 0) throw ret('gonderEksik');
  if (!(await sorgular.dosyaGuncelle(db, id, surum, { pswDurumu: 'gonderildi' }, kisiId))) throw cakisma(PPAP_ILETILER.surumDegisti);
  if (!(await sorgular.paketGonder(db, id, no, kisiId))) throw cakisma(PPAP_ILETILER.paketGonderildi);
  return dosyaOku(db, id);
}

// Müşteri kararı gönderilen son pakete bir kez yazılır; dosyanın PSW durumu karar olur (onaylandı ve ret kapatır). İmzalı PSW isteğe
// bağlı: içerik önce yüklenir, bağ paketin kendi kaydına kurulur (yanlış tür, eksik içerik dosya modülünün hatasıyla döner, işlem geri
// alınır). D5 öncesi gönderilmiş dosyada paket yoktur: karar yalnız dosyaya yazılır, imzalı PSW kabul edilmez (Risk 23.1 c).
export async function musteriKarari(
  db: Db, kullanici: Kullanici, id: number, g: z.output<typeof ppapMusteriKarariGovdesi>, denetimEki: DenetimEki,
): Promise<PpapDosyaCevabi> {
  const d = await sorgular.dosyaKilitle(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  if (d.surum !== g.surum) throw cakisma(PPAP_ILETILER.surumDegisti);
  if (d.pswDurumu !== 'gonderildi') throw ret(kapaliMi(d.pswDurumu) ? 'kapali' : 'kararGonderilmedi');
  if (kararNotuGerekir(g.karar) && g.not === null) throw ret('kararNotu', 'not');
  const p = await sorgular.sonGonderilenPaket(db, id);
  if (p === null && g.ek !== null) throw ret('kararPaketsizEk', 'ek');
  if (p !== null && p.musteriKarari !== null) throw cakisma(PPAP_ILETILER.kararVar);
  if (!(await sorgular.dosyaGuncelle(db, id, g.surum, { pswDurumu: g.karar }, kullanici.id))) throw cakisma(PPAP_ILETILER.surumDegisti);
  if (p !== null) {
    if (g.ek !== null) {
      const bag = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet: g.ek.ozet, kayit: ppapMusteriPswKaydi(id, p.no), ad: g.ek.ad, belgeTuru: null }, KM_DOSYA_SINIRI);
      denetimEki([denetimSatiri('bagla', bag)]);
    }
    if (!(await sorgular.paketKarari(db, id, p.no, { karar: g.karar, not: g.not, pswOzeti: g.ek?.ozet ?? null }, kullanici.id))) {
      throw cakisma(PPAP_ILETILER.kararVar);
    }
  }
  return dosyaOku(db, id);
}

// İmzalı PSW yalnız paketin kendi kaydından akar (oku yetkisiyle; Risk 23.1 cevap 2: müşteri belgesi, süzülecek içerik yok).
export async function musteriPswOku(db: Db, id: number, no: number): Promise<IkiliCevap> {
  const p = await sorgular.paket(db, id, no);
  if (p === null) throw bulunamadi(PPAP_ILETILER.paketYok);
  if (p.musteriPswOzeti === null) throw bulunamadi(PPAP_ILETILER.musteriPswYok);
  const akis = await dosyaTutamak.dosyaAkisi(db, ppapMusteriPswKaydi(id, no), p.musteriPswOzeti);
  if (akis === null) throw bulunamadi(PPAP_ILETILER.musteriPswYok);
  return akis;
}

export const PPAP_MUSTERI_SINIRI = 20;
export async function musteriAra(db: Db, ara: string): Promise<{ musteriler: { id: number; ad: string; kod: string | null }[] }> {
  return { musteriler: await firmaAra(db, { metin: ara, sinir: PPAP_MUSTERI_SINIRI, yalnizAktif: true, tur: 'musteri' }) };
}

// 4206 D4 (karar 11): son paket bir kez elektronik onaylanır; onaylayanın adı, o anki görevi ve zamanı PSW'ye basılır. PDF onaydan
// sonra üretilir: PDF'i olan (D3c ile D4 arasında onaysız üretilmiş) paket onaylanmaz, yol yeni paket (Risk 22.1 a).
export async function paketOnayla(db: Db, kullanici: Kullanici, id: number, no: number): Promise<PpapPaketListesiCevabi> {
  const d = await sorgular.dosyaKilitle(db, id);
  if (d === null) throw bulunamadi(PPAP_ILETILER.dosyaYok);
  const red = yazmaReddi(d.pswDurumu);
  if (red !== null) throw ret(red);
  const p = await sorgular.paket(db, id, no);
  if (p === null) throw bulunamadi(PPAP_ILETILER.paketYok);
  if (p.onaylayanId !== null) throw cakisma(PPAP_ILETILER.onayliPaket);
  if (p.pdfOzeti !== null) throw ret('onayPdfSonrasi');
  if ((await sorgular.sonPaketNo(db, id)) !== no) throw ret('sonPaketOnay');
  if (!(await sorgular.paketOnayla(db, id, no, kullanici.id, await kisiGorevi(db, kullanici.id)))) throw cakisma(PPAP_ILETILER.onayliPaket);
  return paketListesi(db, id);
}
