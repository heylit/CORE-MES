import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { lotAkisiOku } from '../ayar.ts';
import { lotlaKayit, sorulanLot } from '../lot-akisi.ts';
import { girisKontroluKabul } from '../ortak-adimlar.ts';
import { senaryo } from '../senaryo.ts';
import type { Cevap, SenaryoBaglami } from '../senaryo.ts';
import { ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { Hesap } from '../../hesaplar.ts';

// S1 üretim akışı (akış A): sipariş -> malzeme ve rota -> emir ve iş emirleri -> plan -> Arkon sayımı -> ilk parça -> stok girişi -> sevk.
// Gövdeler sunucu/akis-sagligi.test.ts'deki kanıtlı akıştan; burada göçün verdiği örnek hesaplarla, HTTP üzerinden koşar.
// Satış hesabı yok: siparişi planlama açar, fiyatı ve onayı müdür verir (siparisler.yaz ve siparisler.onayla rol matrisinde).
const PLANLAMA: Hesap = 'ornek.planlama';
const MUDUR: Hesap = 'ornek.mudur';
const KALITE: Hesap = 'ornek.kalite';
const OPERATOR: Hesap = 'ornek.operator1';
const DEPO: Hesap = 'ornek.depo';
const FINANS: Hesap = 'ornek.muhasebe';
const FATURA_IADESI = 'gelen bir adedin iade faturasını kes';

type Kayit = Record<string, unknown>;

const KOPYA = 3;

const nesne = (d: unknown): Kayit | null => (typeof d === 'object' && d !== null && !Array.isArray(d) ? (d as Kayit) : null);

export function alan(d: unknown, ...yol: (string | number)[]): unknown {
  let x = d;
  for (const a of yol) {
    if (typeof a === 'number') x = Array.isArray(x) ? x[a] : undefined;
    else x = nesne(x)?.[a];
  }
  return x;
}

// Cevap beklenen biçimde değilse senaryo o kopyada durur; çatı bunu "senaryo" adımı düştü diye kaydeder.
export function sayi(d: unknown, ...yol: (string | number)[]): number {
  const x = alan(d, ...yol);
  if (typeof x !== 'number') throw new Error(`Cevapta ${yol.join('.')} sayı değil: ${JSON.stringify(x) ?? 'yok'}`);
  return x;
}

export function liste(d: unknown, ...yol: (string | number)[]): unknown[] {
  const x = alan(d, ...yol);
  if (!Array.isArray(x)) throw new Error(`Cevapta ${yol.join('.')} liste değil`);
  return x;
}

// Gün ve kopya koda girer: ayrı rastgele akışlar aynı heceyi ve sırayı üretebilir; benzersiz alanlar (nokta adı, kart kimliği) çakışmasın.
export const kod = (b: Pick<SenaryoBaglami, 'rastgele' | 'gun' | 'kopya'>, tur: string): string =>
  b.rastgele.kod(`${tur}${String(b.gun)}k${String(b.kopya)}`);

// Tarih alanları günlere yayılır; saat ileri alınmaz (ay-benzetimi Aşama 1).
export function gunEkle(tarih: string, gun: number): string {
  const d = new Date(`${tarih}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
}

export type KartTuru = 'hammadde' | 'mamul' | 'yarimamul';
// Aynı ölçü ve kalitede ikinci hammadde kartı gerekçe ister; robotun her kopyası kendi kartını açar.
const MUKERRER_GEREKCESI = 'Test robotunun kendi hammadde kartı';

// Malzeme sihirbazının zorunlu alanları: hammaddede aile, kalite ve ölçü; mamulde ad ve operasyonlar.
const IKI_OPERASYON = [{ no: 10, kod: 'TRN', ad: 'Torna (CNC)' }, { no: 20, kod: 'FRZ', ad: 'Freze (CNC)' }];
export function kartGovdesi(tur: KartTuru, kimlik: string, kod: string, ad: string, durum: string, surum: number | null, ops: readonly Kayit[] = IKI_OPERASYON): Kayit {
  const ozel = tur === 'hammadde'
    ? { grade: 'S235', form: 'cubuk', dims: { d: 50, l: 6000 } }
    : { g: { ad }, ops };
  return {
    kayit: { id: kimlik, tur, fam: 'metal', com: { kod, ad, birim: 'adet' }, onay: { durum }, ...ozel },
    ozet: { stok_kodu: kod, tur, onay_durumu: durum, benzersiz_anahtar: `${tur}|benzetim|${kimlik}`, mukerrer_gerekcesi: tur === 'hammadde' ? MUKERRER_GEREKCESI : null },
    surum,
  };
}

export interface RotaMakinesi { makineId: number; istasyonId: number; istasyonKod: string }

export function rotaAdimi(opNo: number, operasyonTipiId: number, ad: string, makineId: number, giren: number | null, girenMiktar = 1): Kayit {
  return {
    opNo, operasyonTipiId, ad, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: 30, birimSureDk: 3,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: giren === null ? [] : [{ malzemeId: giren, miktar: girenMiktar, fireYuzde: 0 }], yanUrunler: [],
  };
}

export function siparisGovdesi(firmaId: number, musteriSiparisNo: string, bugun: string, termin: string, malzemeNo: number, adet: number, birimFiyat: string | null): Kayit {
  return {
    firmaId, musteriSiparisNo, siparisTarihi: bugun, termin, kdvOrani: '20', odemeKosulu: null, aciklama: null,
    satirlar: [{ malzemeNo, miktar: String(adet), birimFiyat, termin: null, aciklama: null }],
  };
}

// Bir tezgâhta aynı anda tek iş çalışır (Arkon "makine dolu"); örnek verideki tezgâhlarda örnek emirler açık kalır. Bu yüzden koşu
// kendi tezgâhlarını bir kez açar: her kopyaya bir torna ve bir freze. Operatöre yetkinlik verilir, var olanlar korunur.
const TEZGAH_KURULUMU = new WeakMap<object, Promise<RotaMakinesi[][] | null>>();

export function yetkinlikBirlesimi(yetkinlikler: unknown, kisiId: number, yeniler: readonly number[]): number[] {
  const kayit = Array.isArray(alan(yetkinlikler, 'yetkinlikler'))
    ? liste(yetkinlikler, 'yetkinlikler').find((y) => alan(y, 'kisiId') === kisiId)
    : undefined;
  const eski = alan(kayit, 'istasyonIdleri');
  const var_ = Array.isArray(eski) ? eski.filter((x): x is number => typeof x === 'number') : [];
  return [...new Set([...var_, ...yeniler])].sort((x, y) => x - y);
}

// ADR 0018: plan sunucu motoruyla dizilir; motor vardiyası tanımsız tezgâha yer vermez. Müdür iş merkezine her gün bir vardiya açar.
export async function haftayiKur(b: SenaryoBaglami, isMerkeziId: number): Promise<boolean> {
  const vardiyaAdi = kod(b, 'vardiya');
  const vardiya = await b.bekle(MUDUR, 'vardiya aç', 'POST', '/api/vardiyalar', 200, { ad: vardiyaAdi, baslangic: '08:00', bitis: '18:00', molalar: [], aktif: true });
  if (vardiya === null) return false;
  const vardiyaId = sayi(liste(vardiya, 'vardiyalar').find((v) => alan(v, 'ad') === vardiyaAdi), 'id');
  for (let gun = 1; gun <= 7; gun += 1) {
    if (await b.bekle(MUDUR, 'iş merkezinin haftasını kur', 'POST', '/api/vardiya-matrisi/degistir', 200, { isMerkeziId, gun, vardiyaId, acik: true }) === null) return false;
  }
  return true;
}

// Onaylanan kartın ilk taslağını sunucunun dakikalık taraması da açar. O araya girerse açma 409 alır; ekrandaki gibi açık taslakla sürülür.
// Yalnız bu ret nedeni beklenir ve taslak gerçekten aranır.
export async function rotaTaslagiAc(b: SenaryoBaglami, urunNo: number): Promise<number | null> {
  const yol = `/api/rota/urunler/${String(urunNo)}`;
  const kutu: { id: number | null; acik: boolean } = { id: null, acik: false };
  await b.adim(PLANLAMA, 'rota taslağı aç', async () => {
    const c = await b.rol(PLANLAMA).istek('POST', `${yol}/taslak-ac`, { kaynak: { tur: 'kart' } });
    const ortak = { yontem: 'POST', yol: `${yol}/taslak-ac`, beklenen: '200 ya da açık taslak 409', gelen: String(c.durum) };
    if (c.durum === 200) { kutu.id = sayi(c.govde, 'id'); return ortak; }
    kutu.acik = c.durum === 409 && String(alan(c.govde, 'mesaj')).includes('açık bir revizyonu var');
    return kutu.acik ? { ...ortak, ileti: 'Taslağı sunucunun taraması açtı.' } : { ...ortak, sonuc: 'dustu', ileti: JSON.stringify(c.govde) };
  });
  if (!kutu.acik) return kutu.id;
  const urun = await b.bekle(PLANLAMA, 'açık rota taslağını bul', 'GET', yol, 200);
  return urun === null ? null : sayi(liste(urun, 'revizyonlar').find((r) => alan(r, 'durum') === 'taslak'), 'id');
}

async function tezgahlariKur(b: SenaryoBaglami, kopyaSayisi: number): Promise<RotaMakinesi[][] | null> {
  const im = await b.bekle(MUDUR, 'iş merkezi aç', 'POST', '/api/is-merkezleri', 200, { kod: kod(b, 'im'), ad: kod(b, 'merkez'), aciklama: null });
  if (im === null) return null;
  const ciftler: RotaMakinesi[][] = [];
  for (let k = 0; k < kopyaSayisi; k += 1) {
    const cift: RotaMakinesi[] = [];
    for (const tur of ['torna', 'freze']) {
      const ist = await b.bekle(MUDUR, `${tur} istasyonu aç`, 'POST', '/api/istasyonlar', 200,
        { kod: kod(b, 'ist'), ad: kod(b, tur), isMerkeziId: sayi(im, 'id'), tip: 'talasli', uretimAlani: true });
      if (ist === null) return null;
      const mak = await b.bekle(MUDUR, `${tur} tezgâhı aç`, 'POST', '/api/makineler', 200, { kod: kod(b, 'mak'), ad: kod(b, 'tezgah'), istasyonId: sayi(ist, 'id') });
      if (mak === null) return null;
      cift.push({ makineId: sayi(mak, 'id'), istasyonId: sayi(ist, 'id'), istasyonKod: String(alan(ist, 'kod')) });
    }
    ciftler.push(cift);
  }
  if (!await haftayiKur(b, sayi(im, 'id'))) return null;
  if (!(await planlamaKaydi(b))) return null;
  const oturum = await b.bekle(OPERATOR, 'operatör oturumu', 'GET', '/api/oturum', 200);
  const yetkinlik = await b.bekle(MUDUR, 'yetkinlikleri oku', 'GET', '/api/kisi-yetkinlikleri', 200);
  if (oturum === null || yetkinlik === null) return null;
  const kisiId = sayi(oturum, 'kullanici', 'id');
  const istasyonIdleri = yetkinlikBirlesimi(yetkinlik, kisiId, ciftler.flat().map((t) => t.istasyonId));
  if (await b.bekle(MUDUR, 'operatöre yetkinlik ver', 'POST', `/api/kisi-yetkinlikleri/${String(kisiId)}/belirle`, 200, { istasyonIdleri }) === null) return null;
  return ciftler;
}

async function tezgahCifti(b: SenaryoBaglami, kopyaSayisi: number): Promise<RotaMakinesi[] | null> {
  let kurulum = TEZGAH_KURULUMU.get(b.rol);
  if (kurulum === undefined) {
    kurulum = tezgahlariKur(b, kopyaSayisi);
    TEZGAH_KURULUMU.set(b.rol, kurulum);
  }
  const ciftler = await kurulum;
  return ciftler?.[(b.kopya - 1) % ciftler.length] ?? null;
}

// Sunucu motoru planlama sayfasının çalışma kaydı olmadan plan kurmaz (ADR 0018). Kayıt yoksa planlamacı boş çalışmayı bir kez kaydeder;
// varsa (örnek veri, önceki koşu ya da sayfa) üstüne yazılmaz: 409 doğru davranıştır.
export const PLANLAMA_KAYDI = 'recete-rota-motoru-v1:planlama';
export function bosPlanlamaCalismasi(bugun: string): Kayit {
  return {
    surum: 2, rrSavedAt: null, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
    w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
    D: { meta: { ad: 'Benzetim', baslangic: bugun }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
  };
}
async function planlamaKaydi(b: SenaryoBaglami): Promise<boolean> {
  const yol = '/api/plan/planlama-kayitlari/yaz';
  return b.adim(PLANLAMA, 'planlama çalışmasını kaydet', async () => {
    const c = await b.rol(PLANLAMA).istek('POST', yol, { anahtar: PLANLAMA_KAYDI, bicim: 'json', beklenenSurum: null, deger: bosPlanlamaCalismasi(tesisGunu(Date.now())) });
    const ortak = { yontem: 'POST', yol, beklenen: '200 ya da 409', gelen: String(c.durum) };
    if (c.durum === 200) return ortak;
    if (c.durum === 409) return { ...ortak, ileti: 'Çalışma kaydı zaten var; üstüne yazılmadı.' };
    return { ...ortak, sonuc: 'dustu', ileti: JSON.stringify(c.govde) };
  });
}

// Arkon kayıt ucu reddi 200 ile döner; reddedilen satır varsa adım düşer.
export async function arkonKaydi(b: SenaryoBaglami, ad: string, tur: 'events' | 'counts', satir: Kayit): Promise<boolean> {
  const yol = `/api/arkon/kayitlar/${tur}/ekle`;
  return b.adim(OPERATOR, ad, async () => {
    const gonder = (x: Kayit): Promise<Cevap> => b.rol(OPERATOR).istek('POST', yol, { satirlar: [x], kaynak: 'y1' });
    let c = await gonder(satir);
    const lot = lotAkisiOku() ? await sorulanLot(String(alan(c.govde, 'reddedilen', 0, 'ileti') ?? ''), 0, async (y) => (await b.rol(DEPO).istek('GET', y)).govde) : null;
    if (lot !== null) c = await gonder(lotlaKayit(satir, lot));
    const ortak = { yontem: 'POST', yol, beklenen: '200, reddedilen boş', gelen: String(c.durum) };
    const red = alan(c.govde, 'reddedilen');
    if (c.durum !== 200) return { ...ortak, sonuc: 'dustu', ileti: JSON.stringify(c.govde) };
    if (!Array.isArray(red) || red.length > 0) return { ...ortak, gelen: '200, reddedildi', sonuc: 'dustu', ileti: JSON.stringify(red) };
    return ortak;
  });
}

// Kartı planlama yazar ve onaya gönderir, kalite onaylar; kart numarası aramadan okunur.
export async function kartAc(b: SenaryoBaglami, tur: KartTuru, ops?: readonly Kayit[]): Promise<number | null> {
  const kimlik = kod(b, 'kart').toLowerCase();
  const ad = kod(b, tur === 'mamul' ? 'parca' : 'cubuk');
  const yol = `/api/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
  // Stok kodunu sunucu verir; istemci yalnız öneki (tür-grup) gönderir.
  const taslak = await b.bekle(PLANLAMA, `${tur} kartı taslak`, 'POST', yol, 200, kartGovdesi(tur, kimlik, tur === 'mamul' ? 'MM-BNZ-00001' : 'HM-BNZ-00001', ad, 'taslak', null, ops));
  if (taslak === null) return null;
  const stokKodu = String(alan(taslak, 'stok_kodu'));
  const onayda = await b.bekle(PLANLAMA, `${tur} kartı onaya gönder`, 'POST', yol, 200, kartGovdesi(tur, kimlik, stokKodu, ad, 'onayda', sayi(taslak, 'surum'), ops));
  if (onayda === null) return null;
  if (await b.bekle(KALITE, `${tur} kartını onayla`, 'POST', yol, 200, kartGovdesi(tur, kimlik, stokKodu, ad, 'aktif', sayi(onayda, 'surum'), ops)) === null) return null;
  const arama = await b.bekle(PLANLAMA, `${tur} kartını ara`, 'GET', `/api/malzemeler/secim-ara?q=${encodeURIComponent(stokKodu)}`, 200);
  if (arama === null) return null;
  const bulunan = liste(arama, 'sonuclar').find((s) => alan(s, 'kod') === stokKodu);
  if (bulunan === undefined) throw new Error(`${stokKodu} aramada bulunamadı`);
  return sayi(bulunan, 'id');
}

type PlanSonucu = 'tamam' | 'eski' | 'dustu';
// Aynı canlı plandan açılmış öteki taslaklar, biri canlıya alınınca kapanır; sunucu bunu yalnız iletiyle söyler (onayda ve canlıya almada).
const KAPANAN_TASLAK = /canlı planla yeni taslak açın|^Senaryo kapanmış/;
const eskiSurumMu = (c: Cevap): boolean => c.durum === 409
  && (alan(c.govde, 'ayrinti', 'neden') === ESKI_SURUM_NEDENI || KAPANAN_TASLAK.test(String(alan(c.govde, 'mesaj'))));

// Plan yazması: 200 ilerler, eski sürüm 409'u baştan okutur, başka her cevap düşer. Eski sürüm nedeni ayrıca aranır; yoksa "onayda değil"
// gibi kural retleri de eşzamanlılık sanılır ve plan hiç canlıya alınmadan akış yeşil görünür.
async function planYaz(b: SenaryoBaglami, ad: string, yol: string, govde: unknown): Promise<{ sonuc: PlanSonucu; govde: unknown }> {
  const kutu: { sonuc: PlanSonucu; govde: unknown } = { sonuc: 'dustu', govde: null };
  await b.adim(PLANLAMA, ad, async () => {
    const c = await b.rol(PLANLAMA).istek('POST', yol, govde);
    const ortak = { yontem: 'POST', yol, beklenen: '200 ya da eski sürüm 409', gelen: String(c.durum) };
    if (c.durum === 200) { kutu.sonuc = 'tamam'; kutu.govde = c.govde; return ortak; }
    if (eskiSurumMu(c)) { kutu.sonuc = 'eski'; return { ...ortak, ileti: 'Aynı anda başka kopya planı değiştirdi (sürüm denetimi); baştan okunur.' }; }
    return { ...ortak, sonuc: 'dustu', ileti: JSON.stringify(c.govde) };
  });
  return kutu;
}

// Planlama sayfasının "Planı kur"u (ADR 0018): emrin yerleşmemiş işleri rotadaki makinelerin kuyruğuna yazılır, saati sunucu motoru verir;
// taslak onaya gönderilir ve canlıya alınır (dört göz varsayılan kapalı, gönderen kendisi alır).
async function planiBirKezKur(b: SenaryoBaglami, emirId: number): Promise<PlanSonucu> {
  const canli = await b.bekle(PLANLAMA, 'planı oku', 'GET', '/api/plan', 200);
  if (canli === null) return 'dustu';
  const kuyruk = new Map<number, Kayit[]>();
  for (const y of liste(canli, 'yerlesmemis')) {
    if (alan(y, 'uretimEmriId') !== emirId || alan(y, 'kaynak', 'tur') !== 'makine') continue;
    const m = sayi(y, 'kaynak', 'id');
    kuyruk.set(m, [...(kuyruk.get(m) ?? []), { emirNo: alan(y, 'emirNo'), opNo: alan(y, 'opNo'), dondurulmus: false }]);
  }
  const baslangic = new Date(Date.now() + 3_600_000).toISOString();
  const yazim = await planYaz(b, 'emrin işlerini kuyruğa yaz', '/api/plan/kuyruklari-yaz', {
    kuyruklar: [...kuyruk].map(([id, isler]) => ({ kaynak: { tur: 'makine', id }, baslangic, isler })), planSurumu: alan(canli, 'surum'),
  });
  if (yazim.sonuc !== 'tamam') return yazim.sonuc;
  const taslakId = sayi(yazim.govde, 'taslak');
  const plan = await b.bekle(PLANLAMA, 'plan taslağını oku', 'GET', `/api/plan?taslak=${String(taslakId)}`, 200);
  if (plan === null) return 'dustu';
  const yerlesen = liste(plan, 'yerlesimler').filter((y) => alan(y, 'uretimEmriId') === emirId).length;
  if (!(await b.adim(PLANLAMA, 'emrin iki işi planda', () => Promise.resolve(
    { beklenen: '2', gelen: String(yerlesen), ...(yerlesen === 2 ? {} : { sonuc: 'dustu' as const }) })))) return 'dustu';
  const yol = `/api/plan/senaryolar/${String(taslakId)}`;
  const onayda = await planYaz(b, 'planı onaya gönder', `${yol}/onaya-gonder`, { surum: alan(plan, 'taslak', 'surum') });
  if (onayda.sonuc !== 'tamam') return onayda.sonuc;
  const taslak = liste(onayda.govde, 'senaryolar').find((x) => alan(x, 'id') === taslakId);
  const alindi = await planYaz(b, 'planı canlıya al', `${yol}/canliya-al`, { surum: sayi(taslak, 'surum'), cakismalariKabul: true });
  if (alindi.sonuc !== 'tamam') return alindi.sonuc;
  // Uç 200 dese de sayılmaz: iş herkesin gördüğü canlı planda aranır.
  const canliPlan = await b.bekle(PLANLAMA, 'canlı planı oku', 'GET', '/api/plan', 200);
  const canlida = canliPlan === null ? 0 : liste(canliPlan, 'yerlesimler').filter((y) => alan(y, 'uretimEmriId') === emirId).length;
  return await b.adim(PLANLAMA, 'emrin iki işi canlı planda', () => Promise.resolve(
    { beklenen: '2', gelen: String(canlida), ...(canlida === 2 ? {} : { sonuc: 'dustu' as const }) })) ? 'tamam' : 'dustu';
}

// Plan ortaktır: aynı gün öteki kopyalar da kuyruk yazar ve canlıya alır. Planlamacı eski sürüm iletisinde sayfayı yeniler ve yeniden kurar.
export const PLAN_DENEMESI = 8;
async function plandaYerlestir(b: SenaryoBaglami, emirId: number): Promise<boolean> {
  for (let i = 0; i < PLAN_DENEMESI; i += 1) {
    const s = await planiBirKezKur(b, emirId);
    if (s !== 'eski') return s === 'tamam';
  }
  return b.adim(PLANLAMA, 'plan sonunda canlıya alındı', () => Promise.resolve(
    { sonuc: 'dustu', beklenen: '200', gelen: `${String(PLAN_DENEMESI)} kez eski sürüm`, ileti: 'Planlamacı yenileyip yeniden denese de planı canlıya alamadı.' }));
}

export async function uretimAkisi(b: SenaryoBaglami, bugun: string): Promise<void> {
  const r = b.rastgele;
  const adet = r.aralik(5, 40);
  const termin = gunEkle(bugun, 20 + b.gun);

  const firma = await b.bekle(PLANLAMA, 'müşteri firma aç', 'POST', '/api/musteri-tedarikci/firmalar/ekle', 200, { ad: kod(b, 'firma'), tur: 'musteri' });
  if (firma === null) return;
  const firmaId = sayi(firma, 'firma', 'id');

  const mamulNo = await kartAc(b, 'mamul');
  if (mamulNo === null) return;
  const hammaddeNo = await kartAc(b, 'hammadde');
  if (hammaddeNo === null) return;

  const tezgah = await tezgahCifti(b, KOPYA);
  if (tezgah === null) return;
  const secenek = await b.bekle(PLANLAMA, 'rota seçenekleri', 'GET', '/api/rota/secenekler', 200);
  if (secenek === null) return;
  const tip = (k: string): number => {
    const t = liste(secenek, 'operasyonTipleri').find((x) => alan(x, 'kod') === k);
    return sayi(t, 'id');
  };

  const revId = await rotaTaslagiAc(b, mamulNo);
  if (revId === null) return;
  const revOku = await b.bekle(PLANLAMA, 'rota taslağını oku', 'GET', `/api/rota/revizyonlar/${String(revId)}`, 200);
  if (revOku === null) return;
  const kayit = await b.bekle(PLANLAMA, 'rotayı kaydet', 'POST', `/api/rota/revizyonlar/${String(revId)}/kaydet`, 200, {
    surum: sayi(revOku, 'revizyon', 'surum'), aciklama: kod(b, 'rota'),
    adimlar: [rotaAdimi(10, tip('TRN'), 'Tornalama', tezgah[0]?.makineId ?? 0, hammaddeNo),
      rotaAdimi(20, tip('FRZ'), 'Frezeleme', tezgah[1]?.makineId ?? 0, null)],
  });
  if (kayit === null) return;
  const gonder = await b.bekle(PLANLAMA, 'rotayı onaya gönder', 'POST', `/api/rota/revizyonlar/${String(revId)}/onaya-gonder`, 200, { surum: sayi(kayit, 'surum') });
  if (gonder === null) return;
  if (await b.bekle(MUDUR, 'rotayı onayla, yürürlüğe al', 'POST', `/api/rota/revizyonlar/${String(revId)}/onayla`, 200,
    { surum: sayi(gonder, 'surum'), yururlugeAl: true }) === null) return;

  const msNo = kod(b, 'ms');
  const sip = await b.bekle(PLANLAMA, 'satış siparişi aç', 'POST', '/api/siparisler/ekle', 200, siparisGovdesi(firmaId, msNo, bugun, termin, mamulNo, adet, null));
  if (sip === null) return;
  const sipId = sayi(sip, 'id');
  const fiyat = String(r.aralik(50, 900));
  const gu = await b.bekle(MUDUR, 'sipariş fiyatını gir', 'POST', `/api/siparisler/${String(sipId)}/guncelle`, 200,
    { ...siparisGovdesi(firmaId, msNo, bugun, termin, mamulNo, adet, fiyat), surum: sayi(sip, 'surum') });
  if (gu === null) return;
  if (await b.bekle(MUDUR, 'siparişi onayla', 'POST', `/api/siparisler/${String(sipId)}/onayla`, 200, { surum: sayi(gu, 'surum') }) === null) return;
  const sipOku = await b.bekle(PLANLAMA, 'siparişi oku', 'GET', `/api/siparisler/${String(sipId)}`, 200);
  if (sipOku === null) return;
  const sipSatir = sayi(sipOku, 'satirlar', 0, 'id');

  const proje = await b.bekle(PLANLAMA, 'siparişten proje aç', 'POST', `/api/projeler/siparisten/${String(sipId)}/ac`, 200,
    { kod: kod(b, 'p').replace(/-/g, '.'), ad: kod(b, 'proje'), baslangic: bugun, bitis: termin, aciklama: null });
  if (proje === null) return;

  const emir = await b.bekle(PLANLAMA, 'rotadan üretim emri aç', 'POST', `/api/rota/revizyonlar/${String(revId)}/emre-kopyala`, 200,
    { adet, teslim: termin, projeId: sayi(proje, 'id'), siparisSatiriId: sipSatir, stoktanRezerve: false });
  if (emir === null) return;
  const emirId = sayi(emir, 'uretimEmriId');
  const emirOku = await b.bekle(PLANLAMA, 'emri ve iş emirlerini oku', 'GET', `/api/adimli-emirler/${String(emirId)}`, 200);
  if (emirOku === null) return;
  const isEmirleri = liste(emirOku, 'emir', 'isEmirleri').slice().sort((x, y) => sayi(x, 'sira') - sayi(y, 'sira')).map((x) => sayi(x, 'id'));
  if (isEmirleri.length !== 2) throw new Error(`İki iş emri bekleniyordu, ${String(isEmirleri.length)} geldi`);

  // Hammadde: depo siparişsiz kabul eder ("diğer"), emre sarf eder. Satın alma akışı S2'dedir.
  const kabul = await b.bekle(DEPO, 'hammadde kabul', 'POST', '/api/stok/mal-kabul', 200, {
    tur: 'diger', irsaliyeNo: kod(b, 'irs').slice(0, 30),
    satirlar: [{ malzemeId: hammaddeNo, miktar: String(adet), parti: { tedarikciPartiNo: kod(b, 'tp').slice(0, 30), dokumNo: null, sertifikaNo: null } }],
  });
  if (kabul === null) return;
  if (!(await girisKontroluKabul(b, kabul))) return;
  const hm = await b.bekle(DEPO, 'hammadde bakiyesi', 'GET', `/api/stok/malzemeler/${String(hammaddeNo)}`, 200);
  const hmParti = await b.bekle(DEPO, 'hammadde partisi', 'GET', `/api/stok/partiler?malzemeId=${String(hammaddeNo)}`, 200);
  if (hm === null || hmParti === null) return;
  const konum = liste(hm, 'bakiyeler').find((x) => Number(alan(x, 'miktar')) > 0);
  if (await b.bekle(DEPO, 'hammaddeyi emre sarf et', 'POST', '/api/stok/cikis', 200, {
    malzemeId: hammaddeNo, konumId: sayi(konum, 'konumId'), partiId: sayi(hmParti, 'satirlar', 0, 'id'), miktar: String(adet),
    cikisNedeni: 'uretime_sarf', uretimEmriId: emirId, aciklama: null,
  }) === null) return;

  // İş, emre çıkan lotla açılan refakat kartı okutularak başlar (3337-2 a).
  const kart = await b.bekle(DEPO, 'refakat kartı aç', 'POST', '/api/stok/refakat-partileri/ac', 200, { uretimEmriId: emirId, partiId: sayi(hmParti, 'satirlar', 0, 'id') });
  if (kart === null) return;
  const refakatPartisiId = sayi(kart, 'refakat', 'id');

  if (!(await plandaYerlestir(b, emirId))) return;

  // Üretim Hazırlık paketi yayınlar (2189-1 a): yayınlanmamış iş terminalden başlatılmaz.
  const paketler = await b.bekle(PLANLAMA, 'Hazırlık paketlerini oku', 'GET', '/api/arkon/belgeler/pkgs', 200);
  if (paketler === null) return;
  for (const ie of isEmirleri) {
    const pkgId = `tmi-ie-${String(ie)}`;
    const govde = alan(liste(paketler, 'belgeler').find((x) => alan(x, 'kimlik') === pkgId), 'govde');
    if (typeof govde !== 'object' || govde === null) throw new Error(`${pkgId} Hazırlık'ta yok`);
    if (await b.bekle(PLANLAMA, `${pkgId}: Hazırlık'ta yayınla`, 'POST', `/api/arkon/belgeler/pkgs/${pkgId}/yaz`, 200, {
      taban: null, govde: { ...govde, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1',
    }) === null) return;
  }

  for (const [i, ie] of isEmirleri.entries()) {
    const machine = tezgah[i]?.istasyonKod;
    const pkgId = `tmi-ie-${String(ie)}`;
    const op = `iş emri ${String(i + 1)}`;
    if (!(await arkonKaydi(b, `${op}: başlat`, 'events', { cid: kod(b, 'cid'), pkgId, state: 'running', machine, refakatPartisiId }))) return;
    if (!(await arkonKaydi(b, `${op}: sağlam sayım`, 'counts', { cid: kod(b, 'cid'), pkgId, kind: 'good', delta: adet, machine }))) return;
    // Her talaşlı adımın ilk parçası kendi onayını ister ve onay adım bitmeden gelir (744 a).
    if (await b.bekle(KALITE, `${op}: ilk parça onayı`, 'POST', `/api/kalite-merkezi/ilk-parca/${String(emirId)}/karar`, 200, { karar: 'onay', isEmriId: ie, gerekce: 'Benzetim: kontrol planı yok' }) === null) return;
    if (!(await arkonKaydi(b, `${op}: bitir`, 'events', { cid: kod(b, 'cid'), pkgId, state: 'done', machine }))) return;
  }

  const bitti = await b.adim(MUDUR, 'emir bitti mi', async () => {
    const yol = `/api/adimli-emirler/${String(emirId)}`;
    const c = await b.rol(MUDUR).istek('GET', yol);
    const durum = String(alan(c.govde, 'emir', 'durum'));
    return { yontem: 'GET', yol, beklenen: 'bitti', gelen: durum, ...(durum === 'bitti' ? {} : { sonuc: 'dustu' as const }) };
  }, { tekrarlanabilir: true });
  if (!bitti) return;

  // Stok girişi emrin bitişiyle kendiliğinden yazılır; depo partiyi emre bağlı ve tam adetle görür.
  const parti = await b.adim(DEPO, 'mamul stok girişini gör', async () => {
    const yol = `/api/stok/partiler?malzemeId=${String(mamulNo)}`;
    const c = await b.rol(DEPO).istek('GET', yol);
    const p = liste(c.govde, 'satirlar').find((x) => alan(x, 'uretimEmriId') === emirId);
    const eldeki = Number(alan(p, 'eldeki'));
    return { yontem: 'GET', yol, beklenen: String(adet), gelen: String(eldeki), ...(eldeki === adet ? {} : { sonuc: 'dustu' as const }) };
  }, { tekrarlanabilir: true });
  if (!parti) return;

  // Biten emrin ürünü Tüm işlerden serbest bırakılınca sevk bekleyenlerine düşer (960).
  if (await b.bekle(DEPO, 'ürünü sevke bırak', 'POST', '/api/sevkiyat/tum-isler/serbest-birak', 200, { anahtarlar: [`urun:${String(emirId)}`], tasima: 'biz' }) === null) return;
  const bek = await b.bekle(DEPO, 'sevk bekleyenleri oku', 'GET', '/api/sevkiyat/bekleyenler', 200);
  if (bek === null) return;
  const bekleyen = liste(bek, 'bekleyenler').find((x) => alan(x, 'uretimEmriId') === emirId);
  if (bekleyen === undefined) throw new Error('Biten emir sevk bekleyenlerinde yok');
  const nokta = await b.bekle(DEPO, 'teslim noktası aç', 'POST', '/api/sevkiyat/noktalar/ekle', 200, {
    ad: kod(b, 'nokta'), tur: 'musteri', enlem: 39.9 + r.sayi() / 10, boylam: 32.8 + r.sayi() / 10, adres: null, durakSuresiDakika: 15, firmaId,
  });
  if (nokta === null) return;
  const is = await b.bekle(DEPO, 'sevkiyat işine çevir', 'POST', `/api/sevkiyat/bekleyenler/${String(sayi(bekleyen, 'id'))}/ise-cevir`, 200, {
    tarih: bugun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: sayi(nokta, 'nokta', 'id'), agirlikKilogram: adet, paletSayisi: 1,
    durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: kod(b, 'irs'), aciklama: null, sabitAracId: null,
  });
  if (is === null) return;
  // Plan ve teslim stoğu oynatmaz: Sevk et kalemi depoya düşürür, stoktan depo son çıkışı düşer (962 a).
  if (await b.bekle(DEPO, 'sevk et', 'POST', `/api/sevkiyat/isler/${String(sayi(is, 'is', 'id'))}/tetikle`, 200) === null) return;
  if (await b.bekle(DEPO, 'depo son çıkışı', 'POST', `/api/stok/depo-sevk/${String(sayi(bekleyen, 'id'))}/cikis`, 200) === null) return;
  if (await b.bekle(DEPO, 'teslim edildi', 'POST', `/api/sevkiyat/isler/${String(sayi(is, 'is', 'id'))}/durum`, 200,
    { durum: 'tamamlandi', tarih: bugun, not: null }) === null) return;

  await b.adim(DEPO, 'sevk sonrası stok sıfır', async () => {
    const yol = `/api/stok/malzemeler/${String(mamulNo)}`;
    const c = await b.rol(DEPO).istek('GET', yol);
    const toplam = Number(alan(c.govde, 'satir', 'toplam'));
    return { yontem: 'GET', yol, beklenen: '0', gelen: String(toplam), ...(toplam === 0 ? {} : { sonuc: 'dustu' as const }) };
  }, { tekrarlanabilir: true });
  await sevkiFaturala(b, { firmaId, siparisId: sipId, isId: sayi(is, 'is', 'id'), bugun, adet, fiyat });
}

// Fatura sevkin adediyle kesilir; bir adet geri gelir, onun iade faturası kesilir.
async function sevkiFaturala(b: SenaryoBaglami, a: { firmaId: number; siparisId: number; isId: number; bugun: string; adet: number; fiyat: string }): Promise<void> {
  const sevkler = await b.bekle(FINANS, 'faturalanacak sevkleri oku', 'GET', `/api/finans/satis-sevkleri?siparisId=${String(a.siparisId)}`, 200);
  const siparis = await b.bekle(FINANS, 'siparişin KDV oranını oku', 'GET', `/api/siparisler/${String(a.siparisId)}`, 200);
  if (sevkler === null || siparis === null) return;
  if (!liste(sevkler, 'sevkler').some((x) => alan(x, 'id') === a.isId)) throw new Error('Teslim edilen sevk, faturalanacak sevklerde yok');
  const ortak = { firmaId: a.firmaId, belgeTarihi: a.bugun, vade: a.bugun, kdvOrani: Number(alan(siparis, 'kdvOrani')) };
  const fatura = await b.bekle(FINANS, 'sevkin faturasını kes', 'POST', '/api/finans/belgeler/ekle', 200, {
    ...ortak, yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', siparisId: a.siparisId, sevkiyatIsiId: a.isId, tutar: a.adet * Number(a.fiyat),
  });
  if (fatura === null) return;
  await b.bekle(FINANS, FATURA_IADESI, 'POST', '/api/finans/belgeler/ekle', 200, {
    ...ortak, yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', iadeBelgeId: sayi(fatura, 'belge', 'id'), tutar: Number(a.fiyat),
  });
}

export default senaryo({
  ad: 'uretim',
  roller: [PLANLAMA, MUDUR, KALITE, OPERATOR, DEPO, FINANS],
  kopya: KOPYA,
  sonAdim: () => FATURA_IADESI,
  async kos(b) {
    await uretimAkisi(b, tesisGunu(Date.now()));
  },
});
