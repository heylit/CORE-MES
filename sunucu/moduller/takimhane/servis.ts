import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BITEN_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AcikTeslim, SeceneklerCevabi, CikisGovdesi, EmirGonderimGovdesi, EmirTakimiGovdesi, HazirlanacaklarCevabi, EmirTakimListesi, EmirTakimOzetleriCevabi, GirisCevabi, GirisGovdesi, IadeGovdesi, KategoriOzeti, KutuphaneCevabi,
  KartAcCevabi, KartAcGovdesi, OzellikGovdesi, TakimHareketi, RafGozleriCevabi, TakimhaneOzeti, TakimSatiri, TopluGirisCevabi, TopluGirisGovdesi, TasimaGovdesi,
} from '#paylasilan/sozlesme/takimhane.ts';
import { cncKurulumDurumu, takimOmruDurumlari } from '../cnc-kurulum/disari.ts';
import { aktifIstasyonlar, istasyonAdlari } from '../istasyonlar/disari.ts';
import { kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import { cncKimligiBagla, cncKimlikliMalzemeler, malzemeAra, takimKartiAc } from '../malzemeler/disari.ts';
import {
  aktifRafGozleri, alandakiTakimlar, alanTeslimOlaylari, emirAparatCikislari, istasyonTakimlari, kartHareketleri, takimAcilisi, takimCikisi, takimEsikleri, takimGozleri, takimGozTuru,
  kullanilabilirRafAdetleri, saglamTakimAdetleri, takimIadesi, takimKonumTurToplamlari, takimTasi,
  takimSayimi, takimTopluDenetle, takimTopluYaz, toplanabilirGozler, yazilmisKomut, yoldakiTakimlar, type YoldakiTakim,
} from '../stok/disari.ts';
import { acikEmir, acikEmirler, emirDurumlari, emirNolari } from '../uretim-emirleri/disari.ts';
import {
  TASIMA_KONUMU, bosDagilim, dagilimToplami, dagilimaEkle, emirTakimDurumu, gonderimKalemleri, istasyondakiAdetler, konumGrubu, konumdakiEmirler, kritikMi, ozelKalemler, stokDurumu, takimKoduMu, toplamaPlani, type ToplamaGozu,
} from './kurallar.ts';
import { acikEmirBaslangiclari, aparatKartKimlikleri, aparatKartListesi, tasinabilirYerler } from './aparat.ts';
import * as sorgular from './sorgular.ts';

const SAYFA_BOYU = 200;
const EN_COK_SAYFA = 25;

interface TakimKarti { id: number; kod: string; ad: string; kategori: string; kutuphaneKimligi: string | null; durum: TakimSatiri['kartDurumu'] }

// Takım kartları katalogdadır (tek kayıt). 3762: CNC kütüphanesine bağlı her sarf ve demirbaş kartı takımdır (taslak ve onaydakiler dahil,
// açılışı kart aktif olunca girer); kütüphaneye bağlanmamış eski kartlar stok kodu TKM ile başlayan aktif kartlardır.
async function takimKartlari(db: Db, metin: string | null): Promise<TakimKarti[]> {
  const bagli = await cncKimlikliMalzemeler(db);
  const harita = new Map<number, TakimKarti>();
  const aranan = metin === null || metin.trim() === '' ? null : metin.trim().toLocaleLowerCase('tr-TR');
  for (const [kimlik, k] of bagli) {
    if (k.onayDurumu === 'iptal') continue;
    if (aranan !== null && ![k.kod, k.ad ?? '', kimlik].some((x) => x.toLocaleLowerCase('tr-TR').includes(aranan))) continue;
    harita.set(k.malzemeId, { id: k.malzemeId, kod: k.kod, ad: k.ad ?? k.kod, kategori: 'Kütüphane', kutuphaneKimligi: kimlik, durum: k.onayDurumu });
  }
  for (let sayfa = 1; sayfa <= EN_COK_SAYFA; sayfa += 1) {
    const r = await malzemeAra(db, { metin: aranan === null ? 'TKM' : metin, turler: ['sarf', 'demirbas'], yalnizAktif: true, sayfa, sayfaBoyu: SAYFA_BOYU });
    for (const m of r.satirlar) {
      const var0 = harita.get(m.id);
      const kategori = m.kategoriAdi ?? m.kategori ?? 'Kategorisiz';
      if (var0 !== undefined) var0.kategori = kategori;
      else if (takimKoduMu(m.kod)) harita.set(m.id, { id: m.id, kod: m.kod, ad: m.ad ?? m.kod, kategori, kutuphaneKimligi: null, durum: 'aktif' });
    }
    if (sayfa * SAYFA_BOYU >= (r.toplam ?? 0)) break;
  }
  return [...harita.values()];
}

const tamSayi = (m: string): number => Math.trunc(Number(m));

export async function takimlar(db: Db, metin: string | null): Promise<TakimSatiri[]> {
  const kartlar = await takimKartlari(db, metin);
  const idler = kartlar.map((k) => k.id);
  const ozellikler = await sorgular.ozellikler(db, idler);
  const toplamlar = await takimKonumTurToplamlari(db, idler);
  const esikler = await takimEsikleri(db, idler);
  // Ömür CNC'nin tezgâh yüklerindendir; kalem kimliği bağın kimliğiyle eşlenir (canlı takım öneki CNC'de olduğu gibi atılır).
  const omur = new Map<string, number>();
  for (const d of await takimOmruDurumlari(db, (await aktifIstasyonlar(db)).map((i) => i.id))) {
    if (d.kalanPay === null) continue;
    const anahtar = d.takimKimligi.replace(/^lv_/, '');
    omur.set(anahtar, Math.min(omur.get(anahtar) ?? 100, Math.round(d.kalanPay * 100)));
  }
  const kullanilabilir = new Map<number, number>();
  for (const g of await toplanabilirGozler(db, idler)) kullanilabilir.set(g.malzemeId, (kullanilabilir.get(g.malzemeId) ?? 0) + tamSayi(g.miktar));
  const saglam = new Map((await saglamTakimAdetleri(db, idler)).map((x) => [x.malzemeId, tamSayi(x.miktar)]));
  const tasinabilir = await tasinabilirYerler(db, idler);
  const gozler = new Map<number, TakimSatiri['gozler']>();
  for (const g of await takimGozleri(db, idler)) gozler.set(g.malzemeId, [...(gozler.get(g.malzemeId) ?? []), { konumKimligi: g.konumId, kod: g.kod, adet: tamSayi(g.miktar) }]);
  const ozellikHaritasi = new Map(ozellikler.map((o) => [o.kartNo, o]));
  const esikHaritasi = new Map(esikler.map((e) => [e.malzemeId, e]));
  const dagilimlar = new Map<number, ReturnType<typeof bosDagilim>>();
  for (const t of toplamlar) {
    const grup = konumGrubu(t.tur);
    if (grup === null) continue;
    const d = dagilimlar.get(t.malzemeId) ?? bosDagilim();
    dagilimaEkle(d, grup, tamSayi(t.miktar));
    dagilimlar.set(t.malzemeId, d);
  }
  return kartlar.map((k): TakimSatiri => {
    const o = ozellikHaritasi.get(k.id);
    const e = esikHaritasi.get(k.id);
    const konumlar = dagilimlar.get(k.id) ?? bosDagilim();
    return {
      kartKimlik: k.id, kod: k.kod, ad: k.ad, kategori: k.kategori,
      sinif: (o?.sinif ?? 'diger') as TakimSatiri['sinif'], capMm: o?.capMm ?? null, kesiciSayisi: o?.kesiciSayisi ?? null, isoKodu: o?.isoKodu ?? null,
      malzemeGruplari: (o?.malzemeGruplari ?? []) as TakimSatiri['malzemeGruplari'], yenidenBilenir: o?.yenidenBilenir ?? false,
      izleme: (o?.izleme ?? 'adet') as TakimSatiri['izleme'], rafKodu: e?.rafKodu ?? null, konumlar, toplam: dagilimToplami(konumlar),
      kullanilabilir: kullanilabilir.get(k.id) ?? 0, saglam: saglam.get(k.id) ?? 0, tasinabilir: tasinabilir.get(k.id) ?? [],
      kritikSeviye: e?.kritikSeviye == null ? null : tamSayi(e.kritikSeviye),
      kutuphaneKimligi: k.kutuphaneKimligi, kartDurumu: k.durum, gozler: gozler.get(k.id) ?? [],
      omurYuzde: k.kutuphaneKimligi === null ? null : omur.get(k.kutuphaneKimligi) ?? null,
    };
  });
}

interface OnerilecekTakim {
  kod: string; ad: string; sinif: 'matkap' | 'freze'; capMm: number; kesiciSayisi: number | null; malzemeGruplari: string[]; yenidenBilenir: boolean; raf: number;
}
// Proses'in takım önerisi (4409): aktif matkap ve freze kartları. Sınıfı ya da çapı yazılmamış kart önerilemez, sayısı döner.
export async function onerilecekTakimlar(db: Db): Promise<{ takimlar: OnerilecekTakim[]; olcusuz: number }> {
  const kartlar = (await takimKartlari(db, null)).filter((k) => k.durum === 'aktif');
  const ozellikler = new Map((await sorgular.ozellikler(db, kartlar.map((k) => k.id))).map((o) => [o.kartNo, o]));
  const secilen: (Omit<OnerilecekTakim, 'raf'> & { id: number })[] = [];
  let olcusuz = 0;
  for (const k of kartlar) {
    const o = ozellikler.get(k.id);
    if (o !== undefined && o.sinif !== 'matkap' && o.sinif !== 'freze') continue;
    if (o === undefined || o.capMm === null) { olcusuz += 1; continue; }
    secilen.push({
      id: k.id, kod: k.kod, ad: k.ad, sinif: o.sinif as OnerilecekTakim['sinif'], capMm: Number(o.capMm), kesiciSayisi: o.kesiciSayisi,
      malzemeGruplari: o.malzemeGruplari, yenidenBilenir: o.yenidenBilenir,
    });
  }
  const raf = new Map((await kullanilabilirRafAdetleri(db, secilen.map((s) => s.id))).map((r) => [r.malzemeId, tamSayi(r.miktar)]));
  return { takimlar: secilen.map(({ id, ...t }) => ({ ...t, raf: raf.get(id) ?? 0 })), olcusuz };
}

export async function ozet(db: Db): Promise<TakimhaneOzeti> {
  const liste = await takimlar(db, null);
  const konumlar = bosDagilim();
  const kategoriler = new Map<string, KategoriOzeti>();
  let adet = 0; let kritik = 0; let sifir = 0; let esiksiz = 0;
  for (const t of liste) {
    adet += t.toplam;
    for (const g of ['raf', 'tezgah', 'kisi', 'bekler', 'bileme', 'ara'] as const) if (t.konumlar[g] !== null) dagilimaEkle(konumlar, g, t.konumlar[g]);
    const durum = stokDurumu(t);
    if (durum === 'sifir') sifir += 1;
    if (durum === 'esiksiz') esiksiz += 1;
    if (kritikMi(t)) kritik += 1;
    const k = kategoriler.get(t.kategori) ?? { kategori: t.kategori, kalem: 0, adet: 0, kritik: 0 };
    k.kalem += 1; k.adet += t.toplam; if (kritikMi(t)) k.kritik += 1;
    kategoriler.set(t.kategori, k);
  }
  // Bekleyen iade = kişilerin elinde duran takım adedi (zimmet); tezgâhtaki takım kullanımdadır, iade beklemez.
  return { kalem: liste.length, adet, kritik, sifir, esiksiz, konumlar, bekleyenIade: konumlar.kisi ?? 0, kategoriler: [...kategoriler.values()].sort((a, b) => a.kategori.localeCompare(b.kategori, 'tr')) };
}

export async function teslimdekiler(db: Db): Promise<AcikTeslim[]> {
  const kartlar = await takimKartlari(db, null);
  // Aparat da teslimdedir (3651): kartı Malzemeler'den, adı kodu kendi kümesinden gelir.
  const aparatlar = await aparatKartListesi(db);
  const harita = new Map([...kartlar, ...aparatlar].map((k) => [k.id, k]));
  const satirlar = await alandakiTakimlar(db, [...harita.keys()]);
  const kisiler = await kisiAdlari(db, satirlar.flatMap((s) => (s.kisiId === null ? [] : [s.kisiId])));
  const istasyonlar = await istasyonAdlari(db, satirlar.flatMap((s) => (s.istasyonId === null ? [] : [s.istasyonId])));
  // Emre bağlı çıkış: konumdaki adet teslim sırasıyla emirlere eşlenir (kurallar.konumdakiEmirler); iade edilen emir satırdan düşer.
  const olaylar = new Map<string, { emirId: number | null; adet: number }[]>();
  for (const o of await alanTeslimOlaylari(db, [...new Set(satirlar.map((s) => s.malzemeId))])) {
    const anahtar = `${String(o.malzemeId)}:${String(o.konumId)}`;
    olaylar.set(anahtar, [...olaylar.get(anahtar) ?? [], { emirId: o.emirId, adet: tamSayi(o.adet) }]);
  }
  const satirEmirleri = new Map(satirlar.map((s) => {
    const anahtar = `${String(s.malzemeId)}:${String(s.konumId)}`;
    return [anahtar, konumdakiEmirler(olaylar.get(anahtar) ?? [], tamSayi(s.miktar))] as const;
  }));
  const emirIdleri = [...new Set([...satirEmirleri.values()].flat())];
  const nolar = await emirNolari(db, emirIdleri);
  const durumlar = await emirDurumlari(db, emirIdleri);
  const biten: readonly string[] = BITEN_EMIR_DURUMLARI;
  const emir = (id: number): AcikTeslim['emirler'][number] => {
    const durum = durumlar.get(id);
    return { id, no: nolar.get(id) ?? `#${String(id)}`, kapandi: durum !== undefined && biten.includes(durum) };
  };
  return satirlar.flatMap((s): AcikTeslim[] => {
    const kart = harita.get(s.malzemeId);
    if (kart === undefined) return [];
    const kisi = s.konumTur === 'kisi';
    const alan = (kisi ? kisiler.get(s.kisiId ?? -1) : istasyonlar.get(s.istasyonId ?? -1)) ?? s.konumAd ?? '—';
    return [{ konumKimligi: s.konumId, kartKimlik: kart.id, kod: kart.kod, ad: kart.ad, adet: tamSayi(s.miktar), alan, alanTuru: kisi ? 'kisi' : 'istasyon', verildi: s.gelis,
      emirler: (satirEmirleri.get(`${String(s.malzemeId)}:${String(s.konumId)}`) ?? []).map(emir),
    }];
  });
}

// Takım kümesi aparatı da kapsar (3651): çıkış ve iade ikisi için de aynı uçlardandır.
async function kartiDenetle(db: Db, kartKimlik: number): Promise<void> {
  if ((await takimKartlari(db, null)).some((k) => k.id === kartKimlik)) return;
  if (!(await aparatKartKimlikleri(db)).has(kartKimlik)) throw bulunamadi('Takım ya da aparat kartı bulunamadı.');
}

// 4090 Geçmiş: takım ya da aparat kartının son hareketleri (Stok tek defterinden).
export async function gecmis(db: Db, kartKimlik: number): Promise<TakimHareketi[]> {
  await kartiDenetle(db, kartKimlik);
  return (await kartHareketleri(db, kartKimlik, 30)).map((h) => ({
    id: h.id, zaman: h.zaman, tur: h.tur, adet: tamSayi(h.miktar), emirNo: h.emirNo, kisiAd: h.kisiAd, geriAlindi: h.geriAlindi, iade: h.iade, kaynak: h.kaynak, hedef: h.hedef,
  }));
}

export async function cikis(db: Db, k: Kullanici, g: CikisGovdesi): Promise<TeslimCevabi> {
  await kartiDenetle(db, g.kartKimlik);
  return takimCikisi(db, k, {
    malzemeId: g.kartKimlik, adet: g.adet, kisiId: g.kisiId, istasyonId: g.istasyonId, uretimEmriId: g.uretimEmriId, kaynakKimligi: `tkm:cikis:${g.istekKimligi}`.slice(0, 120),
    kaynakKonumId: g.konumKimligi,
  });
}

export async function iade(db: Db, k: Kullanici, g: IadeGovdesi): Promise<TeslimCevabi> {
  await kartiDenetle(db, g.kartKimlik);
  const kaynakKimligi = `tkm:iade:${g.istekKimligi}`.slice(0, 120);
  // Tekrar gelen istek eldeki adetten önce tanınır: ilk kayıt adedi zaten taşımıştır.
  const onceki = await yazilmisKomut(db, k, kaynakKimligi);
  if (onceki !== null) return onceki;
  const eldeki = (await alandakiTakimlar(db, [g.kartKimlik])).find((s) => s.konumId === g.konumKimligi);
  if (eldeki === undefined) throw dogrulama('Bu konumda iade edilecek bu takım yok.', 'konumKimligi');
  if (g.adet > tamSayi(eldeki.miktar)) throw dogrulama(`Konumda yalnız ${String(tamSayi(eldeki.miktar))} adet var.`, 'adet');
  // Aparat çıkışı emre bağlıdır: iade, o konumda aparatı duran en eski emre yazılır ki emrin "dışarıda" adedi düşsün (kart 3651).
  const emir = (await emirAparatCikislari(db, [g.kartKimlik])).filter((r) => r.konumId === g.konumKimligi && r.emirId !== null && tamSayi(r.disarida) > 0)
    .sort((a, b) => a.emirId! - b.emirId!)[0];
  return takimIadesi(db, k, {
    malzemeId: g.kartKimlik, konumId: g.konumKimligi, adet: g.adet, durum: g.durum, neden: g.neden, sonuc: g.sonuc, kaynakKimligi,
    uretimEmriId: emir?.emirId ?? null,
  });
}

// Bileme bekleyen, bilemedeki ve hurdaya ayrılan takımın taşınması (4968); yanlış seçim ters yöne taşımayla düzelir.
export async function tasi(db: Db, k: Kullanici, g: TasimaGovdesi): Promise<TeslimCevabi> {
  await kartiDenetle(db, g.kartKimlik);
  return takimTasi(db, k, {
    malzemeId: g.kartKimlik, konumId: g.konumKimligi, adet: g.adet, hedef: TASIMA_KONUMU[g.hedef], hedefKonumId: g.hedefKonumKimligi, kaynakKimligi: `tkm:tasi:${g.istekKimligi}`.slice(0, 100),
  });
}

export async function ozellikYaz(db: Db, kartKimlik: number, g: OzellikGovdesi): Promise<{ tamam: true }> {
  await kartiDenetle(db, kartKimlik);
  await sorgular.ozellikYaz(db, { kartNo: kartKimlik, sinif: g.sinif, capMm: g.capMm, kesiciSayisi: g.kesiciSayisi, isoKodu: g.isoKodu, malzemeGruplari: g.malzemeGruplari, yenidenBilenir: g.yenidenBilenir, izleme: g.izleme });
  return { tamam: true };
}

const TOPLANACAK_YOK = 'Raftan alınacak takım yok; takımların hepsi emrin tezgâhında ya da oraya yolda.';

// Liste ve toplama planı birlikte hesaplanır: ekrandaki göz ile gönderimin çıktığı göz aynı kuraldan gelir. Her emir rafın bütününe
// bakar; aynı takımı bekleyen iki emirden hangisinin önce hazırlanacağına kişi karar verir.
async function emirPlanlari(db: Db, emirler: readonly { id: number; istasyon: { id: number } }[]) {
  const emirIdler = emirler.map((e) => e.id);
  const kayitlar = await sorgular.emirTakimlari(db, emirIdler);
  const kartlar = kayitlar.length === 0 ? new Map<number, TakimKarti>() : new Map((await takimKartlari(db, null)).map((k) => [k.id, k]));
  const idler = [...new Set(kayitlar.map((s) => s.kartNo))].filter((id) => kartlar.has(id));
  const gozler = new Map<number, ToplamaGozu[]>();
  for (const g of await toplanabilirGozler(db, idler)) {
    const l = gozler.get(g.malzemeId) ?? [];
    l.push({ konumId: g.konumId, kod: g.kod, adet: tamSayi(g.miktar) });
    gozler.set(g.malzemeId, l);
  }
  const duran = (await istasyonTakimlari(db, idler)).map((x) => ({ ...x, adet: tamSayi(x.miktar) }));
  const yolda = (await yoldakiTakimlar(db, idler)).map((x) => ({ ...x, adet: tamSayi(x.miktar) }));
  const hazirliklar = new Map((await sorgular.hazirliklar(db, emirIdler)).map((h) => [h.emirId, h]));
  return new Map(emirler.map((emir) => {
    const satirlar = kayitlar.flatMap((s) => {
      const kart = s.emirId === emir.id ? kartlar.get(s.kartNo) : undefined;
      return kart === undefined ? [] : [{ kartNo: s.kartNo, cep: s.cep, kod: kart.kod, ad: kart.ad, adet: s.adet }];
    });
    // Yalnız emrin kendi istasyonu sayılır: başka tezgâhtaki takım bu emre hazır değildir.
    const plan = toplamaPlani(satirlar, gozler, istasyondakiAdetler(duran, yolda, emir.istasyon.id, emir.id));
    return [emir.id, { satirlar: satirlar.map((s, i) => ({ ...s, toplama: plan[i]! })), hazirlik: hazirliklar.get(emir.id) ?? null, yolda }] as const;
  }));
}
async function emirPlani(db: Db, emirId: number) {
  const emir = await acikEmir(db, emirId);
  if (emir === null) throw bulunamadi('Emir bulunamadı ya da açık değil.');
  return { emir, ...(await emirPlanlari(db, [emir])).get(emirId)! };
}

// Eksik takımın nerede olduğu: başka istasyonda ya da kişide duran, başka yere ya da başka emir için yolda olan adet.
async function baskaYerdekiler(
  db: Db, kartNolari: readonly number[], emir: { id: number; istasyon: { id: number } }, yolda: readonly (YoldakiTakim & { adet: number })[],
): Promise<Map<number, { yer: string; adet: number }[]>> {
  const kartlar = new Set(kartNolari);
  const yoldakiler = yolda.filter((y) => kartlar.has(y.malzemeId));
  const duranlar = (await alandakiTakimlar(db, [...kartlar])).filter((s) => s.istasyonId !== emir.istasyon.id)
    .map((s) => ({ ...s, adet: tamSayi(s.miktar) - yoldakiler.filter((y) => y.malzemeId === s.malzemeId && y.kaynakKonumId === s.konumId).reduce((t, y) => t + y.adet, 0) }))
    .filter((s) => s.adet > 0);
  const gidenler = yoldakiler.filter((y) => (y.hedefTur === 'istasyon' || y.hedefTur === 'kisi')
    && !(y.hedefIstasyonId === emir.istasyon.id && (y.emirId === null || y.emirId === emir.id)));
  const kisiler = await kisiAdlari(db, [...duranlar.map((s) => s.kisiId), ...gidenler.map((y) => y.hedefKisiId)].filter((x) => x !== null));
  const istasyonlar = await istasyonAdlari(db, [...duranlar.map((s) => s.istasyonId), ...gidenler.map((y) => y.hedefIstasyonId)].filter((x) => x !== null));
  const ad = (kisiId: number | null, istasyonId: number | null, konumAd: string | null): string =>
    (kisiId !== null ? kisiler.get(kisiId) : istasyonlar.get(istasyonId ?? -1)) ?? konumAd ?? '—';
  const sonuc = new Map<number, { yer: string; adet: number }[]>();
  const ekle = (kart: number, yer: string, adet: number): void => {
    const l = sonuc.get(kart) ?? [];
    const v = l.find((x) => x.yer === yer);
    if (v === undefined) l.push({ yer, adet }); else v.adet += adet;
    sonuc.set(kart, l);
  };
  for (const s of duranlar) ekle(s.malzemeId, ad(s.kisiId, s.istasyonId, s.konumAd), s.adet);
  for (const y of gidenler) {
    ekle(y.malzemeId, `${ad(y.hedefKisiId, y.hedefIstasyonId, y.hedefAd)} (${y.hedefIstasyonId === emir.istasyon.id ? 'başka emir için yolda' : 'yolda'})`, y.adet);
  }
  return sonuc;
}

export async function emirTakimListesi(db: Db, emirId: number): Promise<EmirTakimListesi> {
  const { emir, satirlar, hazirlik, yolda } = await emirPlani(db, emirId);
  const adlar = hazirlik === null ? new Map<number, string>()
    : await kisiAdlari(db, [hazirlik.hazirlayanKisiId, ...(hazirlik.teslimEdenKisiId === null ? [] : [hazirlik.teslimEdenKisiId])]);
  const baska = await baskaYerdekiler(db, satirlar.filter((s) => s.toplama.eksik > 0).map((s) => s.kartNo), emir, yolda);
  return {
    emirNo: emir.emirNo, parca: emir.parcaAd, istasyon: emir.istasyon.ad,
    hazir: satirlar.length > 0 && satirlar.every((s) => s.toplama.eksik === 0),
    satirlar: satirlar.map((s) => ({
      cep: s.cep, kod: s.kod, ad: s.ad, adet: s.adet, durum: s.toplama.durum, eksik: s.toplama.eksik,
      gozler: s.toplama.gozler.map((g) => ({ kod: g.kod, adet: g.adet })), baskaYerde: s.toplama.eksik > 0 ? baska.get(s.kartNo) ?? [] : [],
    })),
    hazirlik: hazirlik === null ? null : {
      hazirlayan: adlar.get(hazirlik.hazirlayanKisiId) ?? null, hazirlandi: hazirlik.hazirlandi,
      teslimEden: hazirlik.teslimEdenKisiId === null ? null : adlar.get(hazirlik.teslimEdenKisiId) ?? null, teslimEdildi: hazirlik.teslimEdildi, surum: hazirlik.surum,
    },
  };
}

// 4090-5 Hazırla: set raftan toplandı. Eksik takımlı ya da boş liste hazırlanmaz; ikinci işaret çakışmadır (önce işaretleyen kalır).
// Gönderilmiş set sonradan eksildiyse (çıkış iptal edildi, takım değişti) kalanı yeniden hazırlanır; yoksa emir takımsız kalırdı.
export async function hazirla(db: Db, k: Kullanici, emirId: number): Promise<EmirTakimListesi> {
  await sorgular.hazirligiKilitle(db, emirId);
  const { satirlar } = await emirPlani(db, emirId);
  if (satirlar.length === 0) throw dogrulama('Emrin takım listesi boş; önce liste girilir.');
  if (satirlar.some((s) => s.toplama.eksik > 0)) throw dogrulama('Eksik takım var; set tamamlanmadan hazırlandı denmez.');
  if (satirlar.every((s) => s.toplama.gozler.length === 0)) throw dogrulama(TOPLANACAK_YOK);
  if ((await sorgular.hazirlikAc(db, emirId, k.id)).length === 0) throw cakisma('Bu emrin takımları zaten hazırlandı.');
  return emirTakimListesi(db, emirId);
}

// Hazırlanan set tek tuşla emrin tezgâhına gider: her kart ve göz için Takımhane çıkışı (emre bağlı); tezgâh alınca stok yürür.
export async function tezgahaGonder(db: Db, k: Kullanici, emirId: number, g: EmirGonderimGovdesi): Promise<EmirTakimListesi> {
  const { emir, satirlar, hazirlik } = await emirPlani(db, emirId);
  if (hazirlik === null) throw dogrulama('Önce takımlar hazırlanır.');
  if (hazirlik.teslimEdildi !== null) throw cakisma('Bu emrin takımları tezgâha zaten gönderildi.');
  if (hazirlik.surum !== g.surum) throw eskiSurum();
  if (satirlar.some((s) => s.toplama.eksik > 0)) throw dogrulama('Hazırlıktan sonra raftaki adet düştü; eksik takım var.');
  const kalemler = gonderimKalemleri(satirlar.map((s) => ({ kartNo: s.kartNo, gozler: s.toplama.gozler })));
  if (kalemler.length === 0) throw dogrulama(TOPLANACAK_YOK);
  for (const [i, c] of kalemler.entries()) {
    await takimCikisi(db, k, {
      malzemeId: c.kartNo, adet: c.adet, kisiId: null, istasyonId: emir.istasyon.id, uretimEmriId: emirId, kaynakKonumId: c.konumId,
      kaynakKimligi: `tkm:hazir:${g.istekKimligi}:${String(i)}`.slice(0, 120),
    });
  }
  if ((await sorgular.hazirlikGonderildi(db, emirId, k.id, g.surum)).length === 0) throw eskiSurum();
  return emirTakimListesi(db, emirId);
}

// Envanter satırındaki Hazırla: kart, açık bir emir için raftan toplanacak mı.
export async function hazirlanacaklar(db: Db): Promise<HazirlanacaklarCevabi> {
  const listeli = new Set(await sorgular.listeliEmirler(db));
  if (listeli.size === 0) return { emirler: [] };
  const emirler = (await acikEmirler(db)).filter((e) => listeli.has(e.id)).sort((a, b) => a.id - b.id);
  const planlar = await emirPlanlari(db, emirler);
  return {
    emirler: emirler.flatMap((e) => {
      const kartlar = [...new Set(planlar.get(e.id)!.satirlar.flatMap((s) => (s.toplama.gozler.length > 0 ? [s.kartNo] : [])))].sort((a, b) => a - b);
      return kartlar.length === 0 ? [] : [{ id: e.id, emirNo: e.emirNo, kartlar }];
    }),
  };
}

// Emir takımları sayfasının listesi: planda önce başlayan üstte, plana girmemiş emirler sonda.
export async function emirTakimOzetleri(db: Db): Promise<EmirTakimOzetleriCevabi> {
  const { emirler, baslangiclar } = await acikEmirBaslangiclari(db);
  const planlar = await emirPlanlari(db, emirler);
  const an = (id: number): number => { const b = baslangiclar.get(id); return b === undefined ? Infinity : Date.parse(b); };
  return {
    emirler: [...emirler].sort((a, b) => (an(a.id) === an(b.id) ? a.id - b.id : an(a.id) - an(b.id))).map((e) => {
      const p = planlar.get(e.id)!;
      return {
        id: e.id, emirNo: e.emirNo, parca: e.parcaAd, istasyon: e.istasyon.ad, baslangic: baslangiclar.get(e.id) ?? null, takim: p.satirlar.length,
        durum: emirTakimDurumu(p.satirlar.map((s) => s.toplama), p.hazirlik !== null && p.hazirlik.teslimEdildi === null),
        eksikCepler: p.satirlar.filter((s) => s.toplama.eksik > 0).map((s) => s.cep),
      };
    }),
  };
}

export async function emirTakimListesiYaz(db: Db, emirId: number, g: EmirTakimiGovdesi): Promise<EmirTakimListesi> {
  if ((await acikEmir(db, emirId)) === null) throw bulunamadi('Emir bulunamadı ya da açık değil.');
  const anahtarlar = new Set<string>();
  const kartlar = new Set((await takimKartlari(db, null)).map((k) => k.id));
  for (const s of g.satirlar) {
    if (!kartlar.has(s.kartKimlik)) throw dogrulama('Listedeki kart bir takım kartı değil.', 'satirlar');
    const a = `${s.cep.toLocaleUpperCase('tr-TR')}|${String(s.kartKimlik)}`;
    if (anahtarlar.has(a)) throw dogrulama('Aynı cepte aynı takım iki kez yazılmaz.', 'satirlar');
    anahtarlar.add(a);
  }
  await sorgular.emirTakimlariniSil(db, emirId);
  await sorgular.gonderilmemisHazirligiSil(db, emirId);
  for (const s of g.satirlar) await sorgular.emirTakimiEkle(db, emirId, { cep: s.cep.trim(), kartNo: s.kartKimlik, adet: s.adet });
  return emirTakimListesi(db, emirId);
}

export async function secenekler(db: Db): Promise<SeceneklerCevabi> {
  const kisiler = await kisiSecenekleri(db);
  const istasyonlar = await aktifIstasyonlar(db);
  const emirler = await acikEmirler(db);
  return {
    kisiler: kisiler.map((k) => ({ id: k.id, ad: k.ad })),
    istasyonlar: istasyonlar.map((i) => ({ id: i.id, ad: i.ad })),
    emirler: emirler.map((e) => ({ id: e.id, emirNo: e.emirNo, parca: e.parcaAd })),
  };
}

// ---- 3762: tek kütüphane, raf gözü, açılış ve kör sayım ---------------------------------------------------------------------------

// CNC kütüphanesinin atölyede eklenen kalemleri; hazır katalog istemcidedir (CNC kurulumla aynı kaynak).
export async function kutuphane(db: Db): Promise<KutuphaneCevabi> {
  return { ozelKalemler: ozelKalemler((await cncKurulumDurumu(db))?.deger ?? null) };
}

// Göz seçici: aktif raf gözleri; kart verilirse gözde o takımın olup olmadığı (boş: açılış, dolu: sayım). Adet dönmez: sayım kördür.
export async function rafGozleri(db: Db, metin: string | null, kartKimlik: number | null): Promise<RafGozleriCevabi> {
  const gozler = await aktifRafGozleri(db, metin === '' ? null : metin);
  const dolu = kartKimlik === null ? new Set<number>() : new Set((await takimGozleri(db, [kartKimlik])).map((g) => g.konumId));
  return { gozler: gozler.map((g) => ({ konumKimligi: g.konumId, kod: g.kod, ad: g.ad, dolu: dolu.has(g.konumId) })) };
}

async function aktifTakimKarti(db: Db, kartKimlik: number): Promise<void> {
  const kart = (await takimKartlari(db, null)).find((k) => k.id === kartKimlik);
  if (kart === undefined) throw bulunamadi('Takım kartı bulunamadı.');
  if (kart.durum !== 'aktif') throw dogrulama('Kart henüz aktif değil; kart onaylanınca giriş yapılır.', 'kartKimlik');
}

// Boş gözde açılış (stok.giris), dolu gözde kör sayım (stok.sayim). Tür sunucuda gözden belirlenir; çağıranın yetkisi türe göre denetlenir.
export async function giris(db: Db, k: Kullanici, g: GirisGovdesi): Promise<GirisCevabi> {
  await aktifTakimKarti(db, g.kartKimlik);
  const tur = await takimGozTuru(db, g.kartKimlik, g.konumKimligi);
  if (tur === 'acilis') {
    if (!islemVarMi(k, 'stok.giris')) throw yetkiYok('Açılış girişi için stok giriş yetkisi gerekir.');
    if (g.adet <= 0) throw dogrulama('Açılışta adet sıfırdan büyük olur.', 'adet');
    return { tur, belgeNo: (await takimAcilisi(db, k, { malzemeId: g.kartKimlik, konumId: g.konumKimligi, adet: g.adet, istekKimligi: g.istekKimligi })).belgeNo, onayaGiden: 0 };
  }
  if (!islemVarMi(k, 'stok.sayim')) throw yetkiYok('Sayım için stok sayım yetkisi gerekir.');
  const r = await takimSayimi(db, k, { malzemeId: g.kartKimlik, konumId: g.konumKimligi, adet: g.adet });
  return { tur, belgeNo: null, onayaGiden: r.onayaGiden };
}

async function topluKartlar(db: Db, g: Pick<TopluGirisGovdesi, 'satirlar'>): Promise<Map<number, TakimKarti>> {
  const kartlar = new Map((await takimKartlari(db, null)).map((k) => [k.id, k]));
  for (const s of g.satirlar) {
    const kart = kartlar.get(s.kartKimlik);
    if (kart === undefined) throw dogrulama(`Satır ${String(s.sira)}: takım kartı bulunamadı.`, 'satirlar');
  }
  return kartlar;
}
const pasifHatasi = (kartlar: Map<number, TakimKarti>, kartKimlik: number): string | null =>
  kartlar.get(kartKimlik)?.durum === 'aktif' ? null : 'Kart henüz aktif değil.';

export async function topluDenetle(db: Db, g: Pick<TopluGirisGovdesi, 'satirlar'>): Promise<TopluGirisCevabi> {
  const kartlar = await topluKartlar(db, g);
  const r = await takimTopluDenetle(db, g.satirlar.map((s) => ({ sira: s.sira, malzemeId: s.kartKimlik, gozKodu: s.gozKodu, adet: s.adet })));
  return { satirlar: r.map((x, i) => ({ sira: x.sira, tur: x.tur, hata: pasifHatasi(kartlar, g.satirlar[i]!.kartKimlik) ?? x.hata })), yazildi: false, belgeNo: null, sayim: 0, onayaGiden: 0 };
}

export async function topluYaz(db: Db, k: Kullanici, g: TopluGirisGovdesi): Promise<TopluGirisCevabi> {
  const on = await topluDenetle(db, g);
  if (on.satirlar.some((s) => s.hata !== null)) return on;
  if (on.satirlar.some((s) => s.tur === 'sayim') && !islemVarMi(k, 'stok.sayim')) throw yetkiYok('Dolu gözlü satırlar sayımdır; stok sayım yetkisi gerekir.');
  const r = await takimTopluYaz(db, k, { satirlar: g.satirlar.map((s) => ({ sira: s.sira, malzemeId: s.kartKimlik, gozKodu: s.gozKodu, adet: s.adet })), dosyaOzeti: g.dosyaOzeti, dosyaAdi: g.dosyaAdi });
  return { satirlar: r.sonuc.map((x) => ({ sira: x.sira, tur: x.tur, hata: x.hata })), yazildi: r.sonuc.every((x) => x.hata === null), belgeNo: r.belgeNo, sayim: r.sayim, onayaGiden: r.onayaGiden };
}

// Eski TKM kartını bir kütüphane kalemine bağlar. Bağ kart verisidir: CNC kurulumdaki gibi Malzemeler yazma yetkisi ister.
export async function kutuphaneyeBagla(db: Db, k: Kullanici, kartKimlik: number, kimlik: string): Promise<{ tamam: true }> {
  if (!islemVarMi(k, 'malzemeler.yaz')) throw yetkiYok('Kartı kütüphaneye bağlamak Malzemeler yazma yetkisi ister.');
  // Denetim ile yazım arasında başka bir bağ girmesin: iki kişi aynı kalemi iki karta bağlayamaz.
  await islemKilidiAl(db, 'takimhane.kutuphane-bagi');
  const kart = (await takimKartlari(db, null)).find((x) => x.id === kartKimlik);
  if (kart === undefined) throw bulunamadi('Takım kartı bulunamadı.');
  if (kart.kutuphaneKimligi !== null) throw dogrulama('Kart zaten bir kütüphane kalemine bağlı.', 'kimlik');
  if ((await cncKimlikliMalzemeler(db, [kimlik])).has(kimlik)) throw dogrulama('Bu kütüphane kalemi başka bir karta bağlı.', 'kimlik');
  await cncKimligiBagla(db, kartKimlik, kimlik);
  return { tamam: true };
}

// 3762 (fark 1 a): kartı olmayan kütüphane kalemine kesici takım kartı açar. Bağ kilidi altında: aynı kaleme iki kart açılmaz.
export async function kartAc(db: Db, k: Kullanici, g: KartAcGovdesi): Promise<KartAcCevabi> {
  if (!islemVarMi(k, 'malzemeler.yaz')) throw yetkiYok('Kart açmak Malzemeler yazma yetkisi ister.');
  await islemKilidiAl(db, 'takimhane.kutuphane-bagi');
  const r = await takimKartiAc(db, k, { ad: g.ad, takimTuru: g.takimTuru, isoKodu: g.isoKodu === '' ? null : g.isoKodu, capMm: g.capMm, kutuphaneKimligi: g.kimlik });
  return { kartKimlik: r.malzemeId, stokKodu: r.stokKodu, onayDurumu: r.onayDurumu };
}
