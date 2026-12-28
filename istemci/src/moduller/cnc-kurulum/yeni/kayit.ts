import type { KayitlarCevabi, YazCevabi } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { ALAN_CAKISMASI, alanFarki, alanOku, alanYaz, ayniMi, BASKA_IS_EMRI, hesapGirdisiMi, type Alan } from '#paylasilan/sozlesme/cnc-alan-farki.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { paraAlanlariniAyikla } from './maliyet.ts';
import { farktanTureyenMi, kopruHatasi, type KayitYazSonucu, type KopruIsleyici } from '../kopru.ts';

// Kayıt yazma katmanı. Kurallar eski ekrandakiyle aynıdır (cerceve-kopru.ts "yerel depo"): anahtar başına bir kayıt, sürüm
// denetimli; başkasının yazdığının üstüne yazılmaz (409'da yazma durur), yetki yoksa durur, 1 MB'ı aşan kayıt gönderilmez,
// art arda değişiklikler beklemeyle tek yazmada birleşir, anahtar başına tek yazma yoldadır, bağlantı hatasında 5 sn sonra
// yeniden denenir. Bakmak yazmaz: kullanıcı bir şeye dokunana ya da bir şey yazana kadar değişiklik bellekte kalır, aynı anda
// açan iki kişi birbirinin sürümünü eskitmez. Yazma uca kopru.ts'teki işleyiciyle gider (hazırlık onayı, takım olayları ve
// stok düşüşü orada türetilir).

export const CATISMA_ILETISI = 'Kurulum kayıtları başka bir kişi tarafından değiştirildi; son değişikliğiniz kaydedilmedi. Sayfayı yenileyin.';
export const ALAN_ILETISI = 'Aynı bilgiyi siz yazarken başka bir kişi değiştirdi; sizin değeriniz ekranda duruyor ama kaydedilmedi. Kaydetmek için yeniden değiştirin, onun değerini almak için sayfayı yenileyin.';
export const TAKIM_ILETISI = 'Aynı takımı siz yazarken başka bir kişi değiştirdi; onun kaydı ekrana geldi, sizinki kaydedilmedi. Gerekiyorsa işlemi yeniden yapın.';
export const BUYUK_ILETISI = 'Kurulum kaydı 1 MB sınırını aştı ve sunucuya yazılamadı (büyük NC programı olabilir). Daha küçük bir program yükleyin.';
export const YAZMA_HATASI_ILETISI = 'Değişiklik sunucuya kaydedilemedi; bağlantı dönünce kendiliğinden yeniden denenir. Sayfayı kapatmayın; sorun sürerse son değişikliği not alın.';
export const RET_BASI = 'Kurulum kaydedilmedi: ';
export const YETKI_ILETISI = 'Bu değişikliği kaydetme yetkiniz yok; bundan sonraki değişiklikler kaydedilmez.';
// Sunucunun JSON gövde sınırı 1 MiB'dir; zarf ve kaçış payı bırakılır.
export const AZAMI_BAYT = 1_000_000;
export const BEKLEME_MS = 800;
const YENIDEN_DENEME_MS = 5000;

export interface IlkKayit { deger: string; surum: number; ortakSurum?: number | null | undefined; emirSurum?: number | null | undefined }
// eski: ekranın gönderdiği (ya da açılışta okuduğu) değer; deger: başkasının yazdığı (tanımsız: alan kalktı).
export interface BaskasininAlani { alan: Alan; eski: unknown; deger: unknown }

