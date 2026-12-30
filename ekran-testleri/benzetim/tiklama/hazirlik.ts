import { randomUUID } from 'node:crypto';
import type { Cookie, PlaywrightWorkerArgs } from '@playwright/test';
import { oturumDosyasi } from '../../yollar.ts';
import { alan, bosPlanlamaCalismasi, gunEkle, kartGovdesi, liste, PLANLAMA_KAYDI, sayi, siparisGovdesi, yetkinlikBirlesimi } from '../senaryolar/uretim.ts';
import type { KartTuru } from '../senaryolar/uretim.ts';
import { gkkBekleyenleri } from '../ortak-adimlar.ts';
import { ADRES, HazirlikHatasi } from './istemci.ts';
import type { Istemci } from './istemci.ts';
import type { Hesap } from '../../hesaplar.ts';
import type { Rastgele } from '../tohum.ts';

// Tıklama senaryolarının ortak başlangıcı (DEVIR durum/TIKLAMA-SENARYOLARI.md "Ortak kurallar"): her senaryo kendi tezgâhı, kartı ve
// emriyle başlar. Buradaki kurulum uçtan yapılır; senaryonun numaralı adımları ekrandan tıklanır.
const PLANLAMA: Hesap = 'ornek.planlama';
const MUDUR: Hesap = 'ornek.mudur';
const KALITE: Hesap = 'ornek.kalite';
const DEPO: Hesap = 'ornek.depo';
// Son kontrolde lot kararını kalite verir (4718); o da istasyonda yetkin olmalıdır.
export const TERMINAL_KULLANANLAR: readonly Hesap[] = ['ornek.operator1', 'ornek.operator2', 'ornek.kalite'];

export const PARCA_BASI_KG = 2.5;
export const BIRIM_FIYAT = 100;
type Kayit = Record<string, unknown>;

export interface Istasyon { id: number; kod: string; ad: string; makineId: number; makineKod: string }
export interface Tesis { torna: Istasyon; freze: Istasyon; kontrol: Istasyon }
export interface Parca { mamulNo: number; mamulKod: string; mamulAd: string; hammaddeNo: number; hammaddeKod: string; hammaddeAd: string; revizyonId: number }
export interface IsEmri { id: number; opNo: number; paket: string }
export interface Emir { id: number; no: string; adet: number; isEmirleri: IsEmri[] }
// `lotAkisi`: "Üretim lotu akışı" açık koşulan tur. Emir akışa ancak malzemesi depodan ona verilince girer; istasyona doğrudan giren
// malzemeyle iş eski akışta kalır ve tur hiçbir lot denemeden yeşil görünürdü.
export interface Kurulum { i: Istemci; r: Rastgele; bugun: string; lotAkisi?: boolean }

export const tesisGunu = (an = new Date()): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(an);

export async function tesisKur({ i, r }: Kurulum): Promise<Tesis> {
  const im = await i.yaz(MUDUR, '/is-merkezleri', { kod: r.kod('im'), ad: r.kod('merkez'), aciklama: null });
  const isMerkeziId = sayi(im, 'id');
  const ac = async (tur: 'torna' | 'freze' | 'kontrol'): Promise<Istasyon> => {
    const kod = r.kod(tur);
    const ist = await i.yaz(MUDUR, '/istasyonlar', { kod, ad: kod, isMerkeziId, tip: tur === 'kontrol' ? 'kalite' : 'talasli', uretimAlani: tur !== 'kontrol' });
    const makineKod = r.kod('mak');
    const mak = await i.yaz(MUDUR, '/makineler', { kod: makineKod, ad: makineKod, istasyonId: sayi(ist, 'id') });
    return { id: sayi(ist, 'id'), kod: String(alan(ist, 'kod')), ad: kod, makineId: sayi(mak, 'id'), makineKod };
  };
  const tesis = { torna: await ac('torna'), freze: await ac('freze'), kontrol: await ac('kontrol') };
  // Motor vardiyası tanımsız tezgâha yer vermez (ADR 0018).
  const ad = r.kod('vardiya');
  const v = await i.yaz(MUDUR, '/vardiyalar', { ad, baslangic: '08:00', bitis: '18:00', molalar: [], aktif: true });
  const vardiyaId = sayi(liste(v, 'vardiyalar').find((x) => alan(x, 'ad') === ad), 'id');
  for (let gun = 1; gun <= 7; gun += 1) await i.yaz(MUDUR, '/vardiya-matrisi/degistir', { isMerkeziId, gun, vardiyaId, acik: true });
  return tesis;
}

