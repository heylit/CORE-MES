import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ALAN_SECIMLERI, VARSAYILAN_CEVRIMDE_PARCA, VARSAYILAN_DURUS_ESIGI_DK } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { AlanSecimleri, AlarmKaynagi, DenemePenceresi, SayacUyarisi } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { TezgahDurusCevabi, TezgahEslemeCevabi, TezgahGecisCevabi, TezgahOeeCevabi, TezgahSayimCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { makineler as coreMakineleri } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeNoKoddan } from '../malzemeler/disari.ts';
import { makineOeeleri } from '../oee/disari.ts';
import { smartesMakineDegerleri } from '../smartes/disari.ts';
import { makineIsAraliklari, makineSayimAnlari } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri } from '../vardiya/disari.ts';
import {
  artislar, bolum, durumCizgisi, kaynakDegisimleri, sayacUyarilari, duruslar, enSikAlarmlar, gecisOlcutleri, gercekCevrim, hazirMi, hizDusurme, isEmriAninda, isSayimlari, kes, programKullanimi,
  standartSupheliMi, sure,
} from './deneme-kurallar.ts';
import type { AlarmOlayi, Aralik, Artis, CizgiParcasi, IsAraligi, IsSayimi, ProgramSurumu, SayimAni } from './deneme-kurallar.ts';
import { pencereAraligi } from './deneme-kurallar.ts';
import { cokluSayacMi, eslemeOnerisi, otomatikOge, SECIMSIZ } from './kurallar.ts';
import type { TezgahOgesi } from './kurallar.ts';
import { lsv2ListesiOku, sayacDegisiminiIsle, sayacliOzet } from './servis.ts';
import * as s from './sorgular.ts';
import { sayilmayanProgramlar } from './sayilmayan.ts';

// Deneme sayfası (kart 3811): yalnız kendi tablolarına yazar (eşleme ve deneme ayarları); başka modülleri disari.ts ile okur.

export async function esleme(db: Db): Promise<TezgahEslemeCevabi> {
  const makineler = (await coreMakineleri(db, { pasiflerDahil: false })).map((m) => ({ id: m.id, kod: m.kod, ad: m.ad }));
  const eslemeler = new Map((await s.eslemeleriGetir(db)).map((e) => [e.cihazAdi, e]));
  const lsv2 = new Set((await lsv2ListesiOku(db)).map((m) => m.cihazAdi.toLowerCase()));
  const adlar = await kisiAdlari(db, [...new Set([...eslemeler.values()].map((e) => e.degistirenKisiId))]);
  const cihazlar = [...new Set([...(await s.okumalar(db)).map((o) => o.cihazAdi), ...eslemeler.keys()])].sort((a, b) => a.localeCompare(b, 'tr'));
  const adaylar = await s.sayacAdaylariGetir(db);
  const sonOgeler = new Map((await s.sonOgeler(db)).map((o) => [o.cihazAdi, o.ogeler.filter((x) => x.kosul === null && x.kimlik !== null)]));
  return {
    makineler,
    cihazlar: cihazlar.map((cihazAdi) => {
      const e = eslemeler.get(cihazAdi);
      return {
        cihazAdi,
        kaynak: lsv2.has(cihazAdi.toLowerCase()) ? 'lsv2' as const : 'mtconnect' as const,
        makineId: e?.makineId ?? null,
        oneriMakineId: eslemeOnerisi(cihazAdi, makineler),
        cevrimdeParca: e?.cevrimdeParca ?? VARSAYILAN_CEVRIMDE_PARCA,
        durusEsigiDk: e?.durusEsigiDk ?? VARSAYILAN_DURUS_ESIGI_DK,
        alarmKaynagi: e?.alarmKaynagi ?? null,
        degistiren: e === undefined ? null : adlar.get(e.degistirenKisiId) ?? null,
        degisti: e?.degisti ?? null,
        sayacAdaylari: adaylar.filter((a) => a.cihazAdi === cihazAdi).map(({ cihazAdi: _c, ...a }) => a),
        sayacOgesi: e?.sayacOgesi ?? null,
        cokluSayac: cokluSayacMi(adaylar.filter((a) => a.cihazAdi === cihazAdi), e?.sayacOgesi ?? null),
        alanlar: ALAN_SECIMLERI.map((alan) => ({ alan, secili: e?.secimler[alan] ?? null, otomatik: otomatikOge(sonOgeler.get(cihazAdi) ?? [], alan) })),
        ogeAdaylari: (sonOgeler.get(cihazAdi) ?? []).map((o) => ({ kimlik: o.kimlik ?? '', ad: o.ad, tur: o.tur, bilesen: o.bilesen, deger: o.deger })),
      };
    }),
  };
}