export interface KayitAyari {
  isle: KopruIsleyici;
  // Yazma işlemi (ya da hazırlık onayı) yoksa değişiklikler yalnız açık sekmede kalır.
  yazabilir: boolean;
  // Yalnız takım değiştirebilen kişi: durum işleyiciye gider (takım olayı orada türetilir), öteki kayıtlar açık sekmede kalır.
  yalnizDurum?: boolean;
  // Maliyet görmeyen kişide para alanları ekranda hiç dolmaz; kayda da gönderilmez (sunucu kayıttakini korur).
  maliyetGorur: boolean;
  onek: string;
  // Emir ve emir başına saklanan kurulum anahtarları genel uçtan yazılmaz (sunucu emir seçimiyle değiştirir).
  emirAnahtari: string;
  // Durum kaydı alan alan yazılır: ayrı ortak alanları değiştiren iki kişinin yazdığı ikisi de kalır.
  durumAnahtari?: string;
  // Döner: kişinin kendi değişikliği kalkan alanlar.
  baskasi?: (degisenler: readonly BaskasininAlani[]) => readonly Alan[] | undefined;
  uyar: (ileti: string) => void;
  // Bir kayıt sunucuya yazılınca (hazırlık onay defteri yenilenir).
  yazildi?: (anahtar: string) => void;
  // Kayıt göstergesi: bekleyen ya da yoldaki yazma, son yazmanın sonucu.
  kayitDurumu?: (d: KayitDurumu | null) => void;
  azamiBayt?: number;
  beklemeMs?: number;
}

// Hata eski ekrandaki gibi durum koduna çevrilir (ağ hatası 0, geçersiz istek 400).
const durumKodu = (h: unknown): number => kopruHatasi(h).durum;

export type KayitDurumu = 'kaydediliyor' | 'kaydedildi' | 'kaydedilmedi';
type IstegeBagli = 'yalnizDurum' | 'yazildi' | 'kayitDurumu' | 'durumAnahtari' | 'baskasi';
interface DurumSurumu { ortak: number | null; emir: number | null; kabul: unknown }
// Üretim emri kimliği taşımayan eski biçim ve okunamayan seçim yok sayılır (sunucu da saymaz).
function secimKimligi(metin: string | undefined): number | null {
  try {
    const e = JSON.parse(metin ?? 'null') as { id?: unknown; uretimEmriId?: unknown } | null;
    return typeof e?.id === 'number' && typeof e.uretimEmriId === 'number' ? e.id : null;
  } catch { return null; }
}
const nedeni = (h: unknown): unknown => (h instanceof ApiHatasi ? (h.govde.ayrinti as { neden?: unknown } | undefined)?.neden : undefined);

export class KayitYazici {
  private readonly ayar: Required<Omit<KayitAyari, IstegeBagli>> & Pick<KayitAyari, IstegeBagli>;
  private readonly degerler = new Map<string, string>();
  // Metin yazma anında üretilir (durum büyük olabilir).
  private readonly bekleyenMetin = new Map<string, () => string | null>();
  private readonly surumler = new Map<string, number | null>();
  private readonly zamanlayicilar = new Map<string, ReturnType<typeof setTimeout>>();
  // Bağlantı hatasından sonraki yeniden deneme. Arada yazılan kayıtta düşer: eski metni yazsaydı ekrana sonradan gelen adet geri döner,
  // fark elle azaltma sanılıp stoktan ikinci kez düşerdi.
  private readonly denemeler = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly yolda = new Set<string>();
  private readonly sirada = new Set<string>();
  private readonly ertelenen = new Set<string>();
  // kabul: sunucunun son kabul ettiği durum; değişen alanlar ona göre bulunur.
  private durum: DurumSurumu = { ortak: null, emir: null, kabul: {} };
  // Çakıştığı söylenen alanlar ve kişinin o anki değeri: kişi yeniden değiştirene kadar gönderilmez, yoksa sonraki ilgisiz kayıt
  // ötekinin değerini habersiz silerdi.
  private tutulan: { alan: Alan; deger: unknown }[] = [];
  private durdu = false;
  private eylemVar = false;
  // Son yazması kabul edilmeyen kayıtlar; yeniden yazılınca düşer.
  private readonly yazilamayan = new Set<string>();
  // Son değişiklik sunucuya gitmediyse "Kaydedildi" denmez.
  private gonderildi = false;
  private buyukUyarildi = false;
  private yazmaUyarildi = false;