// Yetkinlik listesi bütün olarak yazılır; aynı anda iki senaryo yazarsa biri ötekininkini siler. Bu yüzden koşu başında toplu yazılır.
export async function yetkinlikVer(i: Istemci, tesisler: readonly Tesis[]): Promise<void> {
  const istasyonlar = tesisler.flatMap((t) => [t.torna.id, t.freze.id, t.kontrol.id]);
  const yetkinlik = await i.oku(MUDUR, '/kisi-yetkinlikleri');
  for (const h of TERMINAL_KULLANANLAR) {
    const kisiId = sayi(await i.oku(h, '/oturum'), 'kullanici', 'id');
    await i.yaz(MUDUR, `/kisi-yetkinlikleri/${String(kisiId)}/belirle`, { istasyonIdleri: yetkinlikBirlesimi(yetkinlik, kisiId, istasyonlar) });
  }
}

// Kişi tek ekipte olur ve yükü yüzde 100'ü geçmez: önceki ekibinden çıkarılır, istasyon ve makinesindeki payı ekibe yer açacak kadar iner.
export async function ekibeAl({ i, r }: Kurulum, istasyonId: number, kisiler: readonly Hesap[]): Promise<void> {
  const ekipId = sayi(await i.yaz(MUDUR, '/ekipler', { kod: r.kod('ekip'), ad: r.kod('ekip'), istasyonId }), 'id');
  for (const h of kisiler) {
    const kisiId = sayi(await i.oku(h, '/oturum'), 'kullanici', 'id');
    const onun = async (yol: string): Promise<unknown[]> => liste(await i.oku(MUDUR, yol), 'kisiler').filter((x) => alan(x, 'kisiId') === kisiId);
    for (const e of await onun('/ekip-uyeleri')) await i.yaz(MUDUR, `/ekipler/${String(sayi(e, 'ekipId'))}/uyeler/${String(kisiId)}/cikar`, {});
    for (const [ad, anahtar, yer] of [['istasyon', 'istasyonId', 'istasyonlar'], ['makine', 'makineId', 'makineler']] as const) {
      for (const x of await onun(`/${ad}-kisileri`)) await i.yaz(MUDUR, `/${yer}/${String(sayi(x, anahtar))}/kisiler/ata`, { kisiId, yuzde: '25' });
    }
    await i.yaz(MUDUR, `/ekipler/${String(ekipId)}/uyeler/ata`, { kisiId, yuzde: '50' });
  }
}