export async function eslemeKaydet(
  db: Db, kullanici: Kullanici, cihazAdi: string, govde: { makineId: number | null; cevrimdeParca: number; durusEsigiDk: number; sayacOgesi?: string | null | undefined },
): Promise<TezgahEslemeCevabi> {
  const okuma = await s.okumaGetir(db, cihazAdi);
  if (okuma === null) throw bulunamadi('Tezgâh bulunamadı.');
  if (govde.sayacOgesi != null && !(await s.sayacAdaylariGetir(db)).some((a) => a.cihazAdi === cihazAdi && a.kimlik === govde.sayacOgesi)) {
    throw dogrulama('Bu tezgâhta böyle bir parça sayacı yok.', 'sayacOgesi');
  }
  if (govde.makineId !== null) {
    if (!(await coreMakineleri(db, { pasiflerDahil: false })).some((m) => m.id === govde.makineId)) throw dogrulama('Makine bulunamadı ya da pasif.', 'makineId');
    const baska = await s.makineninEslemesi(db, govde.makineId);
    if (baska !== null && baska !== cihazAdi) throw dogrulama(`Bu makine ${baska} tezgâhına eşli.`, 'makineId');
  }
  // 4400: eşlemesi değişen makinenin açık OEE geçişi kapanır; tezgâhı okunamayan geçiş açık kalmaz (aralık biter, silinmez).
  const onceki = (await s.eslemeleriGetir(db)).find((e) => e.cihazAdi === cihazAdi)?.makineId ?? null;
  if (onceki !== null && onceki !== govde.makineId) await s.oeeGecisiKapat(db, onceki, new Date(), kullanici.id);
  await s.eslemeYaz(db, cihazAdi, { ...govde, sayacOgesi: govde.sayacOgesi }, kullanici.id);
  // Seçim değiştiyse yeni öğenin son okunan değeri hemen taban olur: yoksa taban, öğenin bir sonraki değişimini yutardı (bir çevrim).
  // Zaman son okumanınkidir ki sayaç satırları okuma sırasında kalsın.
  if (govde.sayacOgesi !== undefined) {
    const { ozet, secim } = await sayacliOzet(db, cihazAdi, okuma.ogeler);
    await sayacDegisiminiIsle(db, cihazAdi, ozet, okuma.ogeler, new Date(okuma.okundu), secim);
  }
  return esleme(db);
}

// 4624 bölüm 2: beş değerin okunacağı öğe; seçilen öğe tezgâhın son okumasında olmalıdır. Özet son okumanın öğelerinden hemen yeniden
// yazılır (okuma yalnız değişimde yazar; seçim beklemeden görünsün), okuma anı değişmez.
export async function alanSecimiKaydet(db: Db, kullanici: Kullanici, cihazAdi: string, secimler: AlanSecimleri): Promise<TezgahEslemeCevabi> {
  const okuma = await s.okumaGetir(db, cihazAdi);
  if (okuma === null) throw bulunamadi('Tezgâh bulunamadı.');
  const kimlikler = new Set(okuma.ogeler.filter((o) => o.kosul === null && o.kimlik !== null).map((o) => o.kimlik));
  for (const alan of ALAN_SECIMLERI) {
    const k = secimler[alan];
    if (k !== null && !kimlikler.has(k)) throw dogrulama('Bu tezgâh böyle bir öğe göndermiyor.', `secimler.${alan}`);
  }
  await s.alanSecimiYaz(db, cihazAdi, { ...SECIMSIZ, ...secimler }, kullanici.id);
  const { ozet } = await sayacliOzet(db, cihazAdi, okuma.ogeler);
  await s.okumaYaz(db, cihazAdi, ozet, okuma.ogeler, new Date(okuma.okundu));
  return esleme(db);
}

// Heidenhain'de alarm okunamıyorsa geçişte alarmın alınacağı kaynak (4128); yalnız bu modülün eşleme tablosuna yazar.
export async function alarmKaynagiKaydet(db: Db, kullanici: Kullanici, cihazAdi: string, alarmKaynagi: AlarmKaynagi | null): Promise<TezgahEslemeCevabi> {
  if (await s.okumaGetir(db, cihazAdi) === null) throw bulunamadi('Tezgâh bulunamadı.');
  await s.alarmKaynagiYaz(db, cihazAdi, alarmKaynagi, kullanici.id);
  return esleme(db);
}

/* ---------------- sayım, duruş, OEE, geçiş (gölge hesap; hiçbir yere yazmaz) ---------------- */
const GUN_MS = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString();
const ms = (z: string): number => Date.parse(z);
const gunEkle = (tarih: string, gun: number): string => new Date(Date.parse(`${tarih}T00:00:00Z`) + gun * GUN_MS).toISOString().slice(0, 10);
const NC_KAYDI_YOK = 'Bazı işlerin NC programı Proses’te kayıtlı değil; o işlerde program eşleşmesi tahmindir (parça no ve OP programda aranır).';

