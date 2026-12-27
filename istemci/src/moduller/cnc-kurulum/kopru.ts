import type {
  EmirSecCevabi, EmirlerCevabi, HamAnaliziCevabi, HazirlikCevabi, KayitlarCevabi, KurulumTamamCevabi, SilCevabi, StokDusCevabi, StokDusGovdesi, StokKartiBaglaCevabi,
  StokKartlariCevabi, TakimOlaylariCevabi, TakimOlaylariGovdesi, TezgahAyarCevabi, TezgahlarCevabi, YazCevabi,
} from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { alanYaz, ayniMi, type Alan } from '#paylasilan/sozlesme/cnc-alan-farki.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { stepOkuyucuYukle } from './prototip.ts';

// Ekranın istekleri (eski çerçeve köprüsünün istek türleri) TMI uçlarına çevrilir. Kural ve yetki sunucudadır; burası yalnız taşır ve
// yalnız bilinen istek türlerini geçirir.
export type KopruIsleyici = (tip: string, veri: unknown) => Promise<unknown>;

const STEP_HATASI = 'STEP okuyucu yüklenemedi.';
export interface KopruHatasi { hata: string; durum: number }

type Nesne = Record<string, unknown>;
const nesne = (v: unknown): Nesne => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Nesne : {});
const metin = (v: unknown, alan: string): string => {
  if (typeof v !== 'string' || v === '') throw new Error(`Geçersiz ${alan}.`);
  return v;
};
const surum = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

// Sözleşmedeki DURUM_ANAHTARI ile aynı; istemci sözleşmeyi değer olarak ithal etmez.
const DURUM_ANAHTARI = 'cnc-kurulum-motoru.v1';
const yetkiYok = (): ApiHatasi => new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'Bu kayıt yalnız hazırlık onayıyla yazılamaz.' });

// Yazma ekranda görünen iş emrini taşır: seçim başka sekmede değiştiyse sunucu yazmaz.
interface GorunenEmir { isEmriId?: number | null; emirSurum?: number | null }
const gorunenEmir = (v: Nesne): GorunenEmir => (v['isEmriId'] === undefined ? {} : { isEmriId: surum(v['isEmriId']), emirSurum: surum(v['emirSurum']) });

// Onaylayıcı yalnız hazırlık onay alanlarını gönderir (bütün durum yüzlerce KB'dir); öteki kayıtlar yazılmaz, sunucu da almazdı.
function hazirlikGovdesi(v: Nesne): { hazirlik: Nesne; beklenenSurum: number | null } & GorunenEmir {
  if (v['anahtar'] !== DURUM_ANAHTARI || v['bicim'] === 'metin') throw yetkiYok();
  const hazirlik = nesne(nesne(v['deger'])['prep']);
  const secilen: Nesne = {};
  for (const alan of ['done', 'fin', 'at']) if (hazirlik[alan] !== undefined) secilen[alan] = hazirlik[alan];
  return { hazirlik: secilen, beklenenSurum: surum(v['beklenenSurum']), ...gorunenEmir(v) };
}

// Sunucudaki onay izinin eşi (sunucu/moduller/cnc-kurulum/kurallar.ts): adım onayları ve son onay, anahtar sırasından bağımsız.
const sirali = (d: unknown): unknown => (Array.isArray(d) ? d.map(sirali)
  : d !== null && typeof d === 'object' ? Object.fromEntries(Object.keys(d).sort().map((k) => [k, sirali((d as Nesne)[k])])) : d);
function onayIzi(durum: unknown): string {
  const h = nesne(nesne(durum)['prep']);
  const done = Object.entries(nesne(h['done'])).filter(([, d]) => d !== null && d !== undefined && d !== false);
  const fin = h['fin'] !== null && typeof h['fin'] === 'object' && !Array.isArray(h['fin']) ? h['fin'] : null;
  return JSON.stringify(sirali({ done: Object.fromEntries(done), fin }));
}
const ayniDurumMu = (a: unknown, b: unknown): boolean => a !== undefined && JSON.stringify(sirali(a)) === JSON.stringify(sirali(b));
const ayristir = (metinDeger: string | undefined): unknown => {
  try { return metinDeger === undefined ? null : JSON.parse(metinDeger) as unknown; } catch { return null; }
};