// Sunucu motoru planlama sayfasının çalışma kaydı olmadan plan kurmaz; varsa üstüne yazılmaz.
export async function planlamaKaydiAc(i: Istemci, bugun: string): Promise<void> {
  const c = await i.dene(PLANLAMA, '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_KAYDI, bicim: 'json', beklenenSurum: null, deger: bosPlanlamaCalismasi(bugun) });
  if (c.durum !== 200 && c.durum !== 409) throw new HazirlikHatasi(`planlama çalışması açılmadı: ${String(c.durum)}`);
}

interface OnaydakiKart { kimlik: string; kod: string; ad: string; onayla(kim: Hesap): Promise<{ durum: number; govde: unknown }> }

// Açan kartı onaya gönderir; onaylayacak kişi ayrıca seçilir. Kartında operasyon yazan mamulün rotasını sunucunun dakikalık taraması
// karttan doldurur: rotası boş kalacak mamul operasyonsuz açılır.
export async function onayaGonder({ i, r }: Kurulum, tur: KartTuru, acan: Hesap = PLANLAMA, operasyonlu = true): Promise<OnaydakiKart> {
  const kimlik = r.kod('kart').toLowerCase();
  const ad = r.kod({ mamul: 'parca', yarimamul: 'yari', hammadde: 'cubuk' }[tur]);
  const yol = `/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
  const govde = (kod: string, durum: string, surum: number | null): Kayit => {
    const g = kartGovdesi(tur, kimlik, kod, ad, durum, surum);
    if (tur !== 'hammadde') {
      const m = g['kayit'] as Kayit;
      if (tur === 'yarimamul') return { ...g, kayit: { ...m, g: { ...(m['g'] as Kayit), tip: 'Mil' } } };
      return { ...g, kayit: { ...m, ops: operasyonlu ? [...(m['ops'] as Kayit[]), { no: 30, kod: 'BM', ad: 'Son kontrol' }] : [] } };
    }
    // Hammadde kilogramla tutulur ve giriş kontrolü istemez: senaryonun konusu ikisi de değildir.
    const kayit = g['kayit'] as Kayit;
    return { ...g, kayit: { ...kayit, com: { ...(kayit['com'] as Kayit), birim: 'kg' } }, ozet: { ...(g['ozet'] as Kayit), gkk_gerekli: false } };
  };
  const taslak = await i.yaz(acan, yol, govde({ mamul: 'MM-BNZ-00001', yarimamul: 'YM-BNZ-00001', hammadde: 'HM-BNZ-00001' }[tur], 'taslak', null));
  const kod = String(alan(taslak, 'stok_kodu'));
  const onayda = await i.yaz(acan, yol, govde(kod, 'onayda', sayi(taslak, 'surum')));
  return { kimlik, kod, ad, onayla: (kim) => i.dene(kim, yol, govde(kod, 'aktif', sayi(onayda, 'surum'))) };
}

export async function kartAc(k: Kurulum, tur: KartTuru, operasyonlu = true): Promise<{ no: number; kod: string; ad: string }> {
  const { i } = k;
  const { kod, ad, onayla } = await onayaGonder(k, tur, PLANLAMA, operasyonlu);
  const c = await onayla(KALITE);
  if (c.durum !== 200) throw new HazirlikHatasi(`kart onaylanmadı: ${String(c.durum)} ${String(alan(c.govde, 'mesaj'))}`);
  const bulunan = liste(await i.oku(PLANLAMA, `/malzemeler/secim-ara?q=${encodeURIComponent(kod)}`), 'sonuclar').find((s) => alan(s, 'kod') === kod);
  return { no: sayi(bulunan, 'id'), kod, ad };
}

// Onaylanan kartın ilk taslağını sunucunun dakikalık taraması da açar; önce o davrandıysa var olan taslakla sürülür.
async function taslakAc(i: Istemci, mamulNo: number): Promise<number> {
  const yol = `/rota/urunler/${String(mamulNo)}`;
  const c = await i.dene(PLANLAMA, `${yol}/taslak-ac`, { kaynak: { tur: 'kart' } });
  if (c.durum === 200) return sayi(c.govde, 'id');
  const taslak = c.durum === 409 ? liste(await i.oku(PLANLAMA, yol), 'revizyonlar').find((x) => alan(x, 'durum') === 'taslak') : undefined;
  if (taslak === undefined) throw new HazirlikHatasi(`rota taslağı açılamadı: ${String(c.durum)} ${String(alan(c.govde, 'mesaj'))}`);
  return sayi(taslak, 'id');
}

// OP 10 torna, OP 20 freze, OP 30 son kontrol; parça başına 2,5 kg hammadde OP 10'a girer. `op10Karti`: OP 10'un çıktısı statüsüz, kendi
// yarı mamul kartıdır.
export async function parcaKur(k: Kurulum, t: Tesis, { op10Karti = false } = {}): Promise<Parca> {
  const { i, r } = k;
  const mamul = await kartAc(k, 'mamul');
  const hammadde = await kartAc(k, 'hammadde');
  const yarimamul = op10Karti ? await kartAc(k, 'yarimamul') : null;
  const secenek = await i.oku(PLANLAMA, '/rota/secenekler');
  const tip = (kod: string): number => sayi(liste(secenek, 'operasyonTipleri').find((x) => alan(x, 'kod') === kod), 'id');
  const adim = (opNo: number, tipKodu: string, ad: string, makineId: number, giren: number | null): Kayit => ({
    opNo, operasyonTipiId: tip(tipKodu), ad, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: 30, birimSureDk: 3,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: giren === null ? [] : [{ malzemeId: giren, miktar: PARCA_BASI_KG, fireYuzde: 0 }], yanUrunler: [],
  });
  const revizyonId = await taslakAc(i, mamul.no);
  const yol = `/rota/revizyonlar/${String(revizyonId)}`;
  const kayit = await i.yaz(PLANLAMA, `${yol}/kaydet`, {
    surum: sayi(await i.oku(PLANLAMA, yol), 'revizyon', 'surum'), aciklama: r.kod('rota'),
    adimlar: [{ ...adim(10, 'TRN', 'Tornalama', t.torna.makineId, hammadde.no), ...(yarimamul === null ? {} : { ciktiMalzemeId: yarimamul.no }) }, adim(20, 'FRZ', 'Frezeleme', t.freze.makineId, null), adim(30, 'BM', 'Son kontrol', t.kontrol.makineId, null)],
  });
  const gonder = await i.yaz(PLANLAMA, `${yol}/onaya-gonder`, { surum: sayi(kayit, 'surum') });
  await i.yaz(MUDUR, `${yol}/onayla`, { surum: sayi(gonder, 'surum'), yururlugeAl: true });
  return { mamulNo: mamul.no, mamulKod: mamul.kod, mamulAd: mamul.ad, hammaddeNo: hammadde.no, hammaddeKod: hammadde.kod, hammaddeAd: hammadde.ad, revizyonId };
}

// Fason ve istasyonu yazılmamış adımı olan rota (5555): OP 10 torna, OP 20 fason, OP 30 çapak alma, OP 40 son kontrol. Onaysız kalabilir.
export async function milRotasi({ i, r }: Kurulum, mamulNo: number, hammaddeNo: number, t: Tesis, son: 'onayda' | 'yururlukte' = 'yururlukte'): Promise<void> {
  const secenek = await i.oku(PLANLAMA, '/rota/secenekler');
  const adim = (tipKodu: string, kaynak: Kayit | null, ek: Kayit = {}): Kayit => ({
    opNo: null, operasyonTipiId: sayi(liste(secenek, 'operasyonTipleri').find((x) => alan(x, 'kod') === tipKodu), 'id'), ad: tipKodu, kaynak, ayarSuresiDk: 10, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, adaylar: [], bilesenler: [], yanUrunler: [], ...ek,
  });
  const yol = `/rota/revizyonlar/${String(await taslakAc(i, mamulNo))}`;
  const kayit = await i.yaz(PLANLAMA, `${yol}/kaydet`, {
    surum: sayi(await i.oku(PLANLAMA, yol), 'revizyon', 'surum'), aciklama: r.kod('rota'),
    adimlar: [
      adim('TRN', { tur: 'makine', id: t.torna.makineId }, { bilesenler: [{ malzemeId: hammaddeNo, miktar: PARCA_BASI_KG, fireYuzde: 0 }] }), adim('ISI', { tur: 'fason', id: null }, { ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }),
      adim('CPK', null), adim('BM', { tur: 'makine', id: t.kontrol.makineId }),
    ],
  });
  const gonder = await i.yaz(PLANLAMA, `${yol}/onaya-gonder`, { surum: sayi(kayit, 'surum') });
  if (son === 'yururlukte') await i.yaz(MUDUR, `${yol}/onayla`, { surum: sayi(gonder, 'surum'), yururlugeAl: true });
}

export async function firmaAc({ i, r }: Kurulum, tur: 'musteri' | 'tedarikci' | 'fason'): Promise<{ id: number; ad: string }> {
  const ad = r.kod('firma');
  return { id: sayi(await i.yaz(PLANLAMA, '/musteri-tedarikci/firmalar/ekle', { ad, tur: tur === 'musteri' ? 'musteri' : 'tedarikci', ...(tur === 'fason' ? { fason: true } : {}) }), 'firma', 'id'), ad };
}

export async function emriOku(i: Istemci, id: number): Promise<Emir> {
  const e = alan(await i.oku(PLANLAMA, `/adimli-emirler/${String(id)}`), 'emir');
  const isEmirleri = liste(e, 'isEmirleri').slice().sort((x, y) => sayi(x, 'sira') - sayi(y, 'sira'))
    .map((x) => ({ id: sayi(x, 'id'), opNo: sayi(x, 'opNo'), paket: `tmi-ie-${String(sayi(x, 'id'))}` }));
  return { id, no: String(alan(e, 'emirNo')), adet: sayi(e, 'adet'), isEmirleri };
}

// Onaylı siparişe bağlı üretim emri: satış ve planlama adımları Ö1'de tıklanır, öteki senaryoların başlangıcıdır.
export async function emirAc(k: Kurulum, p: Parca, adet: number): Promise<Emir & { siparisId: number; firmaAd: string }> {
  const { i, r, bugun } = k;
  const firma = await firmaAc(k, 'musteri');
  const termin = gunEkle(bugun, 21);
  const sip = await i.yaz(MUDUR, '/siparisler/ekle', siparisGovdesi(firma.id, r.kod('ms'), bugun, termin, p.mamulNo, adet, String(BIRIM_FIYAT)));
  const siparisId = sayi(sip, 'id');
  await i.yaz(MUDUR, `/siparisler/${String(siparisId)}/onayla`, { surum: sayi(sip, 'surum') });
  const siparisSatiriId = sayi(await i.oku(PLANLAMA, `/siparisler/${String(siparisId)}`), 'satirlar', 0, 'id');
  const proje = await i.yaz(PLANLAMA, `/projeler/siparisten/${String(siparisId)}/ac`, { kod: r.kod('p').replace(/-/g, '.'), ad: r.kod('proje'), baslangic: bugun, bitis: termin, aciklama: null });
  const emir = await i.yaz(PLANLAMA, `/rota/revizyonlar/${String(p.revizyonId)}/emre-kopyala`, { adet, teslim: termin, projeId: sayi(proje, 'id'), siparisSatiriId, stoktanRezerve: false });
  return { ...await emriOku(i, sayi(emir, 'uretimEmriId')), siparisId, firmaAd: firma.ad };
}

// Sipariş onayı emri kendisi açar; her senaryonun mamulü kendisinindir, emir ondan bulunur.
export async function mamulunEmri(i: Istemci, mamulNo: number): Promise<Emir> {
  const e = liste(await i.oku(PLANLAMA, '/uretim-emirleri'), 'emirler').find((x) => alan(x, 'malzemeNo') === mamulNo);
  if (e === undefined) throw new HazirlikHatasi(`kart ${String(mamulNo)} için emir yok`);
  return emriOku(i, sayi(e, 'id'));
}

// Canlı plan tektir ve yazımı kilitlidir: yan yana koşan senaryolar sıraya girer, birbirinin sürümünü eskitmez.
let planSirasi: Promise<unknown> = Promise.resolve();
export function planaAl(i: Istemci, emirId: number): Promise<void> {
  const is = planSirasi.then(() => planaYaz(i, emirId));
  planSirasi = is.catch(() => undefined);
  return is;
}

// Emrin bütün işleri plana konur ve plan canlıya alınır; plan bu arada değiştiyse ya da sunucu meşgulse baştan okunur.
async function planaYaz(i: Istemci, emirId: number): Promise<void> {
  let sonRet = '';
  const kur = async (): Promise<boolean> => {
    const canli = await i.oku(PLANLAMA, '/plan');
    const kuyruk = new Map<number, Kayit[]>();
    for (const y of liste(canli, 'yerlesmemis')) {
      if (alan(y, 'uretimEmriId') !== emirId || alan(y, 'kaynak', 'tur') !== 'makine') continue;
      const m = sayi(y, 'kaynak', 'id');
      kuyruk.set(m, [...(kuyruk.get(m) ?? []), { emirNo: alan(y, 'emirNo'), opNo: alan(y, 'opNo'), dondurulmus: false }]);
    }
    if (kuyruk.size === 0) return true;
    const baslangic = new Date(Date.now() + 3_600_000).toISOString();
    const ilerle = async (yol: string, govde: unknown): Promise<unknown> => {
      const c = await i.dene(PLANLAMA, yol, govde);
      if (c.durum === 200) return c.govde;
      if (c.durum === 409 || c.durum === 503) { sonRet = `${yol}: ${String(alan(c.govde, 'mesaj'))}`; return null; }
      throw new HazirlikHatasi(`POST ${yol}: ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 300)}`);
    };
    const yazim = await ilerle('/plan/kuyruklari-yaz', { kuyruklar: [...kuyruk].map(([id, isler]) => ({ kaynak: { tur: 'makine', id }, baslangic, isler })), planSurumu: alan(canli, 'surum') });
    if (yazim === null) return false;
    const taslakId = sayi(yazim, 'taslak');
    const yol = `/plan/senaryolar/${String(taslakId)}`;
    const onayda = await ilerle(`${yol}/onaya-gonder`, { surum: alan(await i.oku(PLANLAMA, `/plan?taslak=${String(taslakId)}`), 'taslak', 'surum') });
    if (onayda === null) return false;
    const taslak = liste(onayda, 'senaryolar').find((x) => alan(x, 'id') === taslakId);
    return await ilerle(`${yol}/canliya-al`, { surum: sayi(taslak, 'surum'), cakismalariKabul: true }) !== null;
  };
  for (let n = 0; n < 8; n += 1) {
    if (await kur()) return;
    await new Promise((c) => { setTimeout(c, 500); });
  }
  throw new HazirlikHatasi(`emir ${String(emirId)} sekiz denemede canlı plana alınamadı (${sonRet})`);
}

// Üretim Hazırlık paketi yayınlar (2189-1 a): yayınlanmamış iş terminale düşmez.
export async function terminaleGonder(i: Istemci, isEmirleri: readonly IsEmri[]): Promise<void> {
  const paketler = liste(await i.oku(PLANLAMA, '/arkon/belgeler/pkgs'), 'belgeler');
  for (const { paket } of isEmirleri) {
    const b = paketler.find((x) => alan(x, 'kimlik') === paket);
    const govde = alan(b, 'govde') as Kayit | undefined;
    if (govde === undefined) throw new HazirlikHatasi(`${paket} Hazırlık'ta yok`);
    if (govde['status'] === 'published') continue;
    const an = Date.now();
    await i.yaz(PLANLAMA, `/arkon/belgeler/pkgs/${paket}/yaz`, { govde: { ...govde, status: 'published', version: 1, publishedAt: an, updatedAt: an }, taban: alan(b, 'surum') ?? null, kaynak: 'tiklama' });
  }
}