interface Cihaz {
  cihazAdi: string;
  kaynak: 'mtconnect' | 'lsv2';
  makine: { id: number; kod: string; ad: string } | null;
  cevrimdeParca: number;
  durusEsigiDk: number;
  alarmKaynagi: AlarmKaynagi | null;
  cokluSayac: boolean;
}

interface Baglam {
  pencere: { ad: DenemePenceresi; baslangic: string; bitis: string };
  aralik: Aralik;
  cihazlar: Cihaz[];
  isler: Map<string, IsAraligi[]>;
  sayimlar: Map<string, SayimAni[]>;
  artis: Map<string, Artis[]>;
  // Sayaç öğesi değişim anları (4347 D3/D4).
  kaynak: Map<string, number[]>;
  plan: Map<string, Aralik[] | null>;
  cizgi: Map<string, CizgiParcasi[]>;
  surumler: Map<string, ProgramSurumu[] | null>;
  // Parça no ve OP anahtarıyla Proses'teki (eski olmayan) NC program adları; kayıt yoksa anahtar boş listeye düşer.
  nc: Map<string, string[]>;
}

const ncAnahtari = (i: Pick<IsAraligi, 'parcaNo' | 'operasyonId'>): string => `${i.parcaNo}\u0000${String(i.operasyonId ?? '')}`;

// İşlerin parçaları için Proses'teki NC programları (4128): parça no malzeme kartına çevrilir, parçanın kullanımdaki programları
// operasyon kimliğine göre ayrılır (OP numarası rotada yeniden dizilir). Kart bulunamazsa ya da iş emri kimlik taşımıyorsa liste boştur (eşleşme tahmine düşer). Yalnız okur.
// Proses bu modülden üst kattadır (ADR 0006): programlar kablolamayla bağlanan çözücüden okunur. Çözücü yoksa kayıt yok sayılır.
export type NcProgramCozucusu = (db: Db, malzemeId: number) => Promise<readonly { operasyonId: number | null; ad: string }[]>;
let ncProgramCozucusu: NcProgramCozucusu | null = null;
export const ncProgramCozucusuKaydet = (c: NcProgramCozucusu | null): void => { ncProgramCozucusu = c; };

async function ncProgramlariOku(db: Db, isler: readonly IsAraligi[]): Promise<Map<string, string[]>> {
  const sonuc = new Map<string, string[]>();
  const cozucu = ncProgramCozucusu;
  const parcalar = new Map<string, readonly { operasyonId: number | null; ad: string }[]>();
  for (const i of isler) {
    const k = ncAnahtari(i);
    if (sonuc.has(k)) continue;
    if (!parcalar.has(i.parcaNo)) {
      const no = await malzemeNoKoddan(db, i.parcaNo);
      parcalar.set(i.parcaNo, no === null || cozucu === null ? [] : await cozucu(db, no));
    }
    sonuc.set(k, i.operasyonId === null ? [] : (parcalar.get(i.parcaNo) ?? []).filter((p) => p.operasyonId === i.operasyonId).map((p) => p.ad));
  }
  return sonuc;
}

async function cihazlariOku(db: Db): Promise<Cihaz[]> {
  const e = await esleme(db);
  const makine = new Map(e.makineler.map((m) => [m.id, m]));
  return e.cihazlar.map((c) => ({
    cihazAdi: c.cihazAdi, kaynak: c.kaynak, makine: c.makineId === null ? null : makine.get(c.makineId) ?? null, cevrimdeParca: c.cevrimdeParca, durusEsigiDk: c.durusEsigiDk,
    alarmKaynagi: c.alarmKaynagi, cokluSayac: c.cokluSayac,
  }));
}