  constructor(ayar: KayitAyari, ilk: Readonly<Record<string, IlkKayit>>) {
    this.ayar = { azamiBayt: AZAMI_BAYT, beklemeMs: BEKLEME_MS, ...ayar };
    for (const [anahtar, k] of Object.entries(ilk)) { this.degerler.set(anahtar, k.deger); this.surumler.set(anahtar, k.surum); }
    const d = ayar.durumAnahtari === undefined ? undefined : ilk[ayar.durumAnahtari];
    if (d !== undefined) this.durum = { ortak: d.ortakSurum ?? null, emir: d.emirSurum ?? null, kabul: JSON.parse(d.deger) as unknown };
  }

  deger(anahtar: string): string | null { return this.degerler.get(anahtar) ?? null; }
  surum(anahtar: string): number | null { return this.surumler.get(anahtar) ?? null; }
  // Ekranda görünen iş emri ve kurulumunun sürümü: her yazma bunu taşır.
  gorunenEmir(): { isEmriId: number | null; emirSurum: number | null } {
    return { isEmriId: secimKimligi(this.degerler.get(this.ayar.emirAnahtari)), emirSurum: this.durum.emir };
  }
  get durduMu(): boolean { return this.durdu; }

  // localStorage.setItem / removeItem karşılığı (null siler). Metin işlev olarak da verilebilir: yazma anında üretilir.
  degistir(anahtar: string, metin: string | null | (() => string | null)): void {
    if (typeof metin === 'function') this.bekleyenMetin.set(anahtar, metin);
    else { this.bekleyenMetin.delete(anahtar); this.metinKoy(anahtar, metin); }
    this.planla(anahtar);
  }

  // Kullanıcının ilk eylemi: ertelenen yazmalar planlanır.
  eylem(): void {
    if (this.eylemVar) return;
    this.eylemVar = true;
    for (const anahtar of this.ertelenen) this.planla(anahtar);
    this.ertelenen.clear();
  }

  // Emir seçiminden sonra ekran yeniden kurulur: eski durum yeni emrin kurulumunun üstüne yazılmasın diye yazma durur.
  durdur(): void { this.durdu = true; }

  hepsiniYaz(): void {
    for (const [anahtar, z] of [...this.zamanlayicilar]) { clearTimeout(z); this.yaz(anahtar); }
  }

  // Sunucu durumu okuyacak bir komuttan önce (emir seçimi, kurulum tamam, stok kartı bağı) bekleyen her değişiklik yazılır.
  bosalt(): Promise<void> {
    this.eylem();
    this.hepsiniYaz();
    return new Promise((coz) => {
      const bak = (): void => {
        if (this.yolda.size === 0 && this.sirada.size === 0 && this.zamanlayicilar.size === 0) coz();
        else setTimeout(bak, 50);
      };
      bak();
    });
  }

  private kabulEt(deger: unknown, kayit: YazCevabi['kayit'], baskasi: readonly { alan: Alan; deger: unknown }[]): void {
    const degisen = baskasi.map((b) => ({ ...b, eski: alanOku(deger, b.alan) }));
    this.durum = {
      ortak: kayit.ortakSurum === undefined ? this.durum.ortak : kayit.ortakSurum, emir: kayit.emirSurum === undefined ? this.durum.emir : kayit.emirSurum,
      kabul: degisen.reduce((d, b) => alanYaz(d, b.alan, b.deger), deger as Record<string, unknown>),
    };
    this.baskasiniVer(degisen);
  }

  private baskasiniVer(degisen: readonly BaskasininAlani[]): boolean {
    const kalkan = degisen.length === 0 ? [] : this.ayar.baskasi?.(degisen) ?? [];
    if (kalkan.length > 0) this.ayar.uyar(TAKIM_ILETISI);
    return kalkan.length > 0;
  }

  // Kişinin yeniden değiştirmediği çakışan alanlar güncel değeriyle gider.
  private tutulanlariCikar(deger: unknown): unknown {
    this.tutulan = this.tutulan.filter((t) => ayniMi(alanOku(deger, t.alan), t.deger));
    return this.tutulan.reduce((d, t) => alanYaz(d, t.alan, alanOku(this.durum.kabul, t.alan)), deger as Record<string, unknown>);
  }