// Hammadde lotu siparişsiz kabulle istasyona girer; `istasyonId` yoksa kabul alanında kalır.
export async function hammaddeGir({ i, r }: Kurulum, p: Parca, kg: number, istasyonId: number | null): Promise<void> {
  const konumId = istasyonId === null ? null : await istasyonKonumu(i, istasyonId);
  const kabul = await i.yaz(DEPO, '/stok/mal-kabul', {
    tur: 'diger', irsaliyeNo: r.kod('irs').slice(0, 30),
    satirlar: [{ malzemeId: p.hammaddeNo, miktar: String(kg), ...(konumId === null ? {} : { konumId }), parti: { tedarikciPartiNo: r.kod('tp').slice(0, 30), dokumNo: null, sertifikaNo: null } }],
  });
  for (const s of gkkBekleyenleri(await i.oku(KALITE, '/kalite-merkezi/giris/bekleyenler'), String(alan(kabul, 'belge', 'no')))) {
    await i.yaz(KALITE, `/kalite-merkezi/giris/${String(s.satirId)}/gkk`, { kabul: s.miktar, hatali: '0' });
  }
}

// İstasyonun stok yeri açılışta kendiliğinden kurulur; kodu istasyonun kimliğidir.
export async function istasyonKonumu(i: Istemci, istasyonId: number): Promise<number> {
  const kod = `IST-${String(istasyonId)}`;
  const k = liste(await i.oku(DEPO, `/stok/konumlar?tur=istasyon&metin=${kod}`), 'satirlar').find((x) => alan(x, 'kod') === kod);
  if (k === undefined) throw new HazirlikHatasi(`${kod} stok yeri yok`);
  return sayi(k, 'id');
}