async function baglamKur(db: Db, ad: DenemePenceresi, simdi: number): Promise<Baglam> {
  const aralik = pencereAraligi(ad, simdi);
  const cihazlar = await cihazlariOku(db);
  const adlar = cihazlar.map((c) => c.cihazAdi);
  const makineIdleri = cihazlar.flatMap((c) => (c.makine === null ? [] : [c.makine.id]));
  const bas = iso(aralik.bas), bit = iso(aralik.bit);
  const isMap = await makineIsAraliklari(db, makineIdleri, bas, bit);
  const sayimMap = await makineSayimAnlari(db, makineIdleri, bas, bit);
  const takvimler = makineIdleri.length === 0 ? new Map() : await calismaTakvimleri(db, makineIdleri.map((id) => ({ tur: 'makine' as const, id })),
    { baslangic: gunEkle(tesisGunu(aralik.bas), -1), bitis: gunEkle(tesisGunu(aralik.bit), 1) });
  const artisSatirlari = await s.sayacArtislari(db, adlar, new Date(aralik.bas), new Date(aralik.bit));
  const sayilmayanlar = await sayilmayanProgramlar(db);
  const ornekler = await s.durumOrnekleri(db, adlar, new Date(aralik.bas), new Date(aralik.bit));
  const surumSatirlari = await s.programSurumleri(db, cihazlar.filter((c) => c.kaynak === 'lsv2').map((c) => c.cihazAdi));
  const baglam: Baglam = {
    pencere: { ad, baslangic: bas, bitis: bit }, aralik, cihazlar,
    isler: new Map(), sayimlar: new Map(), artis: new Map(), kaynak: new Map(), plan: new Map(), cizgi: new Map(), surumler: new Map(), nc: new Map(),
  };
  for (const c of cihazlar) {
    const id = c.makine?.id;
    baglam.isler.set(c.cihazAdi, id === undefined ? [] : (isMap.get(id) ?? []).map((i) => ({
      bas: ms(i.baslangic), bit: i.bitis === null ? null : ms(i.bitis), isEmriNo: i.isEmriNo, op: i.op === null ? null : String(i.op), operasyonId: i.operasyonId, parcaNo: i.parcaNo,
      ilkParcaOnayi: i.ilkParcaOnayi === null ? null : ms(i.ilkParcaOnayi), cevrimdeParca: i.cevrimdeParca,
    })));
    baglam.sayimlar.set(c.cihazAdi, id === undefined ? [] : (sayimMap.get(id) ?? []).map(({ zaman, ...x }) => ({ zaman: ms(zaman), ...x })));
    const satirlar = artisSatirlari.filter((a) => a.cihazAdi === c.cihazAdi).map((a) => ({ ...a, zaman: ms(a.zaman) }));
    baglam.artis.set(c.cihazAdi, artislar(satirlar, sayilmayanlar));
    baglam.kaynak.set(c.cihazAdi, kaynakDegisimleri(satirlar));
    // Vardiyası tanımlanmamış makinenin planı yoktur (0 dakika değil, bilinmiyor).
    const t = id === undefined ? null : takvimler.get(`makine:${String(id)}`) ?? null;
    const takvim = t === null || t.vardiyaTanimli === false ? null : t;
    const plan = takvim === null ? null : kes(takvim.araliklar.map((a: { baslangic: string; bitis: string }) => ({ bas: ms(a.baslangic), bit: ms(a.bitis) })), aralik);
    baglam.plan.set(c.cihazAdi, plan);
    baglam.cizgi.set(c.cihazAdi, durumCizgisi(ornekler.filter((o) => o.cihazAdi === c.cihazAdi).map((o) => ({ zaman: ms(o.zaman), durum: o.durum })), aralik, plan));
    baglam.surumler.set(c.cihazAdi, c.kaynak !== 'lsv2' ? null : surumSatirlari.filter((x) => x.cihazAdi === c.cihazAdi).map((x) => ({ ...x, ilkGoruldu: ms(x.ilkGoruldu) })));
  }
  baglam.nc = await ncProgramlariOku(db, [...baglam.isler.values()].flat());
  return baglam;
}

const isSayimiOku = (b: Baglam, c: Cihaz): IsSayimi[] =>
  isSayimlari(b.isler.get(c.cihazAdi) ?? [], b.artis.get(c.cihazAdi) ?? [], b.sayimlar.get(c.cihazAdi) ?? [], c.cevrimdeParca, b.aralik, b.surumler.get(c.cihazAdi) ?? null,
    (i) => b.nc.get(ncAnahtari(i)) ?? []);

// İşin standart çevrimi (saniye): terminal sayımlarının standart süresi (parça başı) × çevrimde parça; sayım yoksa tezgâhın gerçek
// çevrimi (sayaç artışları arası ortanca); ikisi de yoksa null (donuk işareti çıkmaz).
function isSayacUyarilari(b: Baglam, c: Cihaz, bas: number, bitis: number | null, cevrimdeParca: number): SayacUyarisi[] {
  const bit = Math.min(bitis ?? b.aralik.bit, b.aralik.bit);
  const ss = (b.sayimlar.get(c.cihazAdi) ?? []).filter((y) => y.zaman >= bas && y.zaman < bit);
  const sureli = ss.reduce((t, y) => t + y.saglam - y.suresizSaglam, 0);
  const cizgi = b.cizgi.get(c.cihazAdi) ?? [];
  const artis = b.artis.get(c.cihazAdi) ?? [];
  const standart = sureli > 0 ? (ss.reduce((t, y) => t + y.standartSaniye, 0) / sureli) * cevrimdeParca : gercekCevrim(artis, cizgi, c.durusEsigiDk).saniye;
  return sayacUyarilari({
    bas, bit, artis, kaynakDegisimleri: b.kaynak.get(c.cihazAdi) ?? [], calisma: cizgi.filter((p) => p.hal === 'calisiyor'), standartCevrimSn: standart,
  });
}