  // Aynı ortak alanı başkası da değiştirdi: güncel kayıt okunur, kişinin değeri ekranda kalır ve kendisi yeniden değiştirince yazılır.
  // Kendiliğinden yinelenmez: ötekinin değeri habersiz silinirdi.
  private async guncelKaydiAl(anahtar: string, gonderilen: unknown, benimkiler: readonly Alan[], hata: unknown): Promise<void> {
    const guncel = (await this.ayar.isle('kayitlar', {}) as KayitlarCevabi).kayitlar.find((k) => k.anahtar === anahtar);
    if (guncel === undefined || (guncel.emirSurum ?? null) !== this.durum.emir) throw hata;
    const once = this.durum.kabul;
    const arada = alanFarki(once, guncel.deger).filter((a) => !hesapGirdisiMi(a));
    const ustuste = (a: Alan, b: Alan): boolean => b[0] === a[0] && (b[1] === undefined || a[1] === undefined || a[1] === b[1]);
    const cakisan = benimkiler.filter((b) => !farktanTureyenMi(b) && arada.some((a) => ustuste(a, b)) && !ayniMi(alanOku(gonderilen, b), alanOku(guncel.deger, b)));
    this.tutulan = [...this.tutulan.filter((t) => !cakisan.some((a) => ustuste(a, t.alan))), ...cakisan.map((alan) => ({ alan, deger: alanOku(gonderilen, alan) }))];
    const degisen = arada.filter((a) => farktanTureyenMi(a) || !benimkiler.some((b) => ustuste(a, b)))
      .map((alan) => ({ alan, eski: alanOku(once, alan), deger: alanOku(guncel.deger, alan) }));
    this.surumler.set(anahtar, guncel.surum);
    this.durum = { ortak: guncel.ortakSurum ?? null, emir: guncel.emirSurum ?? null, kabul: guncel.deger };
    const takim = this.baskasiniVer(degisen);
    if (cakisan.length > 0 || !takim) this.ayar.uyar(ALAN_ILETISI);
  }

  private durumuBildir(): void {
    const suruyor = this.yolda.size > 0 || this.sirada.size > 0 || this.zamanlayicilar.size > 0;
    this.ayar.kayitDurumu?.(this.yazilamayan.size > 0 || this.tutulan.length > 0 ? 'kaydedilmedi' : suruyor ? 'kaydediliyor' : this.gonderildi ? 'kaydedildi' : null);
  }

  private metinKoy(anahtar: string, metin: string | null): boolean {
    if (metin === null) { if (!this.degerler.has(anahtar)) return false; this.degerler.delete(anahtar); return true; }
    if (this.degerler.get(anahtar) === metin) return false;
    this.degerler.set(anahtar, metin);
    return true;
  }

  private kalici(anahtar: string): boolean {
    const emir = this.ayar.emirAnahtari;
    return this.ayar.yazabilir && (this.ayar.yalnizDurum !== true || anahtar === this.ayar.durumAnahtari) && anahtar.startsWith(this.ayar.onek) && anahtar !== emir && !anahtar.startsWith(`${emir}.`);
  }

  private planla(anahtar: string): void {
    if (!this.kalici(anahtar) || this.durdu) return;
    if (!this.eylemVar) { this.ertelenen.add(anahtar); return; }
    const eski = this.zamanlayicilar.get(anahtar);
    if (eski !== undefined) clearTimeout(eski);
    this.zamanlayicilar.set(anahtar, setTimeout(() => { this.yaz(anahtar); }, this.ayar.beklemeMs));
    this.durumuBildir();
  }