// Ö1 dışındaki senaryoların başlangıcı: sipariş onaylı, emir canlı planda ve terminalde, hammadde tornada.
// `ekle` emir açıldıktan sonra, plana ve terminale gitmeden önce koşar (Z1'in ek adımı).
export async function terminaldeEmir(k: Kurulum, t: Tesis, adet: number, ekle?: (emirId: number) => Promise<void>): Promise<{ parca: Parca; emir: Awaited<ReturnType<typeof emirAc>> }> {
  const parca = await parcaKur(k, t);
  return { parca, emir: await parcaninEmri(k, t, parca, adet, ekle) };
}

export async function parcaninEmri(k: Kurulum, t: Tesis, parca: Parca, adet: number, ekle?: (emirId: number) => Promise<void>): ReturnType<typeof emirAc> {
  const acilan = await emirAc(k, parca, adet);
  await ekle?.(acilan.id);
  const emir = ekle === undefined ? acilan : { ...acilan, ...await emriOku(k.i, acilan.id) };
  await planaAl(k.i, emir.id);
  await terminaleGonder(k.i, emir.isEmirleri);
  await hammaddeGir(k, parca, adet * PARCA_BASI_KG, k.lotAkisi === true ? null : t.torna.id);
  if (k.lotAkisi === true) await lotlaVer(k, parca, emir, adet * PARCA_BASI_KG, t.torna.id);
  return emir;
}