export async function sayim(db: Db, ad: DenemePenceresi, simdi = Date.now()): Promise<TezgahSayimCevabi> {
  const b = await baglamKur(db, ad, simdi);
  const eksikler: string[] = [];
  if ([...b.isler.values()].flat().some((i) => (b.nc.get(ncAnahtari(i)) ?? []).length === 0)) eksikler.push(NC_KAYDI_YOK);
  if (b.cihazlar.some((c) => c.makine === null)) eksikler.push('Eşlenmemiş tezgâhın işleri okunmaz: önce Makine eşleme.');
  return {
    pencere: b.pencere, eksikler,
    makineler: b.cihazlar.map((c) => ({
      cihazAdi: c.cihazAdi, makine: c.makine, cevrimdeParca: c.cevrimdeParca, cokluSayac: c.cokluSayac,
      isler: isSayimiOku(b, c).map(({ baslangic, bitis, uretimArtisSayisi: _u, ilkEslesme: _i, ...x }) => ({
        ...x, baslangic: iso(baslangic), bitis: bitis === null ? null : iso(bitis),
        farkYuzde: x.farkYuzde === null ? null : Math.round(x.farkYuzde * 10) / 10,
        sayacUyarilari: isSayacUyarilari(b, c, baslangic, bitis, x.cevrimdeParca),
      })),
      programKullanimi: programKullanimi(b.isler.get(c.cihazAdi) ?? [], b.artis.get(c.cihazAdi) ?? [], b.aralik.bit)
        .map((p) => ({ ...p, ilk: iso(p.ilk), son: iso(p.son) })),
    })),
  };
}

// Alarm okunamıyorsa nedeni: Heidenhain'de alarm öğesi Unavailable ise değeri (ör. "kumanda desteklemiyor"); MTConnect'te hiç koşul öğesi
// yoksa kumanda koşul bilgisi vermiyor.
function alarmTanisi(kaynak: Cihaz['kaynak'], ogeler: readonly TezgahOgesi[] | null): string | null {
  if (ogeler === null) return 'Tezgâh henüz okunmadı';
  if (kaynak === 'lsv2') {
    const a = ogeler.find((o) => o.kimlik === 'lsv2-alarm');
    if (a === undefined) return 'Alarm öğesi yok';
    return a.kosul === 'Unavailable' ? (a.deger ?? 'Alarm okunamıyor') : null;
  }
  return ogeler.some((o) => o.kosul !== null) ? null : 'Kumanda koşul (alarm) bilgisi vermiyor';
}

// Heidenhain kumandası alarm okumasını reddediyorsa (öğe Unavailable) bu kaynakta alarm ölçülemez (4128); geçişte başka kaynak seçilir.
function alarmOlculemezMi(kaynak: Cihaz['kaynak'], ogeler: readonly TezgahOgesi[] | null): boolean {
  return kaynak === 'lsv2' && ogeler !== null && ogeler.some((o) => o.kimlik === 'lsv2-alarm' && o.kosul === 'Unavailable');
}

export async function durus(db: Db, ad: DenemePenceresi, simdi = Date.now()): Promise<TezgahDurusCevabi> {
  const b = await baglamKur(db, ad, simdi);
  const olaylar = await s.alarmOlaylari(db, new Date(b.aralik.bas), new Date(b.aralik.bit));
  const enSik: TezgahDurusCevabi['enSikAlarmlar'] = [];
  const alarmOlaylari: TezgahDurusCevabi['alarmOlaylari'] = [];
  const makineler: TezgahDurusCevabi['makineler'] = [];
  for (const c of b.cihazlar) {
    const isler = b.isler.get(c.cihazAdi) ?? [];
    const alarmlar: AlarmOlayi[] = olaylar.filter((o) => o.cihazAdi === c.cihazAdi).map((o) => ({ bas: ms(o.baslangic), bit: o.bitis === null ? null : ms(o.bitis), kod: o.kod, metin: o.metin }));
    const cizgi = b.cizgi.get(c.cihazAdi) ?? [];
    const d = duruslar(cizgi, c.durusEsigiDk, isler, alarmlar, b.aralik.bit);
    const okuma = await s.okumaGetir(db, c.cihazAdi);
    makineler.push({
      cihazAdi: c.cihazAdi, makine: c.makine, durusEsigiDk: c.durusEsigiDk,
      cizgi: cizgi.map((p) => ({ baslangic: iso(p.bas), bitis: iso(p.bit), hal: p.hal })),
      adaylar: d.adaylar.map((a) => ({ baslangic: iso(a.bas), bitis: iso(a.bit), saniye: a.saniye, sinif: a.sinif, metin: a.metin, isEmriNo: a.isEmriNo })),
      kisaDuruslar: d.kisa, toplamDurusSaniye: d.toplamSaniye,
      kayitsizDurusSaniye: c.makine === null ? null : d.kayitsizSaniye,
      alarmTani: alarmTanisi(c.kaynak, okuma?.ogeler ?? null),
    });
    for (const a of enSikAlarmlar(alarmlar, b.aralik)) enSik.push({ cihazAdi: c.cihazAdi, ...a });
    for (const a of alarmlar) {
      alarmOlaylari.push({ cihazAdi: c.cihazAdi, kod: a.kod, metin: a.metin, baslangic: iso(a.bas), bitis: a.bit === null ? null : iso(a.bit), isEmriNo: isEmriAninda(a.bas, isler, b.aralik.bit) });
    }
  }
  enSik.sort((x, y) => y.adet - x.adet || y.saniye - x.saniye);
  const eksikler: string[] = [];
  if (b.cihazlar.some((c) => c.makine === null)) eksikler.push('Eşlenmemiş tezgâhta vardiya, iş ve terminal karşılaştırması yok.');
  return { pencere: b.pencere, eksikler, makineler, enSikAlarmlar: enSik.slice(0, 10), alarmOlaylari };
}