// Prototip takım değişimini ve kullanım düzeltmesini yalnız kendi aşınma kaydında (`wear[tezgâh][cep]`) yapar. Köprü, açılışta
// sunucu sayacıyla okunan tezgâhın kaydını son gönderilenle karşılaştırır: aynı takımda başlangıç (`since`) yenilenip kullanım
// sıfırlandıysa değişim, başlangıç aynı kalıp kullanım değiştiyse düzeltmedir. Düzeltme fark olarak gider: arada üretimden gelen
// sayım silinmez. Cepte takım değiştiyse yük değişimidir (kurulum tamamda yazılır), olay değildir. Örnek veri (`demo`) ve elle
// üretim kaydının değiştirdiği kullanım (311 a: adet yalnız Üretim Terminali'nden) sunucuya gitmez. Yalnız açılıştaki tezgâh:
// öteki tezgâhların sayacı sunucuda yoktur.
type EmirBilgisi = Pick<GorunenEmir, 'isEmriId'>;
type TakimOlayi = TakimOlaylariGovdesi['olaylar'][number];
const sayi = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
function asinmaKaydi(durum: unknown, tezgah: string): Nesne {
  return nesne(nesne(nesne(durum)['wear'])[tezgah]);
}
// Elle üretim kaydının eklenen ya da geri alınan satırlarının değiştirdiği cepler (satır zamanıyla tanınır, `d` cep başına kullanım).
function uretimCepleri(onceki: unknown, yeni: unknown): Set<string> {
  const satirlar = (d: unknown): Nesne[] => {
    const l = nesne(d)['wearLog'];
    return Array.isArray(l) ? l.map(nesne) : [];
  };
  const eski = satirlar(onceki), yeniler = satirlar(yeni);
  const zamanlar = (l: Nesne[]): Set<unknown> => new Set(l.map((r) => r['ts']));
  const eskiZaman = zamanlar(eski), yeniZaman = zamanlar(yeniler);
  const degisen = [...yeniler.filter((r) => !eskiZaman.has(r['ts'])), ...eski.filter((r) => !yeniZaman.has(r['ts']))];
  return new Set(degisen.flatMap((r) => Object.keys(nesne(r['d']))));
}
export function takimOlaylariniBul(onceki: unknown, yeni: unknown, tezgah: string | null): TakimOlayi[] {
  if (tezgah === null || nesne(yeni)['machine'] !== tezgah) return [];
  const eski = asinmaKaydi(onceki, tezgah);
  const elleUretim = uretimCepleri(onceki, yeni);
  const olaylar: TakimOlayi[] = [];
  for (const [anahtar, deger] of Object.entries(asinmaKaydi(yeni, tezgah))) {
    const cep = Number(anahtar), y = nesne(deger), o = nesne(eski[anahtar]);
    const used = sayi(y['used']), parts = sayi(y['parts']);
    if (!Number.isInteger(cep) || typeof y['id'] !== 'string' || y['id'] === '' || o['id'] !== y['id'] || used === null || parts === null) continue;
    if (y['demo'] !== undefined) continue;
    if (typeof y['since'] === 'number' && y['since'] !== o['since'] && used === 0 && parts === 0) {
      olaylar.push({ tur: 'degisim', cep, takimKimligi: y['id'] });
      continue;
    }
    const oUsed = sayi(o['used']), oParts = sayi(o['parts']);
    if (elleUretim.has(anahtar) || oUsed === null || oParts === null || (used === oUsed && parts === oParts)) continue;
    olaylar.push({ tur: 'duzeltme', cep, takimKimligi: y['id'], farkDk: used - oUsed, farkAdet: parts - oParts });
  }
  return olaylar;
}
// Kişinin aşınma kaydında değiştirdiği cepler, bütün tezgâhlarda. Ekran takibi olmayan cebe bakarken de kayıt açar; onu `elle`
// işareti ayırır.
function degisenCepler(onceki: unknown, yeni: unknown): { tezgah: string; cep: string }[] {
  return Object.keys(nesne(nesne(yeni)['wear'])).flatMap((tezgah) => {
    const eski = asinmaKaydi(onceki, tezgah);
    return Object.entries(asinmaKaydi(yeni, tezgah)).filter(([cep, deger]) => {
      const y = nesne(deger), e = nesne(eski[cep]), ayniTakim = e['id'] === y['id'], o = ayniTakim ? e : {};
      if (y['demo'] !== undefined) return false;
      return (['used', 'parts'] as const).some((a) => (sayi(y[a]) ?? 0) !== (sayi(o[a]) ?? 0)) || (y['since'] !== o['since'] && (ayniTakim || y['elle'] === true));
    }).map(([cep]) => ({ tezgah, cep }));
  });
}
// Kenar, bileme ve onlardan gelen ömür katsayısı yalnız kurulum kaydındadır; takım ucu taşımaz.
const YENILEME_ALANLARI: Nesne = { ed: 1, rg: 0, lf: 1, dd: 0, dl: 0 };
const yenilemeDegistiMi = (o: Nesne, y: Nesne): boolean => Object.entries(YENILEME_ALANLARI).some(([a, bos]) => (o[a] ?? bos) !== (y[a] ?? bos));
const yenilemesiz = (o: Nesne, y: Nesne): Nesne => {
  const r = { ...y };
  for (const a of [...Object.keys(YENILEME_ALANLARI), 'log']) if (o[a] === undefined) delete r[a]; else r[a] = o[a];
  return r;
};