// Kabul alanındaki hammadde emre verilir ve istasyonda teslim alınır; emrin üretim lotu bu verişte doğar. Doğmadıysa senaryo koşmaz:
// eski akışta geçen iş lot akışının sonucu sayılmaz.
async function lotlaVer({ i }: Kurulum, p: Parca, emir: Emir, kg: number, istasyonId: number): Promise<void> {
  const b = liste(await i.oku(DEPO, `/stok/malzemeler/${String(p.hammaddeNo)}`), 'bakiyeler')
    .find((x) => alan(x, 'statuId') === null && !String(alan(x, 'konumKod')).startsWith('IST-') && Number(alan(x, 'miktar')) === kg);
  if (b === undefined) throw new HazirlikHatasi(`${p.hammaddeKod}: kabul alanında ${String(kg)} kg yok`);
  const teslim = await i.yaz(DEPO, '/stok/teslimler/gonder', {
    malzemeId: p.hammaddeNo, miktar: String(kg), partiId: alan(b, 'partiId'), statuId: null, kaynak: { konumId: sayi(b, 'konumId') }, hedef: { istasyonId },
    uretimEmriId: emir.id, isEmriId: emir.isEmirleri[0]?.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
  });
  await i.yaz('ornek.operator1', `/stok/teslimler/${String(sayi(teslim, 'teslim', 'id'))}/teslim-al`, { surum: sayi(teslim, 'teslim', 'surum'), alinan: String(kg) });
  if (!liste(await i.oku(DEPO, '/stok/uretim-lotlari'), 'lotlar').some((x) => alan(x, 'uretimEmriId') === emir.id)) throw new HazirlikHatasi(`${emir.no} üretim lotu akışına girmedi`);
}

// Kayıtlı tablet: yönetici cihazı ortak cihaz olarak kaydeder, cihazın çerezi tarayıcıya konur. Kayıtsız cihaz kuyruğu yalnız bellekte tutar.
export async function ortakCihazCerezi(playwright: PlaywrightWorkerArgs['playwright'], ad: string): Promise<Cookie[]> {
  const c = await playwright.request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
  try {
    const once = new Set((await c.storageState()).cookies.map((x) => x.name));
    const cevap = await c.post('/api/oturum/ortak-cihazlar', { data: { ad }, headers: { 'istek-kimligi': randomUUID() } });
    if (!cevap.ok()) throw new HazirlikHatasi(`ortak cihaz kaydı: ${String(cevap.status())} ${(await cevap.text()).slice(0, 200)}`);
    const yeni = (await c.storageState()).cookies.filter((x) => !once.has(x.name));
    if (yeni.length === 0) throw new HazirlikHatasi('ortak cihaz kaydı çerez vermedi');
    return yeni;
  } finally { await c.dispose(); }
}