// Performans: işlerin standart süresi (terminal sayımının standart saniyesinden adet başına) × tezgâh adedi / çalışma. Kalite: terminal
// sağlam / (sağlam + hurda + red). Standart çevrim, gerçek çevrim gibi çevrim başınadır: toplam standart süre / çevrim sayısı
// (çevrim = tezgâh adedi / çevrimde parça).
export async function oee(db: Db, kullanici: Kullanici, ad: DenemePenceresi, simdi = Date.now()): Promise<TezgahOeeCevabi> {
  const b = await baglamKur(db, ad, simdi);
  const eksikler: string[] = [];
  let modul: Map<number, { kullanilabilirlik: number | null; performans: number | null; kalite: number | null; oee: number | null }> | null = null;
  try {
    const m = await makineOeeleri(db, kullanici, { baslangic: tesisGunu(b.aralik.bas), bitis: tesisGunu(b.aralik.bit - 1) }, simdi);
    modul = new Map(m.map((x) => [x.id, { kullanilabilirlik: x.kullanilabilirlik, performans: x.performans, kalite: x.kalite, oee: x.oee }]));
  } catch {
    eksikler.push('OEE modülü okunamadı (yetki ya da aralık).');
  }
  const gecmisBasi = Math.max(b.aralik.bas, simdi - 24 * 3_600_000);
  if (gecmisBasi > b.aralik.bas) eksikler.push('Hız düşürme yalnız son 24 saat için hesaplanır (değer geçmişi 24 saattir).');
  const makineler: TezgahOeeCevabi['makineler'] = [];
  for (const c of b.cihazlar) {
    const plan = b.plan.get(c.cihazAdi) ?? null;
    const cizgi = b.cizgi.get(c.cihazAdi) ?? [];
    const calisma = cizgi.filter((p) => p.hal === 'calisiyor');
    const planliSaniye = plan === null ? null : Math.round(sure(plan) / 1000);
    const calismaSaniye = plan === null ? Math.round(sure(calisma) / 1000) : Math.round(sure(calisma.flatMap((p) => kes(plan, p))) / 1000);
    const isler = isSayimiOku(b, c);
    const sayimlar = b.sayimlar.get(c.cihazAdi) ?? [];
    let standart = 0, standartli = false, cevrimSayisi = 0;
    const isAraliklari = b.isler.get(c.cihazAdi) ?? [];
    isler.forEach((x, n) => {
      const ia = isAraliklari[n]!;
      const bit = Math.min(ia.bit ?? b.aralik.bit, b.aralik.bit);
      const ss = sayimlar.filter((y) => y.zaman >= ia.bas && y.zaman < bit);
      const sureli = ss.reduce((t, y) => t + y.saglam - y.suresizSaglam, 0);
      const stdSn = ss.reduce((t, y) => t + y.standartSaniye, 0);
      if (sureli > 0 && x.tezgahAdedi !== null) {
        standart += (stdSn / sureli) * x.tezgahAdedi;
        cevrimSayisi += x.tezgahAdedi / x.cevrimdeParca;
        standartli = true;
      }
    });
    const saglam = sayimlar.reduce((t, y) => t + y.saglam, 0), toplam = sayimlar.reduce((t, y) => t + y.saglam + y.hurda + y.red, 0);
    const kullanilabilirlik = bolum(calismaSaniye, planliSaniye);
    const performans = standartli ? bolum(standart, calismaSaniye) : null;
    const kalite = bolum(saglam, toplam);
    const cevrim = gercekCevrim(b.artis.get(c.cihazAdi) ?? [], cizgi, c.durusEsigiDk);
    const gercek = cevrim.saniye;
    const standartCevrim = standartli && cevrimSayisi > 0 ? standart / cevrimSayisi : null;
    let hiz: number | null = null;
    if (gecmisBasi < b.aralik.bit) {
      const kimlikler = (await s.tanimlariGetir(db, c.cihazAdi)).filter((t) => t.tur === 'PathFeedrateOverride' && (t.altTur === null || t.altTur === 'PROGRAMMED')).map((t) => t.kimlik);
      if (kimlikler.length > 0) {
        const degerler = await s.sayiDegerleri(db, c.cihazAdi, kimlikler, new Date(gecmisBasi), new Date(b.aralik.bit));
        hiz = degerler.length === 0 ? null : hizDusurme(degerler.map((d) => ({ zaman: ms(d.zaman), deger: d.deger })), kes(calisma, { bas: gecmisBasi, bit: b.aralik.bit }), b.aralik.bit);
      }
    }
    makineler.push({
      cihazAdi: c.cihazAdi, makine: c.makine,
      tezgah: { kullanilabilirlik, performans, kalite, oee: kullanilabilirlik === null || performans === null || kalite === null ? null : kullanilabilirlik * performans * kalite },
      modul: c.makine === null || modul === null ? null : modul.get(c.makine.id) ?? null,
      calismaSaniye, planliSaniye,
      gercekCevrimSaniye: gercek, cevrimOrnekAz: cevrim.ornekAz, standartCevrimSaniye: standartCevrim,
      standartSupheli: standartSupheliMi(standartCevrim, gercek),
      // Gerçek çevrim standarttan %10'dan fazla saparsa önerilir; yazılmaz.
      onerilenStandartSaniye: gercek !== null && standartCevrim !== null && Math.abs(gercek - standartCevrim) / standartCevrim > 0.1 ? gercek : null,
      hizDusurmeSaniye: hiz,
    });
  }
  return { pencere: b.pencere, eksikler, makineler };
}

