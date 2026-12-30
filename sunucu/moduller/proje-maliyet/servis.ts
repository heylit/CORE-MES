import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { MALIYET_KALEMLERI, PROJE_MASRAF_KATEGORILERI } from '#paylasilan/sozlesme/proje-maliyet.ts';
import type {
  EksikVeri, HedefYuzdesiCevabi, MaliyetKalemi, MaliyetOzeti, MasrafSecenekleriCevabi, ProjeMaliyetCevabi, Taban,
} from '#paylasilan/sozlesme/proje-maliyet.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { birimMaliyetleri, faizGetir, genelGiderOrani, giderBelgeleri, giderBelgesiSecenekleri, kurGetir, siparisFaturalari } from '../finans/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import type { BirimMaliyeti } from '../finans/disari.ts';
import { canliSira, karRiskiOraniGun } from '../plan/disari.ts';
import { projeGetir } from '../projeler/disari.ts';
import { malzemeMaliyetBilgileri, malzemeOzetleri } from '../malzemeler/disari.ts';
import { isEmriFasonTutarlari, malzemeBirimFiyatlari, siparisBirimFiyatlari, stokBirimiBasinaKg } from '../satin-alma/disari.ts';
import { emirSarfSonAlisTutarlari } from '../stok/disari.ts';
import { siparisAyrintisi, siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { bitenIsEmirleri, emirlerinIsEmriIdleri, emirlerinMalzemeIhtiyaci, emirlerinProjeleri, isEmriPlanBilgileri, isEmriSureleri, projeninIsEmirleri, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import type { ProjeIsEmri } from '../uretim-emirleri/disari.ts';
import { defterdekiIsEmirleri, defterOku, defterYaz, malzemeDefteriOku, malzemeDefterindekiEmirler, malzemeDefterYaz } from './sorgular.ts';
import * as sorgular from './sorgular.ts';
import {
  beklemeFinansmani, defteriUygula, dondurulacakMalzemeler, katkiKalemleri, genelGiderEksikleri, projeGeliri, dondurulacaklar, gercekTalasAdedi, gunlukFaizOrani, eksikKalemler, isEmriKaydi, malzemePlani, tahminiIsEmriMaliyeti, gecikmeCezasi, gecikmeGunu, gostergeler, haftalikBirikim, kalemKirilimi, karRiski, iscilikPlaniEksik, planTarihiEksik, sapanIsEmirleri, tahminiBitis,
} from './kurallar.ts';
import { MASRAF_YOK, aramaKalibi, bilesenTutariBilinmiyor, gercekBilesenFiyatlari, gercekCiftTutarlari, butceTl, maliyetFarki, masrafReddi, masrafSayilmaz, tabanKarari } from './kurallar.ts';
import { faturaDurumu, genelGiderGizliMaskesi, genelGiderGizliMi, tabanMaskesi } from './kurallar.ts';
import { iscilikHaricKatki, MASRAF_KALDIRMA_YETKISI, projeMasrafReddi, telafiPayi } from './kurallar.ts';
import { harcananMaliyet, hedefYuzdesi, HEDEF_YUZDESI_YETKISI } from './kurallar.ts';
import { fasonEksikleri, faturalananTutar, kalemdenFazlaAdet, kalemGelirleri, planGelirPaylari } from './kurallar.ts';
import { siparisSatirlarininGelirEmirleri, siparisSatirlarininGelirTelafileri } from '../uretim-emirleri/disari.ts';
import type { FaturaDurumu, FaturaKaydi, FaturaPayi, GelirPayi, MalzemeBileseni, MaliyetKaydi, ProjeGeliri as ProjeGeliriSonucu, TalasAdedi } from './kurallar.ts';

// Sipariş tutarı ve kâr için ayrıca bu işlem gerekir (180 cevabı: yalnız yönetici ve müdür). İşlem Çekirdek'in göçüyle gelir;
// listede yokken kimse fiyatı görmez.
export const FIYAT_ISLEMI = 'siparisler.fiyat-oku';

// Defter işinin bitiş penceresi: bütün kayıtlar (sistemde 2000'den önce iş emri yoktur).
const DEFTER_TARAMA_BASI = '2000-01-01T00:00:00Z';
const DEFTER_TARAMA_SONU = '9999-12-31T00:00:00Z';

// Projenin iş emri kayıtları (PM-B1, PM-B2 kapandı) ve emir başına malzeme kaydı. Ücretler ve fason tutarı bugünün kuruyla TRY'ye çevrilir;
// kuru olmayan tutar bilinmez sayılır.
async function maliyetKayitlari(
  db: Db, projeId: number, bugun: string,
): Promise<{ kayitlar: MaliyetKaydi[]; eksikler: EksikVeri[]; isler: ProjeIsEmri[]; fiyatsiz: Map<number, number> }> {
  const eksikler = new Set<EksikVeri>();
  const fiyatsiz = new Map<number, number>();
  const isler = await projeninIsEmirleri(db, projeId);
  if (isler.length === 0) return { kayitlar: [], eksikler: [...eksikler], isler, fiyatsiz };
  const idler = isler.map((i) => i.isEmriId);
  const sureler = await isEmriSureleri(db, idler);
  const fasonlar = await isEmriFasonTutarlari(db, idler);
  const istasyonUcret = await birimMaliyetleri(db, 'istasyon');
  const kisiUcret = await birimMaliyetleri(db, 'kisi');
  const sira = await canliSira(db, idler);
  // Açık işte bugünün oranı; bitmiş işin oranı defterde dondurulur (199 a).
  const genelGider = await genelGiderOrani(db, bugun);
  for (const e of genelGiderEksikleri(isler.map((i) => i.kaynakTur), genelGider)) eksikler.add(e);
  const kurlar = new Map<string, number | null>();
  const gunKuruyla = async (tutar: string, paraBirimi: string, gun: string): Promise<number | null> => {
    const anahtar = `${paraBirimi}|${gun}`;
    if (!kurlar.has(anahtar)) kurlar.set(anahtar, await kurGetir(db, paraBirimi, gun).then((k) => (k === null ? null : Number(k.kur))));
    const kur = kurlar.get(anahtar) ?? null;
    return kur === null ? null : Number(tutar) * kur;
  };
  const tlye = async (tutar: string, paraBirimi: string): Promise<number | null> => {
    const t = await gunKuruyla(tutar, paraBirimi, bugun);
    if (t === null) eksikler.add('kur_yok');
    return t;
  };
  const ucret = async (u: BirimMaliyeti | undefined): Promise<number | null> => {
    if (u === undefined) { eksikler.add('birim_maliyet_eksik'); return null; }
    return tlye(u.birimMaliyet, u.paraBirimi);
  };
  const planBitis = new Map(sira.yerlesimler.map((y) => [y.isEmriId, tesisGunu(y.bitis)]));

  const kayitlar: MaliyetKaydi[] = [];
  for (const i of isler) {
    const sure = sureler.get(i.isEmriId) ?? null;
    const kisiSaat = new Map<number, number | null>();
    for (const k of sure?.katilim ?? []) kisiSaat.set(k.kisiId, await ucret(kisiUcret.get(k.kisiId)));
    const satirlar = fasonlar.get(i.isEmriId) ?? [];
    const bitisGunu = i.bitis === null ? null : tesisGunu(new Date(i.bitis));
    // 4897: biten adımın fasonu bitiş gününün kuruyla: siparişi defterden sonra bağlanan kapanmış işin maliyeti her gün değişmez.
    const fasonKurGunu = i.durum === 'tamam' && bitisGunu !== null ? bitisGunu : bugun;
    let toplam: number | null = 0;
    for (const f of satirlar) {
      const t = await gunKuruyla(f.tutar, f.paraBirimi, fasonKurGunu);
      toplam = toplam === null || t === null ? null : toplam + t;
    }
    const istasyonSaat = i.kaynakTur === 'fason' ? null : await ucret(i.istasyonId === null ? undefined : istasyonUcret.get(i.istasyonId));
    kayitlar.push(isEmriKaydi({
      isEmri: { isEmriId: i.isEmriId, emirNo: i.emirNo, opNo: i.opNo, istasyonAd: i.istasyonAd, bitisZamani: i.bitis },
      kaynakTur: i.kaynakTur, durum: i.durum, adet: i.adet, saglam: i.saglam,
      birimSureDk: i.birimSureDk === null ? null : Number(i.birimSureDk), ayarSureDk: i.ayarSureDk === null ? null : Number(i.ayarSureDk),
      sure, istasyonSaat, genelGider, kisiSaat, fason: { satirlar, toplam },
      planBitisGunu: planBitis.get(i.isEmriId) ?? null, bitisGunu,
    }, bugun));
  }
  for (const k of await malzemeKayitlari(db, projeId, isler, kayitlar, eksikler, fiyatsiz)) kayitlar.push(k);
  return { kayitlar, eksikler: [...eksikler], isler, fiyatsiz };
}

type ProjeIsi = Awaited<ReturnType<typeof projeninIsEmirleri>>[number];

// PM-25, PM-27: üretim emri başına malzeme kaydı (iş emrine bağlı değil; bitince üretim emriyle dondurulur, 4116). Plan reçeteden (emrin brüt ihtiyacı), gerçek stoktan
// emre verilen net sarftan; plan malzemenin geçerli birim fiyatından (4675), gerçek bağlı siparişin fiyatından teslimine kadar (PM-51, PM-53), fazlası çıkış anındaki son alıştan (PM-52), eksi talaş. Bileşen projedeki başka emrin ürünüyse iç yarımamuldür;
// maliyeti kendi emrinde olduğu için burada sayılmaz. Gerçek talaşın parça adedi PM-31.
// 3384-c a: fiyatı bilinmeyen bileşen `fiyatsiz`a malzeme başına brüt miktarla yazılır (plan bileşeni varsa onun miktarı, yoksa gerçek sarf).
async function malzemeKayitlari(
  db: Db, projeId: number, isler: readonly ProjeIsi[], isKayitlari: readonly MaliyetKaydi[], eksikler: Set<EksikVeri>, fiyatsiz: Map<number, number>,
): Promise<MaliyetKaydi[]> {
  const emirIdleri = [...new Set(isler.map((i) => i.uretimEmriId))];
  // Net sarf ve çıkış anındaki son alış tutarı aynı okumadan (PM-27, PM-52): çift ve toplam miktar emirlerinNetSarfi ile
  // birebir aynıdır. Müşterinin lotundan harcanan ayrı satırdır, tutarı sıfırdır (5459).
  const sonAlislar = await emirSarfSonAlisTutarlari(db, emirIdleri);
  const sarflar = new Map<number, { malzemeNo: number; miktar: number; musterinin?: true }[]>();
  for (const r of sonAlislar) {
    const liste = sarflar.get(r.emirId) ?? [];
    if (r.musteriMiktari === null || Number(r.miktar) !== 0) liste.push({ malzemeNo: r.malzemeId, miktar: Number(r.miktar) });
    if (r.musteriMiktari !== null) liste.push({ malzemeNo: r.malzemeId, miktar: Number(r.musteriMiktari), musterinin: true });
    sarflar.set(r.emirId, liste);
  }
  const sarfNolari = [...new Set([...sarflar.values()].flat().map((b) => b.malzemeNo))];
  const { bilesenler, netKg: urunNetKg, planBilesenleri } = await malzemeHazirla(db, emirIdleri, sarfNolari);
  const siparisFiyatlari = sarfNolari.length === 0 ? [] : await siparisBirimFiyatlari(db, { emirIdleri, projeIdleri: [projeId], malzemeNolar: sarfNolari });
  const ciftTutarlari = gercekCiftTutarlari(sonAlislar, siparisFiyatlari, projeId);
  const fiyatsizMiktar = { plan: new Map<number, number>(), gercek: new Map<number, number>() };
  const tutar = (tur: 'plan' | 'gercek', b: readonly MalzemeBileseni[], adet: number, netKg: number | null, kullanim?: TalasAdedi): number | null => {
    if (b.some(bilesenTutariBilinmiyor)) eksikler.add('birim_maliyet_eksik');
    const m = fiyatsizMiktar[tur];
    for (const x of b.filter(bilesenTutariBilinmiyor)) m.set(x.malzemeNo, (m.get(x.malzemeNo) ?? 0) + x.brut);
    const p = malzemePlani(b, adet, netKg, kullanim);
    if (p.talas === null && p.tutar !== null) eksikler.add('talas_dusulmedi');
    return p.tutar;
  };
  const kayitBul = new Map(isKayitlari.flatMap((k) => (k.isEmri === null ? [] : [[k.isEmri.isEmriId, k] as const])));

  const sonuc: MaliyetKaydi[] = [];
  for (const emirId of emirIdleri) {
    const isleri = isler.filter((i) => i.uretimEmriId === emirId).sort((a, b) => a.opNo - b.opNo);
    const ilk = isleri[0];
    const son = isleri.at(-1);
    if (ilk === undefined || son === undefined) continue;
    const netKg = urunNetKg(emirId);
    const bitti = isleri.every((i) => i.durum === 'tamam');
    const planB = planBilesenleri(emirId);
    const plan = planB === null ? null : tutar('plan', planB, ilk.adet, netKg);
    const gercekB = gercekBilesenFiyatlari(bilesenler(sarflar.get(emirId) ?? []), ciftTutarlari, emirId);
    const gercek = tutar('gercek', gercekB, ilk.adet, netKg, gercekTalasAdedi(bitti, ilk.adet, ilk.saglam, son.saglam));
    const musteriMalzemesi = [...(planB ?? []), ...gercekB].some((b) => b.musteriMalzemesi === true);
    const kayitlari = isleri.flatMap((i) => kayitBul.get(i.isEmriId) ?? []);
    const planlar = kayitlari.flatMap((k) => (k.planTarihi === null ? [] : [k.planTarihi])).sort();
    const gercekler = kayitlari.flatMap((k) => (k.gercekTarihi === null ? [] : [k.gercekTarihi])).sort();
    sonuc.push({
      isEmri: null, uretimEmriId: emirId, ucretler: {}, bitti, adet: ilk.adet, saglam: son.saglam,
      planTarihi: planlar.at(-1) ?? null, gercekTarihi: gercekler.at(-1) ?? null,
      plan: { malzeme: plan }, gercek: { malzeme: gercek }, musteriMalzemesi,
    });
  }
  for (const no of new Set([...fiyatsizMiktar.plan.keys(), ...fiyatsizMiktar.gercek.keys()])) {
    fiyatsiz.set(no, fiyatsizMiktar.plan.get(no) ?? fiyatsizMiktar.gercek.get(no) ?? 0);
  }
  return sonuc;
}

// Emirlerin malzeme fiyatlaması için ortak okuma: brüt ihtiyaç, emrin ürünü, bileşenlerin birim fiyatı (4675, 4897: Finans, yoksa kg fiyatı, yoksa son alış) ve ağırlığı. Bileşen, verilen emirlerden
// birinin ürünüyse iç yarımamuldür ve sayılmaz (maliyeti kendi emrindedir).
async function malzemeHazirla(db: Db, emirIdleri: readonly number[], ekNolar: readonly number[] = []) {
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, [...emirIdleri]);
  const urunler = new Map<number, { malzemeNo: number | null; adet: number } | null>();
  const ozetler = await uretimEmriOzetleri(db, emirIdleri);
  for (const id of emirIdleri) {
    const o = ozetler.get(id);
    urunler.set(id, o === undefined ? null : { malzemeNo: o.malzemeNo, adet: o.adet });
  }
  const icUrunler = new Set([...urunler.values()].flatMap((u) => (u?.malzemeNo == null ? [] : [u.malzemeNo])));
  const nolar = [...new Set([...icUrunler, ...[...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((b) => b.malzemeNo)), ...ekNolar])];
  const bilgiler = await malzemeMaliyetBilgileri(db, nolar);
  const fiyatlar = await malzemeBirimFiyatlari(db, nolar);
  const sayi = (m: string | null | undefined): number | null => (m === null || m === undefined ? null : Number(m));
  const bilesenler = (satirlar: readonly { malzemeNo: number; miktar: number; musterinin?: true }[]): MalzemeBileseni[] =>
    satirlar.filter((b) => !icUrunler.has(b.malzemeNo)).map((b) => {
      const bilgi = bilgiler.get(b.malzemeNo);
      const fiyat = fiyatlar.get(b.malzemeNo);
      return {
        malzemeNo: b.malzemeNo, brut: b.miktar, tryBirimFiyati: sayi(fiyat?.tryBirimFiyati), hammadde: (bilgi?.kaliteKodu ?? null) !== null,
        kgBasina: stokBirimiBasinaKg(bilgi?.stokBirimi ?? null, bilgi?.birimKg ?? null),
        // Müşterinin malının talaşı bize gelir yazmaz; ağırlığı hesapta kalır ki öteki kütüklerin talaşı doğru bulunsun.
        ...(b.musterinin === true || fiyat?.kaynak === 'musteri' ? { tryTalasKgFiyati: 0, musteriMalzemesi: true } : { tryTalasKgFiyati: sayi(fiyat?.kg?.tryTalasKgFiyati) }),
      };
    });
  const netKg = (emirId: number): number | null => {
    const urun = urunler.get(emirId)?.malzemeNo ?? null;
    return urun === null ? null : bilgiler.get(urun)?.netKg ?? null;
  };
  const planBilesenleri = (emirId: number): MalzemeBileseni[] | null => {
    const ihtiyac = ihtiyaclar.get(emirId) ?? null;
    return ihtiyac === null ? null : bilesenler(ihtiyac.map((b) => ({ malzemeNo: b.malzemeNo, miktar: Number(b.brut) })));
  };
  return { urunler, bilesenler, netKg, planBilesenleri };
}

// Plan motoru (227 a) emrin planlanan malzeme maliyetini kâr katkısından düşer: PM-25 kuralıyla, bugünün birim fiyatıyla, TRY. Fiyatı eksik
// bileşen ya da ihtiyacı okunamayan emir null; bulunmayan emir haritada yoktur. Verilen emirlerden birinin ürünü olan bileşen sayılmaz.
// Yetki denetlemez.
export async function uretimEmriMalzemeMaliyetleri(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, number | null>> {
  const sonuc = new Map<number, number | null>();
  const idler = [...new Set(uretimEmriIdleri)];
  if (idler.length === 0) return sonuc;
  const { urunler, netKg, planBilesenleri } = await malzemeHazirla(db, idler);
  for (const id of idler) {
    const urun = urunler.get(id);
    if (urun === null || urun === undefined) continue;
    const b = planBilesenleri(id);
    sonuc.set(id, b === null ? null : malzemePlani(b, urun.adet, netKg(id)).tutar);
  }
  return sonuc;
}

// 4370 D2 (PM-36a): satırlara bağlı emirlerin gelire giren adedi (kalem en ilerideki emirden), üretim emri kimliğiyle. Plan kablolamayla
// okur: plan geliri ve gecikme ağırlığı proje gelirindeki payla aynı olsun; telafi, kapattığı eksiğin payını taşır (5146). Yetki denetlemez.
export async function emirlerinGelirAdetleri(db: Db, satirIdleri: readonly number[]): Promise<Map<number, number>> {
  const sonuc = new Map<number, number>();
  if (satirIdleri.length === 0) return sonuc;
  const satirlar = await siparisSatiriOzetleri(db, [...satirIdleri]);
  const telafiler = await siparisSatirlarininGelirTelafileri(db, satirIdleri);
  for (const [satirId, emirler] of await siparisSatirlarininGelirEmirleri(db, satirIdleri)) {
    const satir = satirlar.get(satirId);
    if (satir === undefined) continue;
    for (const [emirId, pay] of planGelirPaylari(Number(satir.miktar), emirler, telafiler.get(satirId) ?? [])) sonuc.set(emirId, pay);
  }
  return sonuc;
}

// PM-36, 1398 a: emirlerin sipariş satırı payları; siparişin faturalanan kısmı fatura kuruyla, kalanı para birimi başına bugünün kuruyla.
// Satırsız emir gelire girmez ve bildirilir.
// 4322 D3: telafi emri kendi başına gelire girmez; biten kaynağının eksiğini kapatır, satırın geliri kaynak emirdedir (iki kez sayılmaz).
// 4370 (Risk k1): rework de girmez (aynı parçayı yeniden işler); gelire pay veren küme kalem toplamının (T) kümesiyle aynıdır.
async function gelirHesapla(db: Db, isler: readonly ProjeIsEmri[], bugun: string, eksikler: EksikVeri[]): Promise<ProjeGeliriSonucu & { fazlaAdet: number | null } & ReturnType<typeof faturalananTutar>> {
  const emirler = new Map(isler.filter((i) => i.emirTuru !== 'telafi' && i.emirTuru !== 'rework').map((i) => [i.uretimEmriId, i]));
  if ([...emirler.values()].some((e) => e.siparisSatiriId === null)) eksikler.push('satirsiz_emir');
  const bagli = [...emirler.values()].filter((e) => e.siparisSatiriId !== null);
  const satirlar = await siparisSatiriOzetleri(db, bagli.map((e) => e.siparisSatiriId!));
  const kalemEmirleri = await siparisSatirlarininGelirEmirleri(db, bagli.map((e) => e.siparisSatiriId!));
  const telafiler = await siparisSatirlarininGelirTelafileri(db, bagli.map((e) => e.siparisSatiriId!));
  const kalemPaylari = new Map<number, ReturnType<typeof kalemGelirleri>>();
  const kurlar = new Map<string, number | null>();
  const kurOku = async (paraBirimi: string, gun: string): Promise<number | null> => {
    const anahtar = `${paraBirimi}|${gun}`;
    if (!kurlar.has(anahtar)) kurlar.set(anahtar, await kurGetir(db, paraBirimi, gun).then((k) => (k === null ? null : Number(k.kur))));
    return kurlar.get(anahtar) ?? null;
  };
  const faturalar = await siparisFaturalari(db, [...new Set([...satirlar.values()].map((s) => s.siparisId))]);
  const siparisTutarlari = new Map<number, number | null>();
  const siparisTutariOku = async (siparisId: number): Promise<number | null> => {
    if (!siparisTutarlari.has(siparisId)) {
      const { araToplam } = await siparisAyrintisi(db, siparisId);
      siparisTutarlari.set(siparisId, araToplam === null ? null : Number(araToplam));
    }
    return siparisTutarlari.get(siparisId) ?? null;
  };
  const durumlar = new Map<number, FaturaDurumu | null | 'bilinmez'>();
  const faturaOku = async (siparisId: number, paraBirimi: string): Promise<FaturaDurumu | null | 'bilinmez'> => {
    if (durumlar.has(siparisId)) return durumlar.get(siparisId) ?? null;
    const belgeler = faturalar.get(siparisId) ?? [];
    const kayitlar: FaturaKaydi[] = [];
    for (const f of belgeler) {
      // Başka para birimindeki belge (çoğunlukla TL kesilen döviz siparişi) sipariş para birimine belge gününün kuruyla çevrilir.
      const belgeKuru = f.paraBirimi === paraBirimi ? null : await kurOku(paraBirimi, f.belgeTarihi);
      const doviz = f.paraBirimi === paraBirimi ? Number(f.tutar) : belgeKuru === null ? null : Number(f.netTl) / belgeKuru;
      kayitlar.push({ tur: f.tur, doviz, tl: Number(f.netTl) });
    }
    const d = faturaDurumu(kayitlar, belgeler.length === 0 ? null : await siparisTutariOku(siparisId));
    durumlar.set(siparisId, d);
    return d;
  };
  const kalemPayiOku = (satirId: number, miktar: number): ReturnType<typeof kalemGelirleri> => {
    let m = kalemPaylari.get(satirId);
    if (m === undefined) { m = kalemGelirleri(miktar, kalemEmirleri.get(satirId) ?? [], telafiler.get(satirId) ?? []); kalemPaylari.set(satirId, m); }
    return m;
  };
  const paylar: GelirPayi[] = [];
  const faturaPaylari: FaturaPayi[] = [];
  for (const e of bagli) {
    const satir = satirlar.get(e.siparisSatiriId!);
    if (satir === undefined) { paylar.push({ adet: e.adet, birimFiyat: null, kur: null, iptal: false, fatura: null }); continue; }
    const kur = await kurOku(satir.paraBirimi, bugun);
    const iptal = satir.siparisDurumu === 'iptal';
    const fatura = iptal ? null : await faturaOku(satir.siparisId, satir.paraBirimi);
    const bilinmez = !iptal && (kur === null || fatura === 'bilinmez');
    if (bilinmez && !eksikler.includes('kur_yok')) eksikler.push('kur_yok');
    const satirPaylari = kalemPayiOku(e.siparisSatiriId!, Number(satir.miktar));
    const pay = satirPaylari.get(e.uretimEmriId) ?? { adet: e.adet, pay: e.adet };
    const belgeler = faturalar.get(satir.siparisId) ?? [];
    if (belgeler.length > 0) {
      faturaPaylari.push({
        siparisTutari: await siparisTutariOku(satir.siparisId), satirTutari: satir.birimFiyat === null ? null : Number(satir.birimFiyat) * Number(satir.miktar),
        projeAdedi: pay.pay, satirAdedi: [...satirPaylari.values()].reduce((t, p) => t + p.pay, 0),
        belgeler: belgeler.map((f) => ({ tur: f.tur, tl: Number(f.netTl) })),
      });
    }
    paylar.push({
      adet: pay.adet, kalemPayi: pay.pay, birimFiyat: satir.birimFiyat === null ? null : Number(satir.birimFiyat), kur: fatura === 'bilinmez' ? null : kur, iptal,
      fatura: fatura === 'bilinmez' ? null : fatura,
    });
  }
  return { ...projeGeliri(paylar), ...faturalananTutar(faturaPaylari), fazlaAdet: kalemdenFazlaAdet(paylar) };
}

// harcanan: PM-57, bütün kalemlerin gerçekleşeni; maliyet cevabına girmez.
type Hesap = Omit<ProjeMaliyetCevabi, 'ozet'> & { isEmriSayisi: number; harcanan: number | null };

// Projenin maliyet özeti (197 a): salt okuma; hesap kurallar.ts'tedir. Gelir sipariş para biriminden TRY'ye: faturalanan kısım fatura kuruyla,
// kalanı bugünün kuruyla (1398 a).
export async function projeMaliyeti(db: Db, kullanici: Kullanici, projeId: number, simdi = Date.now()): Promise<ProjeMaliyetCevabi> {
  const { isEmriSayisi: _sayi, harcanan: _harcanan, ...gercek } = await hesapla(db, kullanici, projeId, simdi);
  // 2661 a: maske cevabın tamamına bir kez uygulanır; özet (tahmini son, fark) maskelenmiş toplamlardan kurulur.
  const h = gercek.genelGiderGizli ? genelGiderGizliMaskesi(gercek) : gercek;
  return { ...h, ozet: await maliyetOzeti(db, projeId, h) };
}

// PM-57 (4947 madde 25 a): tutarlar burada kalır; dışarı yalnız yüzde, aşım ve boşsa nedeni çıkar.
export async function projeHedefYuzdesi(db: Db, kullanici: Kullanici, projeId: number, simdi = Date.now()): Promise<HedefYuzdesiCevabi> {
  if (!islemVarMi(kullanici, 'projeler.oku')) throw yetkiYok(HEDEF_YUZDESI_YETKISI);
  const h = await hesapla(db, kullanici, projeId, simdi);
  // Üretim dışı masraf da harcanmıştır (PM-42 son gerçekleşen).
  const { sonGerceklesen } = await maliyetOzeti(db, projeId, { gerceklesen: h.harcanan, kalanPlan: null });
  return hedefYuzdesi({
    emirVar: h.isEmriSayisi > 0, gizli: h.genelGiderGizli, butce: h.butce, butceKuruYok: h.eksikler.includes('butce_kuru_yok'),
    plan: h.eksikKalemler.length === 0 ? h.plan : null, harcanan: sonGerceklesen,
  });
}

async function hesapla(db: Db, kullanici: Kullanici, projeId: number, simdi: number): Promise<Hesap> {
  const proje = await projeGetir(db, projeId);
  if (proje === null) throw bulunamadi('Proje bulunamadı.');
  const fiyatGorunur = (kullanici.islemler as readonly string[]).includes(FIYAT_ISLEMI);
  const bugun = tesisGunu(simdi);
  const eksikler: EksikVeri[] = [];

  const siparis = proje.siparisId === null ? null : await siparisAyrintisi(db, proje.siparisId);
  if (siparis === null) eksikler.push('siparis_yok');
  // PM-43 (198 a): bütçe döviz girildiyse bugünün kuruyla TRY'ye çevrilir.
  const butceKuru = proje.butceTutari === null || proje.butceParaBirimi === null || proje.butceParaBirimi === 'TRY'
    ? null : await kurGetir(db, proje.butceParaBirimi, bugun).then((k) => (k === null ? null : Number(k.kur)));
  const { butce, kurYok: butceKuruYok } = butceTl(proje.butceTutari, proje.butceParaBirimi, butceKuru);
  if (butceKuruYok) eksikler.push('butce_kuru_yok');

  const { kayitlar: guncel, eksikler: kayitEksikleri, isler, fiyatsiz } = await maliyetKayitlari(db, projeId, bugun);
  const { gelir, kurFarki, fazlaAdet, faturalanan, iade, bilinmiyor } = await gelirHesapla(db, isler, bugun, eksikler);
  // 199 a, 4116: bitmiş iş emri ve bitmiş üretim emrinin malzemesi defterden, açık kayıt güncel fiyatla.
  const isKayitlari = defteriUygula(guncel, await defterOku(db, projeId), await malzemeDefteriOku(db, projeId));
  eksikler.push(...kayitEksikleri, ...fasonEksikleri(isKayitlari).filter((e) => !kayitEksikleri.includes(e)));
  // 212 a, 213 a: bekleme finansmanı TL faiziyle, tahsilata (bitiş + sipariş vadesi) kadar; vade girilmemişse bitişe kadar.
  const faiz = isKayitlari.length === 0 ? null : await faizGetir(db, 'TRY', bugun);
  if (isKayitlari.length > 0 && faiz === null) eksikler.push('faiz_yok');
  // Vade uyarısı yalnız hesaplanan finansman varken anlamlıdır; iş emri yoksa asıl eksik odur.
  if (isler.length === 0) eksikler.push('is_emri_yok');
  if (isKayitlari.length > 0 && siparis !== null && siparis.odemeVadesiGun === null) eksikler.push('vade_yok');
  // PM-47: planı bilinmeyen kayıt bekleme finansmanının planında sayılmaz (PM-29); kullanıcı bunu görmeli.
  if (planTarihiEksik(isKayitlari)) eksikler.push('plan_tarihi_yok');
  if (iscilikPlaniEksik(isKayitlari)) eksikler.push('iscilik_plani_yok');
  const tabanEksik = eksikKalemler(isKayitlari);
  const finansmanHesabi = (taban: readonly MaliyetKalemi[]): MaliyetKaydi | null => beklemeFinansmani(
    isKayitlari, taban, gunlukFaizOrani(faiz === null ? null : Number(faiz.aylikYuzde)), siparis?.odemeVadesiGun ?? 0, bugun,
  );
  const finansman = finansmanHesabi(MALIYET_KALEMLERI.filter((k) => !tabanEksik.includes(k)));
  // Harcananın finansmanı planı bilinmeyen kalemi de (işçilik) taşır: harcanan her kalemi sayar.
  const harcananFinansmani = finansmanHesabi(MALIYET_KALEMLERI);
  const kayitlar = finansman === null ? isKayitlari : [...isKayitlari, finansman];
  const eksik = eksikKalemler(kayitlar);
  const dahil = MALIYET_KALEMLERI.filter((k) => !eksik.includes(k));
  // #10: bir kalem bilinmiyorsa ya da bekleme finansmanı hesaplanamıyorsa maliyet tam değildir.
  const tam = eksik.length === 0 && (finansman !== null || isKayitlari.length === 0);
  const katkiTam = katkiKalemleri(kayitlar).length === MALIYET_KALEMLERI.length && (finansman !== null || isKayitlari.length === 0);
  const g = gostergeler(kayitlar, dahil, gelir, butce, tam, katkiTam);
  const gecikme = gecikmeGunu(tahminiBitis(isKayitlari, bugun), siparis?.termin ?? null);
  // 227 a: kâr riski oranının tek kaynağı plan bedel ayarı (müdür değiştirir, 210 a).
  const karRiskiOrani = await karRiskiOraniGun(db);
  const fiyat = <T>(deger: T): T | null => (fiyatGorunur ? deger : null);
  const sayi = (metin: string | null | undefined): number | null => (metin === null || metin === undefined ? null : Number(metin));

  return {
    proje: { id: proje.id, kod: proje.kod, ad: proje.ad },
    siparis: siparis === null ? null : {
      id: siparis.id, no: siparis.no, termin: siparis.termin, paraBirimi: siparis.paraBirimi, tutar: fiyat(Number(siparis.araToplam)),
    },
    fiyatGorunur,
    bugun,
    gelir: fiyat(gelir),
    kurFarki: fiyat(kurFarki),
    faturalanan: fiyat(faturalanan),
    faturalananBilinmiyor: fiyatGorunur && bilinmiyor,
    iade: fiyat(iade),
    // 4370: adet fiyat değildir; fiyat yetkisi olmayan da görür.
    fazlaAdet,
    butce,
    hedef: g.hedef,
    plan: g.plan,
    gerceklesen: g.gerceklesen,
    bugunePlan: g.bugunePlan,
    kalanPlan: g.kalanPlan,
    sapma: fiyat(g.sapma),
    katkiPayi: fiyat(g.katkiPayi),
    iscilikHaricKatki: fiyat(iscilikHaricKatki(kayitlar, gelir, finansman !== null)),
    katkiOrani: fiyat(g.katkiOrani),
    planlananKatkiOrani: fiyat(g.planlananKatkiOrani),
    karRiski: {
      gecikmeGunu: gecikme,
      gunlukOran: karRiskiOrani,
      tutar: fiyat(karRiski(g.katkiPayi, karRiskiOrani, gecikme)),
      ceza: fiyat(gecikmeCezasi(gelir, sayi(siparis?.cezaOraniGun), sayi(siparis?.cezaTavaniOrani), gecikme)),
    },
    kalemler: kalemKirilimi(kayitlar),
    haftalar: haftalikBirikim(kayitlar, dahil),
    sapanIsEmirleri: fiyatGorunur ? sapanIsEmirleri(kayitlar, dahil) : [],
    eksikKalemler: eksik,
    eksikler,
    genelGiderGizli: genelGiderGizliMi(kayitlar),
    telafi: telafiPayi(kayitlar, new Map(isler.map((i) => [i.isEmriId, i.uretimEmriId])),
      new Set(isler.filter((i) => i.emirTuru === 'telafi').map((i) => i.uretimEmriId)), dahil, g.plan !== null),
    isEmriSayisi: isler.length,
    harcanan: harcananMaliyet(harcananFinansmani === null ? isKayitlari : [...isKayitlari, harcananFinansmani]),
    fiyatsizMalzemeler: await fiyatsizMalzemeler(db, fiyatsiz),
  };
}

// 3384-c a: "Fiyatı bilinmeyen malzemeler" kartı; ekran Logo son alış önerisini stok koduyla sorar. Fiyat taşımaz.
async function fiyatsizMalzemeler(db: Db, fiyatsiz: ReadonlyMap<number, number>): Promise<NonNullable<ProjeMaliyetCevabi['fiyatsizMalzemeler']>> {
  if (fiyatsiz.size === 0) return [];
  const ozet = await malzemeOzetleri(db, [...fiyatsiz.keys()]);
  return [...fiyatsiz].flatMap(([no, miktar]) => {
    const o = ozet.get(no);
    return o === undefined ? [] : [{ malzemeNo: no, stokKodu: o.kod, ad: o.ad, miktar: Number(miktar.toFixed(4)), birim: o.birim }];
  }).sort((a, b) => a.stokKodu.localeCompare(b.stokKodu, 'tr'));
}

// 199 a, 236 a: bitmiş iş emirlerinin o anki maliyetini deftere sunucu işi yazar; ekran yalnız okur. Defterde olmayan bitmiş iş emri
// bulunmayan proje hesaplanmaz. Dönen sayı yazılan satırdır.
export async function bitenleriDondur(db: Db, simdi = Date.now()): Promise<number> {
  const defterde = await defterdekiIsEmirleri(db);
  const malzemeDefterinde = await malzemeDefterindekiEmirler(db);
  const bugun = tesisGunu(simdi);
  // PM-47: yalnız defterde olmayan biten iş emri olan projeler hesaplanır. Pencere sınırsızdır: çevrimdışı kuyruktan geriye tarihli
  // gelen bitiş de, saat farkıyla ileri tarihli olan da kaçmaz.
  const bitenler = await bitenIsEmirleri(db, DEFTER_TARAMA_BASI, DEFTER_TARAMA_SONU);
  const yeniler = bitenler.filter((i) => !defterde.has(i.isEmriId));
  // 4116: bütün iş emirleri bitmiş ama malzemesi defterde olmayan üretim emri de projeyi hesaplatır; yarım emir her turda hesaplanmasın diye
  // iş emirlerinin hepsi biten listesinde olmalı.
  const bitenIdler = new Set(bitenler.map((i) => i.isEmriId));
  const malzemeAdayi = [...new Set(bitenler.map((i) => i.uretimEmriId))].filter((id) => !malzemeDefterinde.has(id));
  const isEmriIdleri = await emirlerinIsEmriIdleri(db, malzemeAdayi);
  const bitmisEmirler = malzemeAdayi.filter((id) => (isEmriIdleri.get(id) ?? []).every((i) => bitenIdler.has(i)));
  const emirler = [...new Set([...yeniler.map((i) => i.uretimEmriId), ...bitmisEmirler])];
  if (emirler.length === 0) return 0;
  const projeler = new Set((await emirlerinProjeleri(db, emirler)).values());
  let yazilan = 0;
  for (const projeId of projeler) {
    const { kayitlar } = await maliyetKayitlari(db, projeId, bugun);
    yazilan += await defterYaz(db, projeId, null, dondurulacaklar(kayitlar, defterde));
    yazilan += await malzemeDefterYaz(db, projeId, dondurulacakMalzemeler(kayitlar, malzemeDefterinde));
  }
  return yazilan;
}

// Plan motoru (Üretim emirleri 6c) iş emrinin tahmini maliyetini buradan alır: işleme + ayar + fason planı, TRY, KDV hariç, bugünün kuru
// ve ücretiyle. Biri bilinmiyorsa null; bulunmayan iş emri haritada yoktur. Yetki denetlemez.
export async function isEmriTahminiMaliyetleri(db: Db, isEmriIdleri: readonly number[], simdi = Date.now()): Promise<Map<number, number | null>> {
  const sonuc = new Map<number, number | null>();
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return sonuc;
  const bugun = tesisGunu(simdi);
  const bilgiler = await isEmriPlanBilgileri(db, idler);
  if (bilgiler.size === 0) return sonuc;
  const fasonlar = await isEmriFasonTutarlari(db, idler);
  const istasyonUcret = await birimMaliyetleri(db, 'istasyon');
  const kurlar = new Map<string, number | null>();
  const tlye = async (tutar: string, paraBirimi: string): Promise<number | null> => {
    if (!kurlar.has(paraBirimi)) kurlar.set(paraBirimi, await kurGetir(db, paraBirimi, bugun).then((k) => (k === null ? null : Number(k.kur))));
    const kur = kurlar.get(paraBirimi) ?? null;
    return kur === null ? null : Number(tutar) * kur;
  };
  for (const [id, b] of bilgiler) {
    const kaynakTur = b.kaynak?.tur ?? null;
    const satirlar = fasonlar.get(id) ?? [];
    let toplam: number | null = 0;
    for (const f of satirlar) {
      const t = await tlye(f.tutar, f.paraBirimi);
      toplam = toplam === null || t === null ? null : toplam + t;
    }
    const u = kaynakTur === 'fason' || b.istasyonId === null ? undefined : istasyonUcret.get(b.istasyonId);
    const istasyonSaat = u === undefined ? null : await tlye(u.birimMaliyet, u.paraBirimi);
    const kayit = isEmriKaydi({
      isEmri: { isEmriId: id, emirNo: '', opNo: b.opNo, istasyonAd: null, bitisZamani: null },
      kaynakTur, durum: 'bekliyor', adet: b.adet, saglam: null,
      birimSureDk: b.birimSureDk === null ? null : Number(b.birimSureDk), ayarSureDk: b.ayarSureDk === null ? null : Number(b.ayarSureDk),
      sure: null, istasyonSaat, genelGider: null, kisiSaat: new Map(), fason: { satirlar, toplam },
      planBitisGunu: null, bitisGunu: null,
    }, bugun);
    sonuc.set(id, tahminiIsEmriMaliyeti(kayit.plan));
  }
  return sonuc;
}

// --- Taban fotoğrafı (934, 936 a) ve üretim dışı masraf (911 b, 940 c) ---

async function maliyetOzeti(db: Db, projeId: number, h: Pick<Hesap, 'gerceklesen' | 'kalanPlan'>): Promise<MaliyetOzeti> {
  const tabanSatirlari = await sorgular.tabanlar(db, projeId);
  const baglar = await sorgular.masrafBaglari(db, projeId);
  const belgeler = await giderBelgeleri(db, baglar.map((b) => b.belgeId));
  const adlar = await kisiAdlari(db, [...tabanSatirlari.map((t) => t.kisiId), ...baglar.map((b) => b.kisiId)]);
  const tabanlar: Taban[] = tabanSatirlari.map((t) => ({
    sira: t.sira,
    plan: t.plan === null ? null : Number(t.plan),
    kalemler: MALIYET_KALEMLERI.map((kalem) => ({ kalem, plan: t.kalemler[kalem] ?? null })),
    eksikKalemler: t.eksikKalemler as MaliyetKalemi[],
    isEmriSayisi: t.isEmriSayisi,
    gerekce: t.gerekce,
    kisiAd: adlar.get(t.kisiId) ?? null,
    an: t.an,
    genelGiderGizli: t.genelGiderGizli,
  })).map((t) => tabanMaskesi(t, t.genelGiderGizli));
  // Bağ belgeye yabancı anahtarla durur; belge silinmez, iptal edilir ve iptal satırı toplama girmez (PM-42); sayılmayan türdeki eski bağ da (PM-49).
  const masraflar = baglar.flatMap((b) => {
    const d = belgeler.get(b.belgeId);
    if (d === undefined) return [];
    return [{
      id: b.id, belgeId: b.belgeId, belgeNo: d.belgeNo, belgeTarihi: d.belgeTarihi, kategori: d.kategori, aciklama: d.aciklama,
      tutarTl: Number(d.tutarTl), iptal: d.durum === 'iptal', sayilmaz: masrafSayilmaz(d, PROJE_MASRAF_KATEGORILERI), gorevId: b.gorevId, kisiAd: adlar.get(b.kisiId) ?? null, an: b.an,
    }];
  });
  const [taban = null, ...tabanGecmisi] = tabanlar;
  return { taban, tabanGecmisi, masraflar, ...maliyetFarki(taban?.plan ?? null, h.gerceklesen, h.kalanPlan, masraflar) };
}

const TABAN_KISITLARI = { proje_maliyet_taban_sira_tekil: 'Taban aynı anda başka biri tarafından alındı; sayfayı yenileyin.' };
const MASRAF_KISITLARI = {
  proje_maliyet_masraf_belge_tekil: { ileti: 'Bu belge zaten bir projeye bağlı.', alan: 'belgeId' },
  proje_maliyet_masraf_gorev: { ileti: 'Görev bu projede yok.', alan: 'gorevId' },
};

// PM-40: taban o anki plan maliyetidir (bugünün ücret ve kuruyla, bitmiş iş emri defterden); kişi ve zaman sunucudan.
export async function tabanAl(db: Db, kullanici: Kullanici, projeId: number, gerekce: string | null, simdi = Date.now()): Promise<{ tamam: true }> {
  const h = await hesapla(db, kullanici, projeId, simdi);
  const karar = tabanKarari((await sorgular.tabanlar(db, projeId)).length, h.isEmriSayisi, gerekce);
  if ('ret' in karar) throw gecersiz(karar.ret);
  await kisitKorumali(TABAN_KISITLARI, () => sorgular.tabanEkle(db, projeId, {
    sira: karar.sira,
    plan: h.plan,
    kalemler: Object.fromEntries(h.kalemler.map((k) => [k.kalem, k.plan])),
    eksikKalemler: h.eksikKalemler,
    isEmriSayisi: h.isEmriSayisi,
    gerekce: karar.gerekce,
    genelGiderGizli: h.genelGiderGizli,
  }, kullanici.id));
  return { tamam: true };
}

// PM-41: bağ kişiyle ve zamanla yazılır; bir belge tek projeye bağlanır, görev aynı projeden olmalıdır.
export async function masrafBagla(db: Db, kullanici: Kullanici, projeId: number, g: { belgeId: number; gorevId: number | null }): Promise<{ tamam: true }> {
  const proje = await projeGetir(db, projeId);
  if (proje === null) throw bulunamadi('Proje bulunamadı.');
  const kapali = projeMasrafReddi(proje.durum);
  if (kapali !== null) throw cakisma(kapali);
  const belge = (await giderBelgeleri(db, [g.belgeId])).get(g.belgeId);
  const ret = masrafReddi(belge, PROJE_MASRAF_KATEGORILERI);
  if (ret === MASRAF_YOK) throw bulunamadi(ret);
  if (ret !== null) throw gecersiz(ret);
  await kisitKorumali(MASRAF_KISITLARI, () => sorgular.masrafBagla(db, projeId, g.belgeId, g.gorevId, kullanici.id));
  return { tamam: true };
}

// PM-46 (K18 a): kaldırma proje yazmanın yanında maliyet okumayı da ister; her kaldırma iz bırakır.
export async function masrafBagiKaldir(db: Db, kullanici: Kullanici, bagId: number): Promise<{ tamam: true }> {
  if (!islemVarMi(kullanici, 'finans.maliyet-oku')) throw yetkiYok(MASRAF_KALDIRMA_YETKISI);
  if (!(await sorgular.masrafBagiKaldir(db, bagId, kullanici.id))) throw bulunamadi('Masraf bağı bulunamadı.');
  return { tamam: true };
}

// Seçici: bağlanabilecek belgeler (bağlı ve satın almaya bağlı olanlar düşer). Tutar finans rakamıdır, yalnız maliyet okuyana gider.
export async function masrafSecenekleri(db: Db, kullanici: Kullanici, ara: string): Promise<MasrafSecenekleriCevabi> {
  const adaylar = await giderBelgesiSecenekleri(db, aramaKalibi(ara), PROJE_MASRAF_KATEGORILERI);
  const bagli = await sorgular.bagliBelgeler(db, adaylar.map((b) => b.id));
  const gorur = islemVarMi(kullanici, 'finans.maliyet-oku');
  return {
    belgeler: adaylar.filter((b) => !b.satinAlmaBagli && !bagli.has(b.id)).map((b) => ({
      id: b.id, belgeNo: b.belgeNo, belgeTarihi: b.belgeTarihi, kategori: b.kategori, aciklama: b.aciklama, tutarTl: gorur ? Number(b.tutarTl) : null,
    })),
  };
}


// 2594 b (Mimar K1): finansın genel gider önerisi, projede sayılan masraf bağı olan belgeleri buradan çeker (kablolama). Sayılmayan bağ
// (2599-a2: izinsiz kategori ya da satın almaya bağlı) projede sayılmadığı için genel gidere girebilir; burada dönmez.
export async function projedeSayilanBelgeler(db: Db, belgeIdler: readonly number[]): Promise<Set<number>> {
  const bagli = await sorgular.bagliBelgeler(db, belgeIdler);
  if (bagli.size === 0) return bagli;
  const belgeler = await giderBelgeleri(db, [...bagli]);
  return new Set([...belgeler.values()].filter((d) => !masrafSayilmaz(d, PROJE_MASRAF_KATEGORILERI)).map((d) => d.id));
}