  private yaz(anahtar: string): void {
    this.zamanlayicilar.delete(anahtar);
    if (this.durdu) return;
    if (this.yolda.has(anahtar)) { this.sirada.add(anahtar); return; }
    clearTimeout(this.denemeler.get(anahtar));
    const uret = this.bekleyenMetin.get(anahtar);
    if (uret !== undefined) { this.bekleyenMetin.delete(anahtar); this.metinKoy(anahtar, uret()); }
    const beklenen = this.surumler.get(anahtar) ?? null;
    let is: Promise<void>;
    const metin = this.degerler.get(anahtar);
    if (metin === undefined) {
      if (beklenen === null) return;
      is = this.ayar.isle('kayit-sil', { anahtar, beklenenSurum: beklenen }).then(() => { this.surumler.set(anahtar, null); this.gonderildi = true; });
    } else {
      // JSON ise ayrıştırılmış saklanır (sunucuda sorgulanabilir); değilse düz metin.
      let govde: { bicim: 'json' | 'metin'; deger: unknown };
      try { govde = { bicim: 'json', deger: JSON.parse(metin) as unknown }; } catch { govde = { bicim: 'metin', deger: metin }; }
      if (!this.ayar.maliyetGorur && govde.bicim === 'json') govde = { ...govde, deger: paraAlanlariniAyikla(govde.deger) };
      const durumMu = anahtar === this.ayar.durumAnahtari && govde.bicim === 'json';
      if (durumMu) govde = { ...govde, deger: this.tutulanlariCikar(govde.deger) };
      const alanlar = durumMu ? alanFarki(this.durum.kabul, govde.deger) : [];
      const veri = {
        anahtar, ...govde, beklenenSurum: beklenen, ...(this.ayar.durumAnahtari === undefined ? {} : this.gorunenEmir()),
        ...(durumMu ? { ortak: { surum: this.durum.ortak, alanlar } } : {}),
      };
      if (new TextEncoder().encode(JSON.stringify(veri)).length > this.ayar.azamiBayt) {
        this.yazilamayan.add(anahtar);
        this.durumuBildir();
        if (!this.buyukUyarildi) { this.buyukUyarildi = true; this.ayar.uyar(BUYUK_ILETISI); }
        return;
      }
      is = this.ayar.isle('kayit-yaz', veri).then((c) => {
        const { kayit, baskasi, gonderilmedi, yenidenDene } = c as KayitYazSonucu;
        this.gonderildi = gonderilmedi !== true;
        this.surumler.set(anahtar, kayit.surum);
        if (durumMu) this.kabulEt(govde.deger, kayit, (baskasi ?? []) as { alan: Alan; deger: unknown }[]);
        this.ayar.yazildi?.(anahtar);
        // Kayıt yazıldı ama ondan türeyen takım değişimi gidemedi: ağ hatasıyla aynı yoldan yeniden denenir.
        if (yenidenDene === true) throw new Error('Takım değişimi bekliyor.');
      }).catch(async (h: unknown) => {
        if (!durumMu || nedeni(h) !== ALAN_CAKISMASI) throw h;
        await this.guncelKaydiAl(anahtar, govde.deger, alanlar, h);
        this.yazilamayan.add(anahtar);
      });
    }
    this.yolda.add(anahtar);
    this.yazilamayan.delete(anahtar);
    is.then(() => { this.yazmaUyarildi = false; }, (h: unknown) => {
      this.yazilamayan.add(anahtar);
      const d = durumKodu(h);
      if (d === 409) {
        this.durdu = true;
        this.ayar.uyar(nedeni(h) === BASKA_IS_EMRI ? kopruHatasi(h).hata : CATISMA_ILETISI);
      } else if (d === 403 || d === 401) {
        this.durdu = true;
        this.ayar.uyar(YETKI_ILETISI);
      } else if (d >= 400 && d < 500) {
        // Sunucunun reddettiği kayıt (geçersiz değer) yinelenmez; sonraki değişiklik yeniden dener.
        this.ayar.uyar(RET_BASI + kopruHatasi(h).hata);
      } else {
        this.denemeler.set(anahtar, setTimeout(() => { this.planla(anahtar); }, YENIDEN_DENEME_MS));
        if (!this.yazmaUyarildi) { this.yazmaUyarildi = true; this.ayar.uyar(YAZMA_HATASI_ILETISI); }
      }
    }).finally(() => {
      this.yolda.delete(anahtar);
      if (this.sirada.delete(anahtar)) this.planla(anahtar);
      this.durumuBildir();
    });
  }
}