// MTConnect'te kumanda saati okunmaz: tezgâh çalışırken son okumadaki en yeni öğe zamanı ile okuma anının farkı tahmin edilir (okuma
// aralığı kadar şaşar). Heidenhain'de R_DT'den gelen fark kullanılır.
function saatFarki(kaynak: Cihaz['kaynak'], okuma: (s.OkumaSatiri & { ogeler: TezgahOgesi[] }) | null): { sn: number | null; tani: string | null } {
  if (okuma === null) return { sn: null, tani: 'Tezgâh henüz okunmadı' };
  if (kaynak === 'lsv2') {
    const o = okuma.ogeler.find((x) => x.kimlik === 'lsv2-saat-farki');
    const n = o?.deger === null || o?.deger === undefined ? null : Number(o.deger);
    return n === null || !Number.isFinite(n) ? { sn: null, tani: 'Kumanda saati okunamadı' } : { sn: n, tani: null };
  }
  if (okuma.durum !== 'calisiyor') return { sn: null, tani: 'Tezgâh çalışırken ölçülür' };
  const enYeni = Math.max(...okuma.ogeler.flatMap((o) => (o.zaman === null ? [] : [ms(o.zaman)])));
  return Number.isFinite(enYeni) ? { sn: Math.round((enYeni - ms(okuma.okundu)) / 1000), tani: null } : { sn: null, tani: 'Öğe zamanı yok' };
}

export async function gecis(db: Db, simdi = Date.now()): Promise<TezgahGecisCevabi> {
  const b = await baglamKur(db, 'yedi-gun', simdi);
  const smartes = await smartesAdlari(db);
  const acikGecis = new Map((await s.acikOeeGecisleri(db)).map((g) => [g.makineId, g]));
  const acanlar = await kisiAdlari(db, [...new Set([...acikGecis.values()].map((g) => g.acanKisiId))]);
  const makineler: TezgahGecisCevabi['makineler'] = [];
  for (const c of b.cihazlar) {
    const isler = isSayimiOku(b, c);
    const plan = b.plan.get(c.cihazAdi) ?? null;
    const cizgi = b.cizgi.get(c.cihazAdi) ?? [];
    const okuma = await s.okumaGetir(db, c.cihazAdi);
    const artis = (b.artis.get(c.cihazAdi) ?? []).filter((a) => a.uretim && a.adet > 0);
    const isAraliklari = b.isler.get(c.cihazAdi) ?? [];
    const saat = saatFarki(c.kaynak, okuma);
    const olcutler = gecisOlcutleri({
      eslendi: c.makine !== null,
      planliMs: plan === null ? null : sure(plan),
      baglantiYokMs: plan === null ? 0 : sure(cizgi.filter((p) => p.hal === 'baglanti-yok')),
      kapananlar: isler.flatMap((x) => (x.bitis !== null && x.tezgahAdedi !== null && x.saglam !== null ? [{ tezgah: x.tezgahAdedi, terminal: x.saglam + (x.hurda ?? 0) }] : [])),
      eslesmeler: isler.filter((x) => x.uretimArtisSayisi > 0).map((x) => x.programEslesmesi),
      alarmTani: alarmTanisi(c.kaynak, okuma?.ogeler ?? null),
      alarmOlculemez: alarmOlculemezMi(c.kaynak, okuma?.ogeler ?? null), alarmKaynagi: c.alarmKaynagi,
      saatFarkiSn: saat.sn, saatTani: saat.tani,
      uretimArtisi: artis.length,
      iseBagliUretimArtisi: artis.filter((a) => isEmriAninda(a.zaman, isAraliklari, b.aralik.bit) !== null).length,
    });
    const acik = c.makine === null ? undefined : acikGecis.get(c.makine.id);
    makineler.push({
      cihazAdi: c.cihazAdi, makine: c.makine, olcutler, alarmKaynagi: c.alarmKaynagi, hazir: hazirMi(olcutler, c.alarmKaynagi),
      smartes: smartes.has(c.cihazAdi.toLowerCase()),
      oeeGecisi: acik === undefined ? null : { baslangic: acik.baslangic, acan: acanlar.get(acik.acanKisiId) ?? null },
    });
  }
  return { pencere: b.pencere, makineler };
}