// Stok kartına bağlı kütüphane kalemi (163 b) okurken stoğun kullanılabilir miktarıyla ve `tmiStok` işaretiyle gelir. Prototip
// adedi takım değişiminde, uç setinde ve elle azaltmada düşürür: köprü son gönderilenle karşılaştırır, azalan adet stoktan düşer
// (164 b). Artış stoğa girmez (giriş Stok ekranından; sonraki açılışta stoğun miktarı gelir). Bağ ya da kart değiştiyse fark yoktur.
const KUTUPHANE_KIMLIGI = /^[A-Za-z0-9_.-]{1,64}$/;
function stokluKalemler(durum: unknown): Map<string, { malzemeId: unknown; qty: number }> {
  const sonuc = new Map<string, { malzemeId: unknown; qty: number }>();
  for (const [kimlik, deger] of Object.entries(nesne(nesne(durum)['inv']))) {
    const k = nesne(deger), bag = nesne(k['tmiStok']);
    if (typeof bag['malzemeId'] === 'number' && typeof k['qty'] === 'number' && Number.isFinite(k['qty'])) sonuc.set(kimlik, { malzemeId: bag['malzemeId'], qty: k['qty'] });
  }
  return sonuc;
}
export function stokDususleriniBul(onceki: unknown, yeni: unknown): StokDusGovdesi[] {
  const eski = stokluKalemler(onceki);
  const dusus: StokDusGovdesi[] = [];
  for (const [kimlik, y] of stokluKalemler(yeni)) {
    const o = eski.get(kimlik);
    if (o === undefined || o.malzemeId !== y.malzemeId || !KUTUPHANE_KIMLIGI.test(kimlik)) continue;
    const miktar = Math.round(o.qty - y.qty);
    if (miktar >= 1) dusus.push({ kimlik, miktar: Math.min(miktar, 10000) });
  }
  return dusus;
}

// Stok düşümü ve takım olayı bu alanların farkından türetilir: ekrandaki değer köprünün tabanından başkasının yazdığıyla ayrışırsa
// onun işlemi bu kişininmiş gibi ikinci kez yazılırdı. Bu yüzden başkasının yazdığı bu alanlarda her zaman ekrana geçer.
export const farktanTureyenMi = ([ust]: Alan): boolean => ust === 'inv' || ust === 'wear';

// gonderilmedi: onaylayıcının onay içermeyen değişikliği sunucuya gitmez; ekran buna "Kaydedildi" demez.
export type KayitYazSonucu = YazCevabi & { gonderilmedi?: true };

export const YUKLU_DEGIL_ILETISI = 'Takım değişimi kaydedilmedi: takım, seçili iş emrinin tamamlanmış kurulumunda bu tezgâhta görünmüyor. Ekrandaki değer geri alındı; kurulumu yapan kişiye bildirin.';
export const KENAR_ILETISI = 'Takımın kullanımı kaydedildi; kenar ve bileme sayısı kaydedilmedi. Onu kurulum kaydını yazabilen kişi girer.';