// Risk d1/n2: SmartES makinesi cihaz adı SmartES makine koduyla aynı olandır (harf büyüklüğüne bakılmaz).
const smartesAdlari = async (db: Db): Promise<Set<string>> => new Set((await smartesMakineDegerleri(db)).map((m) => m.makineKodu.toLowerCase()));

const OEE_ESLEME_YOK = 'Tezgâh bir makineyle eşlenmedi.';
const OEE_SMARTES = 'Bu makine SmartES’ten okunuyor; OEE geçişi alamaz.';
const OEE_HAZIR_DEGIL = 'Geçiş ölçütleri tamam değil; OEE tezgâhtan alınamaz.';
const OEE_ACIK = 'Bu makinede OEE zaten tezgâhtan alınıyor.';
const OEE_KAPALI = 'Bu makinede açık OEE geçişi yok.';

export type GecisHazirligi = (db: Db, cihazAdi: string, simdi: number) => Promise<boolean>;
const gecisHazirMi: GecisHazirligi = async (db, cihazAdi, simdi) => (await gecis(db, simdi)).makineler.find((m) => m.cihazAdi === cihazAdi)?.hazir ?? false;

async function eslenenMakine(db: Db, cihazAdi: string): Promise<number> {
  const e = (await s.eslemeleriGetir(db)).find((x) => x.cihazAdi === cihazAdi);
  if (e === undefined && (await s.okumaGetir(db, cihazAdi)) === null) throw bulunamadi('Tezgâh bulunamadı.');
  if (e?.makineId == null) throw cakisma(OEE_ESLEME_YOK);
  return e.makineId;
}

// 4400 (kart a): "OEE'yi tezgâhtan al". Yalnız eşli, SmartES'ten okunmayan ve geçiş ölçütleri tamam makinede açılır. An sunucu anıdır
// (gövdede an alınmaz). Makine başına tek açık geçiş; ikinci açma anı değiştirmez. Hazırlık son 7 günün ölçütleridir (gecis ile aynı).
export async function oeeGecisiAc(db: Db, kullanici: Kullanici, cihazAdi: string, simdi = Date.now(), hazirMiOku: GecisHazirligi = gecisHazirMi): Promise<TezgahGecisCevabi> {
  const makineId = await eslenenMakine(db, cihazAdi);
  if ((await smartesAdlari(db)).has(cihazAdi.toLowerCase())) throw cakisma(OEE_SMARTES);
  if ((await s.acikOeeGecisleri(db)).some((g) => g.makineId === makineId)) throw cakisma(OEE_ACIK);
  if (!(await hazirMiOku(db, cihazAdi, simdi))) throw cakisma(OEE_HAZIR_DEGIL);
  if (!(await s.oeeGecisiAc(db, makineId, new Date(simdi), kullanici.id))) throw cakisma(OEE_ACIK);
  return gecis(db, simdi);
}

// Terminale dönüş: açık aralık biter (bitiş sunucu anı, kapatan kişi), silinmez; geçmiş pencerelerin OEE'si değişmez.
export async function oeeGecisiKapat(db: Db, kullanici: Kullanici, cihazAdi: string, simdi = Date.now()): Promise<TezgahGecisCevabi> {
  const makineId = await eslenenMakine(db, cihazAdi);
  if (!(await s.oeeGecisiKapat(db, makineId, new Date(simdi), kullanici.id))) throw cakisma(OEE_KAPALI);
  return gecis(db, simdi);
}