// Yazma işlemi olmayan hazırlık onaylayıcısının kaydı onay ucuna gider; sunucu yalnız onay alanlarını alır. Genel kayıt ucu
// onayları değiştiren durumu reddeder (kart #1583): yazabilen kişinin onayı önce kendi onay ucuna, sonra bütün durum kayıt
// ucuna gider. ilkDurum, açılışta okunan durum kaydıdır (onayların değişip değişmediği ona göre anlaşılır). Emir seçilince
// sunucu kurulumu değiştirir: yenile çerçeveyi yeni kayıtlarla yeniden kurar. Takım değiştirebilen kişinin değişim ve
// düzeltmesi takım ucuna gider (yazma işlemi olmasa da); yoksa yalnız açık sekmede kalır. Stoktan düşebilen kişinin bağlı
// kalemdeki azalışı stok ucuna gider; yoksa yalnız açık sekmede kalır. Kalem stok kartına bağlanınca çerçeve Kütüphane'de
// yeniden kurulur (adet stoktan gelir). yalnizTakim: kurulum kaydını yazamayan ama takım değiştirebilen kişi (Bakım); yalnız takım
// ucuna gider, kaydedilmeyen değişiklik söylenir.
export function kopruKur(
  yalnizHazirlik = false, ilkDurum?: string, yenile?: (gorunum?: string) => void, takimDegistirebilir = false,
  stokDusebilir = false, uyar?: (ileti: string) => void, yalnizTakim = false,
): KopruIsleyici {
  const ilk = ayristir(ilkDurum);
  let sonOnay = onayIzi(ilk);
  let sonAsinma = ilk;
  let sonStok = ilk;
  const tezgah = typeof nesne(ilk)['machine'] === 'string' ? nesne(ilk)['machine'] as string : null;
  // Durum yazıldıktan sonra olaylar kuyruğa girer: reddedilen durumun (eski sürüm, büyük kayıt) olayı yazılmaz, sonraki yazımda
  // gider. Kuyruk istek kimliğiyle gider (uç tekrar korumalı: fark iki kez yazılmaz); ağ ya da sunucu hatasında kuyrukta kalır ve
  // sonraki yazımda yeniden denenir, durum yazımının cevabı yine döner (çerçeve sürümü kaybetmez). Uç olayı reddederse (4xx)
  // olay bırakılır ve kişiye söylenir: aynı olay her kayıtta yeniden gidip kuyruğu tıkamaz.
  const bekleyen: { olaylar: TakimOlayi[]; kimlik: string; emir: EmirBilgisi }[] = [];
  // sonuc: olayın deftere girip girmediği. Döner: kuyrukta kalan (yeniden denenecek) olay varsa nedeni.
  async function takimOlaylariniYaz(
    demetler: TakimOlayi[][], deger: unknown, emir: EmirBilgisi, sonuc?: (olaylar: TakimOlayi[], s: 'yazildi' | 'yazilmadi' | 'reddedildi') => void,
  ): Promise<{ hata: unknown } | null> {
    for (const olaylar of demetler) if (olaylar.length > 0) bekleyen.push({ olaylar, kimlik: yeniIstekKimligi(), emir });
    sonAsinma = deger;
    for (let oge = bekleyen[0]; oge !== undefined; oge = bekleyen[0]) {
      try {
        const { yazilan } = await api.post<TakimOlaylariCevabi>('/cnc-kurulum/takimlar/olaylar', { olaylar: oge.olaylar, ...oge.emir }, { istekKimligi: oge.kimlik });
        sonuc?.(oge.olaylar, yazilan >= oge.olaylar.length ? 'yazildi' : 'yazilmadi');
      } catch (e) {
        if (!(e instanceof ApiHatasi) || e.durum < 400 || e.durum >= 500) return { hata: e };
        sonuc?.(oge.olaylar, 'reddedildi');
        uyar?.(`Takım değişimi kaydedilmedi: ${kopruHatasi(e).hata}`);
      }
      bekleyen.shift();
    }
    return null;
  }
  // Kurulum kaydı yazılmadığı için kaybolan olayın hiçbir yerde izi kalmaz: ağ ve sunucu hatası yazma katmanına döner (o yeniden
  // dener), deftere girmeyen değişim ekranda geri alınır ve söylenir. Her cep ayrı gider ki hangisinin yazıldığı bilinsin. Görülen
  // tezgâh değişse de sunucudaki kurulum açılıştaki tezgâhındır.
  let sonKabul = ilk;
  const yazilanCepler = new Set<string>();
  async function yalnizTakimiYaz(v: Nesne, emir: EmirBilgisi): Promise<KayitYazSonucu> {
    const deger = nesne(v['deger']);
    let soylendi = false;
    const hata = await takimOlaylariniYaz(takimOlaylariniBul(sonAsinma, { ...deger, machine: tezgah }, tezgah).map((o) => [o]), deger, emir, (olaylar, s) => {
      for (const o of olaylar) if (s === 'yazildi') yazilanCepler.add(String(o.cep)); else yazilanCepler.delete(String(o.cep));
      if (s === 'reddedildi') soylendi = true;
    });
    if (hata !== null) throw hata.hata;
    const degisenler = degisenCepler(sonKabul, deger);
    const asinma = nesne(deger['wear']), yeniAsinma: Nesne = { ...asinma };
    let kaybolan = false, yenileme = false;
    for (const { tezgah: t, cep } of degisenler) {
      const eski = asinmaKaydi(sonKabul, t)[cep], y = nesne(nesne(asinma[t])[cep]), kayitlar: Nesne = { ...nesne(yeniAsinma[t]) };
      if (t !== tezgah || !yazilanCepler.has(cep)) {
        kaybolan = true;
        if (eski === undefined) delete kayitlar[cep]; else kayitlar[cep] = eski;
      } else if (yenilemeDegistiMi(nesne(eski), y)) {
        yenileme = true;
        kayitlar[cep] = yenilemesiz(nesne(eski), y);
      }
      yeniAsinma[t] = kayitlar;
    }
    yazilanCepler.clear();
    if (kaybolan && !soylendi) uyar?.(YUKLU_DEGIL_ILETISI);
    if (yenileme) uyar?.(KENAR_ILETISI);
    // Depo adedi de yalnız ekranda düşmüştü: stoktan düşme bu kişinin yolunda yoktur.
    const inv = nesne(nesne(sonKabul)['inv']), simdikiInv = nesne(deger['inv']);
    const geri: NonNullable<YazCevabi['baskasi']> = [
      ...Object.keys(yeniAsinma).filter((t) => !ayniMi(yeniAsinma[t], asinma[t])).map((t) => ({ alan: ['wear', t] as [string, string], deger: yeniAsinma[t] })),
      ...Object.keys(inv).filter((k) => !ayniMi(inv[k], simdikiInv[k])).map((k) => ({ alan: ['inv', k] as [string, string], deger: inv[k] })),
    ];
    sonKabul = sonAsinma = geri.reduce<Nesne>((d, b) => alanYaz(d, b.alan as Alan, b.deger), deger);
    const kayit: YazCevabi['kayit'] = { anahtar: DURUM_ANAHTARI, bicim: 'json', deger: v['deger'] ?? null, surum: surum(v['beklenenSurum']) ?? 0 };
    return { kayit, ...(geri.length === 0 ? {} : { baskasi: geri }), ...(degisenler.length > 0 && !kaybolan && !yenileme ? {} : { gonderilmedi: true as const }) };
  }
  // Takım olaylarının kuyruğuyla aynı kural: durum yazılınca gider, ağ ve sunucu hatasında kalır, uç reddederse (yetersiz stok,
  // bağı kalkmış kalem) bırakılır. Stok çıkışı tekrar korumalıdır: aynı düşüş iki kez yazılmaz.
  const bekleyenDusus: { govde: StokDusGovdesi; kimlik: string }[] = [];
  async function stokDususleriniYaz(dusus: StokDusGovdesi[], deger: unknown, emir: EmirBilgisi): Promise<void> {
    for (const d of dusus) bekleyenDusus.push({ govde: { ...d, ...emir }, kimlik: yeniIstekKimligi() });
    sonStok = deger;
    for (let oge = bekleyenDusus[0]; oge !== undefined; oge = bekleyenDusus[0]) {
      try {
        await api.post<StokDusCevabi>('/cnc-kurulum/takimlar/stok-dus', oge.govde, { istekKimligi: oge.kimlik });
      } catch (e) {
        if (!(e instanceof ApiHatasi) || e.durum < 400 || e.durum >= 500) return;
        uyar?.(`Depodan düşüm kaydedilmedi: ${kopruHatasi(e).hata}`);
      }
      bekleyenDusus.shift();
    }
  }
  // Tek onay tek istek (CNC-6): onaylayıcıda yalnız kalınan adım (`at`) değiştiyse istek gitmez, adım bir sonraki onayla gider
  // (adımlar arasında gezinmek ortak kaydı yazmazdı ama her tıklama bir istekti). Yazanda onay ucu bütün durumu döner; dönen durum
  // gönderilecekle aynıysa kayıt ucuna ikinci istek gitmez.
  async function durumuYaz(v: Nesne): Promise<KayitYazSonucu> {
    if (yalnizHazirlik) {
      const govde = hazirlikGovdesi(v), iz = onayIzi(v['deger']);
      if (iz === sonOnay && govde.beklenenSurum !== null) {
        return { kayit: { anahtar: DURUM_ANAHTARI, bicim: 'json', deger: v['deger'] ?? null, surum: govde.beklenenSurum }, gonderilmedi: true };
      }
      const cevap = await api.post<YazCevabi>('/cnc-kurulum/hazirlik/onayla', govde);
      sonOnay = iz;
      return cevap;
    }
    const anahtar = metin(v['anahtar'], 'anahtar');
    const bicim = v['bicim'] === 'metin' ? 'metin' : 'json';
    let beklenenSurum = surum(v['beklenenSurum']), gorunen = gorunenEmir(v);
    const durumMu = anahtar === DURUM_ANAHTARI && bicim === 'json';
    const iz = durumMu ? onayIzi(v['deger']) : sonOnay;
    if (durumMu && beklenenSurum !== null && iz !== sonOnay) {
      const onay = await api.post<YazCevabi>('/cnc-kurulum/hazirlik/yazar-onayla', hazirlikGovdesi(v));
      sonOnay = iz;
      if (ayniDurumMu(onay.kayit.deger, v['deger'])) return onay;
      beklenenSurum = onay.kayit.surum;
      if (gorunen.isEmriId !== undefined) gorunen = { ...gorunen, emirSurum: onay.kayit.emirSurum ?? null };
    }
    const cevap = await api.post<YazCevabi>('/cnc-kurulum/kayitlar/yaz', { anahtar, bicim, deger: v['deger'] ?? null, beklenenSurum, ...gorunen, ...(v['ortak'] === undefined ? {} : { ortak: v['ortak'] }) });
    if (durumMu) sonOnay = iz;
    return cevap;
  }
  return async (tip, veri) => {
    const v = nesne(veri);
    switch (tip) {
      case 'kayit-yaz': {
        const emir = v['isEmriId'] === undefined ? {} : { isEmriId: surum(v['isEmriId']) };
        if (yalnizTakim) {
          if (v['anahtar'] !== DURUM_ANAHTARI || v['bicim'] === 'metin') throw yetkiYok();
          return yalnizTakimiYaz(v, emir);
        }
        const olaylar = takimDegistirebilir && v['anahtar'] === DURUM_ANAHTARI && v['bicim'] !== 'metin'
          ? takimOlaylariniBul(sonAsinma, v['deger'], tezgah) : null;
        const dusus = stokDusebilir && !yalnizHazirlik && v['anahtar'] === DURUM_ANAHTARI && v['bicim'] !== 'metin' ? stokDususleriniBul(sonStok, v['deger']) : null;
        const cevap = await durumuYaz(v);
        const taban = (cevap.baskasi ?? []).reduce((d, b) => alanYaz(d, b.alan as Alan, b.deger), nesne(v['deger']));
        if (olaylar !== null) await takimOlaylariniYaz([olaylar], taban, emir);
        if (dusus !== null) await stokDususleriniYaz(dusus, taban, emir);
        return cevap;
      }
      case 'stok-kartlari': {
        const sorgu = new URLSearchParams({ sayfa: String(typeof v['sayfa'] === 'number' && Number.isInteger(v['sayfa']) && v['sayfa'] > 0 ? v['sayfa'] : 1) });
        if (typeof v['metin'] === 'string' && v['metin'].trim() !== '') sorgu.set('metin', v['metin'].trim().slice(0, 100));
        return api.get<StokKartlariCevabi>(`/cnc-kurulum/takimlar/stok-kartlari?${sorgu.toString()}`);
      }
      case 'stok-karti-bagla': {
        const kimlik = metin(v['kimlik'], 'kütüphane kimliği');
        if (!KUTUPHANE_KIMLIGI.test(kimlik)) throw new Error('Geçersiz kütüphane kimliği.');
        const malzemeId = v['malzemeId'] === null ? null : v['malzemeId'];
        if (malzemeId !== null && (typeof malzemeId !== 'number' || !Number.isInteger(malzemeId) || malzemeId < 1)) throw new Error('Geçersiz stok kartı.');
        const cevap = await api.post<StokKartiBaglaCevabi>('/cnc-kurulum/takimlar/stok-karti', { kimlik, malzemeId });
        // Yanıt çerçeveye gittikten sonra yeniden kurulur: adet ve bağ okumayla gelir.
        setTimeout(() => { yenile?.('lib'); }, 0);
        return cevap;
      }
      case 'kayit-sil': {
        const beklenen = surum(v['beklenenSurum']);
        if (beklenen === null) throw new Error('Geçersiz sürüm.');
        return api.post<SilCevabi>('/cnc-kurulum/kayitlar/sil', { anahtar: metin(v['anahtar'], 'anahtar'), beklenenSurum: beklenen });
      }
      case 'emir-sec': {
        if (yalnizHazirlik) throw yetkiYok();
        if (typeof v['isEmriId'] !== 'number' || !Number.isInteger(v['isEmriId'])) throw new Error('Geçersiz iş emri.');
        const cevap = await api.post<EmirSecCevabi>('/cnc-kurulum/emir-sec', {
          isEmriId: v['isEmriId'], ...(v['beklenenSurum'] === undefined ? {} : { beklenenSurum: surum(v['beklenenSurum']) }),
        });
        // Yanıt çerçeveye gittikten sonra yeniden kurulur.
        setTimeout(() => { yenile?.(); }, 0);
        return cevap;
      }
      case 'kurulum-tamam': {
        if (yalnizHazirlik) throw yetkiYok();
        const beklenen = surum(v['beklenenSurum']);
        if (beklenen === null) throw new Error('Geçersiz sürüm.');
        return api.post<KurulumTamamCevabi>('/cnc-kurulum/kurulum-tamam', { beklenenSurum: beklenen, ...gorunenEmir(v) });
      }
      case 'step-okuyucu':
        // Çerçeve STEP açılınca ister (açılışta değil); yükleme hatası anlaşılır iletiyle çerçeveye döner.
        try { return await stepOkuyucuYukle(); } catch { throw new Error(STEP_HATASI); }
      // Aynı alanı başkası da değiştirdiyse yazma katmanı güncel kaydı buradan okur.
      case 'kayitlar': {
        const cevap = await api.get<KayitlarCevabi>('/cnc-kurulum/kayitlar');
        const guncel = cevap.kayitlar.find((k) => k.anahtar === DURUM_ANAHTARI);
        if (guncel !== undefined) { sonAsinma = guncel.deger; sonStok = guncel.deger; }
        return cevap;
      }
      case 'emirler':
        return api.get<EmirlerCevabi>('/cnc-kurulum/emirler');
      case 'hazirlik':
        return api.get<HazirlikCevabi>('/cnc-kurulum/hazirlik');
      // 1705 a: Ham Malzeme "Analizden al"; seçili iş emrinin ürün modelinin geometri analizi.
      case 'ham-analizi':
        return api.get<HamAnaliziCevabi>('/cnc-kurulum/ham-analizi');
      // 1091 a: tezgâh listesi ve ayarı; yalnız yeni ekran ister.
      case 'tezgahlar':
        return api.get<TezgahlarCevabi>('/cnc-kurulum/tezgahlar');
      case 'tezgah-ayar': {
        const id = v['makineId'];
        if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) throw new Error('Geçersiz makine.');
        const { makineId: _m, ...govde } = v;
        return api.post<TezgahAyarCevabi>(`/cnc-kurulum/tezgahlar/${String(id)}/ayar`, govde);
      }
      default:
        break;
    }
    throw new Error(`Bilinmeyen istek: ${tip}`);
  };
}

// Sunucu iletisi ve durum kodu çerçeveye taşınır (köprü çatışmayı ve büyük kaydı durum koduyla ayırır); ağ hatasının tarayıcı
// metni gösterilmez.
export function kopruHatasi(hata: unknown): KopruHatasi {
  if (hata instanceof ApiHatasi) return { hata: hata.sunucuIletisi ?? 'İşlem yapılamadı.', durum: hata.durum };
  if (hata instanceof Error && /^(Geçersiz|Bilinmeyen)/.test(hata.message)) return { hata: hata.message, durum: 400 };
  if (hata instanceof Error && hata.message === STEP_HATASI) return { hata: hata.message, durum: 503 };
  return { hata: 'Sunucuya ulaşılamadı. Bağlantıyı denetleyip yeniden deneyin.', durum: 0 };
}
