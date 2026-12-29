import { randomUUID } from 'node:crypto';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { lotAkisiOku } from '../ayar.ts';
import { cikanPaylar, lotlaKayit, sorulanLot } from '../lot-akisi.ts';
import { girisKontroluKabul } from '../ortak-adimlar.ts';
import { alan, gunEkle, kartGovdesi, liste, rotaAdimi, sayi, siparisGovdesi } from '../senaryolar/uretim.ts';
import type { Cevap, SenaryoBaglami } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

// Hata yapan insan senaryolarının ortak atölyesi: her senaryo kendi istasyonlarını, malzemesini ve emrini açar; sayılar başka işe karışmaz.
export const PLANLAMA: Hesap = 'ornek.planlama';
export const MUDUR: Hesap = 'ornek.mudur';
export const KALITE: Hesap = 'ornek.kalite';
export const DEPO: Hesap = 'ornek.depo';
export const OPERATOR: Hesap = 'ornek.operator1';
export const OPERATOR2: Hesap = 'ornek.operator2';
export const ATOLYE_ROLLERI: readonly Hesap[] = [PLANLAMA, MUDUR, KALITE, DEPO, OPERATOR, OPERATOR2];

// TIKLAMA-SENARYOLARI.md örnek parçası: adet başına 2,5 kg hammadde.
export const PARCA_KG = 2.5;

// Adım düştü ve kayda geçti; senaryonun gerisi anlamsızdır. `hataKos` bunu yutar, başka hatayı yutmaz.
export class Durdu extends Error {}

export interface Istasyon { id: number; kod: string; makineId: number }
export interface Parca { mamulNo: number; hammaddeNo: number; revId: number }
export interface IsEmri { id: number; opNo: number; ist: Istasyon }
export interface Emir { id: number; no: string; adet: number; parca: Parca; isler: IsEmri[]; kart: number | null }

type Yontem = 'GET' | 'POST';
// İstasyonda ya da firmada duran malzeme, parça adediyle: işlenmemiş hammadde ve adım hâlini almış parça. `eksi` sıfırın altındaki satır sayısıdır.
export interface Duran { ham: number; islenmis: number; eksi: number }
export interface RotaEki { donusKontrolu?: 'gkk' | 'adet_hasar'; fasonOp?: { opNo: number; firmaId: number } }
export type Sayilar = Readonly<Record<string, number | string | boolean | null>>;

export interface Teslim { id: number; no: string; surum: number; miktar: string; statuId: number | null }
export interface Siparis { id: number; satirId: number; projeId: number; firmaId: number }
// Bir konumdaki bakiye satırı, parça adediyle.
export interface Satir { partiId: number | null; statuId: number | null; kalite: string; adet: number }

// Temiz biten senaryonun tezgâhları ertesi günün senaryolarına kalır: her gün yenisi açılsa plan hesabı gerçek atölyede olmayan biçimde
// ağırlaşır (4864). Aynı gün verilmez; hangi senaryonun yenisini açtığı koşma sırasına bağlı kalırdı.
const BOSTA = new WeakMap<object, { gun: number; ist: Istasyon }[]>();

const metin = (d: unknown): string => JSON.stringify(d) ?? 'yok';

export class Atolye {
  readonly b: SenaryoBaglami;
  readonly bugun = tesisGunu(Date.now());
  // Tohumun kodu üç heceliktir (1000 seçenek): yirmi senaryoda aynı sırada iki kod çakışabilir ve iş 409 ile durur; bu yüzden kod kendi ekini taşır.
  private readonly ek: string;
  private sira = 0;
  private readonly alinan: Istasyon[] = [];
  private readonly tutulan = new Set<string>();
  private readonly surenler = new Map<unknown, unknown>();
  private readonly lotAkisi = lotAkisiOku();
  constructor(b: SenaryoBaglami) {
    this.b = b;
    this.ek = b.rastgele.aralik(0, 36 ** 5 - 1).toString(36).toUpperCase().padStart(5, '0');
  }

  kod(tur: string): string {
    this.sira += 1;
    return `BNZ-${tur.toUpperCase()}-${this.ek}${String(this.sira)}`;
  }

  async tamam(rol: Hesap, ad: string, yontem: Yontem, yol: string, govde?: unknown): Promise<unknown> {
    const c = await this.b.bekle(rol, ad, yontem, yol, 200, govde);
    if (c === null) throw new Durdu(ad);
    return c;
  }

  // Reddedilmesi gereken istek: durum kodu ve iletide aranan söz birlikte tutmalıdır; başka nedenle ret geçti sayılmaz.
  async ret(rol: Hesap, ad: string, yontem: Yontem, yol: string, govde: unknown, durum: number, ileti: RegExp): Promise<void> {
    const gecti = await this.b.adim(rol, ad, async () => {
      const c = await this.b.rol(rol).istek(yontem, yol, govde);
      const mesaj = metin(c.govde);
      const uygun = c.durum === durum && ileti.test(mesaj);
      return { yontem, yol, beklenen: `${String(durum)} ${ileti.source}`, gelen: String(c.durum), ileti: mesaj.slice(0, 400), ...(uygun ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!gecti) throw new Durdu(ad);
  }

  // Beklenen sayı koddan değil karardan yazılır; `kaynak` kart numarası ya da elle hesaptır ve kayda geçer.
  async sayilar(rol: Hesap, ad: string, kaynak: string, beklenen: Sayilar, oku: () => Promise<Sayilar>): Promise<void> {
    const gecti = await this.b.adim(rol, ad, async () => {
      // Yalnız okuma hatası yinelenir: yanlış sayı ikinci okumada düzelse de ilk seferde düşer (KURGU T25).
      const g = await oku().catch(() => oku());
      const sirali = (s: Sayilar): string => Object.keys(beklenen).map((k) => `${k} ${String(s[k])}`).join(', ');
      const ayni = Object.keys(beklenen).every((k) => Object.is(beklenen[k], g[k]));
      return { beklenen: sirali(beklenen), gelen: sirali(g), ileti: kaynak, ...(ayni ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!gecti) throw new Durdu(ad);
  }

  async oku(rol: Hesap, yol: string): Promise<unknown> {
    const c = await this.b.rol(rol).istek('GET', yol);
    if (c.durum !== 200) throw new Error(`GET ${yol}: ${String(c.durum)} ${metin(c.govde).slice(0, 300)}`);
    return c.govde;
  }

  // Bakiye stoğun okuma ucundan, adede çevirme örnek parçanın 2,5 kg'ından gelir.
  async durumlar(malzemeNo: number, konumKod: string): Promise<Satir[]> {
    const hm = await this.oku(DEPO, `/api/stok/malzemeler/${String(malzemeNo)}`);
    return liste(hm, 'bakiyeler').filter((x) => alan(x, 'konumKod') === konumKod).map((x) => ({
      partiId: alan(x, 'partiId') as number | null, statuId: alan(x, 'statuId') as number | null, kalite: String(alan(x, 'kaliteDurumu')),
      adet: Math.round(Number(alan(x, 'miktar')) * 1000) / 1000 / PARCA_KG,
    }));
  }

  async duran(malzemeNo: number, konumKod: string): Promise<Duran> {
    const l = await this.durumlar(malzemeNo, konumKod);
    const topla = (s: readonly Satir[]): number => s.reduce((n, x) => n + x.adet, 0);
    return { ham: topla(l.filter((x) => x.statuId === null)), islenmis: topla(l.filter((x) => x.statuId !== null)), eksi: l.filter((x) => x.adet < 0).length };
  }

  // Emirdeki operasyonun sayıları: bitmişte kapanış adedi, sürerken sayım toplamı.
  async sayim(e: { id: number }, isEmriId: number): Promise<{ saglam: number | null; hurda: number | null; hatali: number | null; durum: string }> {
    const g = await this.oku(MUDUR, `/api/adimli-emirler/${String(e.id)}`);
    const is = liste(g, 'emir', 'isEmirleri').find((x) => alan(x, 'id') === isEmriId);
    // Hiç sayılmamış operasyonda sayı boştur, sıfır değildir.
    const n = (k: string): number | null => (alan(is, 'sayim') == null ? null : sayi(is, 'sayim', k));
    return { saglam: n('saglam'), hurda: n('hurda'), hatali: n('hatali'), durum: String(alan(is, 'durum')) };
  }

  async istasyonlar(adlar: readonly string[], { vardiyali = true, yeni: yeniAc = false } = {}): Promise<Istasyon[]> {
    if (!vardiyali || yeniAc) {
      // Başka senaryo vardiyalı ve boş tezgâh bekler; ayrı açılan ortak havuza girmez.
      const yeni = await this.istasyonAc(adlar, vardiyali);
      for (const ist of yeni) this.tut(ist);
      return yeni;
    }
    const bosta = BOSTA.get(this.b.rol) ?? [];
    const eski = bosta.filter((x) => x.gun < this.b.gun).slice(0, adlar.length);
    const sonuc = eski.length === adlar.length ? eski.map((x) => x.ist) : await this.istasyonAc(adlar);
    if (eski.length === adlar.length) BOSTA.set(this.b.rol, bosta.filter((x) => !eski.includes(x)));
    this.alinan.push(...sonuc);
    return sonuc;
  }

  // Dış sisteme bağlanan tezgâh başka senaryoya verilmez: sayımı artık terminalden girilmez.
  tut(ist: Istasyon): void { this.tutulan.add(ist.kod); }

  // Bitmemiş işi olan tezgâh da bırakılmaz: süren iş sonraki senaryonun başlatmasını reddettirir.
  birak(): void {
    const dolu = new Set([...this.tutulan, ...this.surenler.values()]);
    const bos = this.alinan.filter((x) => !dolu.has(x.kod)).map((ist) => ({ gun: this.b.gun, ist }));
    BOSTA.set(this.b.rol, [...(BOSTA.get(this.b.rol) ?? []), ...bos]);
  }

  private async istasyonAc(adlar: readonly string[], vardiyali = true): Promise<Istasyon[]> {
    const im = await this.tamam(MUDUR, 'iş merkezi aç', 'POST', '/api/is-merkezleri', { kod: this.kod('him'), ad: this.kod('merkez'), aciklama: null });
    // Vardiyasız tezgâhta süren iş başka emirlerin plan yazımını da etkiler (4869); yalnız onu sınayan senaryo vardiyasız açar.
    if (vardiyali) await this.haftaKur(sayi(im, 'id'));
    const sonuc: Istasyon[] = [];
    for (const ad of adlar) {
      const ist = await this.tamam(MUDUR, `${ad} istasyonu aç`, 'POST', '/api/istasyonlar',
        { kod: this.kod('hist'), ad: this.kod(ad), isMerkeziId: sayi(im, 'id'), tip: 'talasli', uretimAlani: true });
      const mak = await this.tamam(MUDUR, `${ad} tezgâhı aç`, 'POST', '/api/makineler', { kod: this.kod('hmak'), ad: this.kod('tezgah'), istasyonId: sayi(ist, 'id') });
      sonuc.push({ id: sayi(ist, 'id'), kod: String(alan(ist, 'kod')), makineId: sayi(mak, 'id') });
    }
    return sonuc;
  }

  private async haftaKur(isMerkeziId: number): Promise<void> {
    const vardiyaAdi = this.kod('hvardiya');
    const vardiyalar = await this.tamam(MUDUR, 'vardiya aç', 'POST', '/api/vardiyalar', { ad: vardiyaAdi, baslangic: '08:00', bitis: '18:00', molalar: [], aktif: true });
    const vardiyaId = sayi(liste(vardiyalar, 'vardiyalar').find((v) => alan(v, 'ad') === vardiyaAdi), 'id');
    for (let gun = 1; gun <= 7; gun += 1) {
      await this.tamam(MUDUR, 'iş merkezinin haftasını kur', 'POST', '/api/vardiya-matrisi/degistir', { isMerkeziId, gun, vardiyaId, acik: true });
    }
  }

  async kart(tur: 'hammadde' | 'mamul', adimSayisi = 0): Promise<number> {
    const kimlik = this.kod('hkart').toLowerCase();
    const ad = this.kod(tur === 'mamul' ? 'parca' : 'cubuk');
    const yol = `/api/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
    const govde = (stokKodu: string, durum: string, surum: number | null): Record<string, unknown> => {
      const g = kartGovdesi(tur, kimlik, stokKodu, ad, durum, surum);
      if (tur === 'hammadde') (alan(g, 'kayit', 'com') as Record<string, unknown>)['birim'] = 'kg';
      else (g['kayit'] as Record<string, unknown>)['ops'] = Array.from({ length: adimSayisi }, (_, i) => (i === 0 ? { no: 10, kod: 'TRN', ad: 'Torna (CNC)' } : { no: (i + 1) * 10, kod: 'FRZ', ad: 'Freze (CNC)' }));
      return g;
    };
    const taslak = await this.tamam(PLANLAMA, `${tur} kartı taslak`, 'POST', yol, govde(tur === 'mamul' ? 'MM-BNZ-00001' : 'HM-BNZ-00001', 'taslak', null));
    const stokKodu = String(alan(taslak, 'stok_kodu'));
    const onayda = await this.tamam(PLANLAMA, `${tur} kartı onaya gönder`, 'POST', yol, govde(stokKodu, 'onayda', sayi(taslak, 'surum')));
    await this.tamam(KALITE, `${tur} kartını onayla`, 'POST', yol, govde(stokKodu, 'aktif', sayi(onayda, 'surum')));
    const arama = await this.tamam(PLANLAMA, `${tur} kartını ara`, 'GET', `/api/malzemeler/secim-ara?q=${encodeURIComponent(stokKodu)}`);
    return sayi(liste(arama, 'sonuclar').find((s) => alan(s, 'kod') === stokKodu), 'id');
  }

  // Onaylanan kartın ilk rota taslağını dakikalık tarama da açar (#688); araya girdiyse planlamacı açılmış taslakla sürer.
  private async rotaTaslagi(mamulNo: number): Promise<number> {
    const ad = 'rota taslağı aç', yol = `/api/rota/urunler/${String(mamulNo)}/taslak-ac`;
    let revId: number | null = null;
    await this.b.adim(PLANLAMA, ad, async () => {
      const c = await this.b.rol(PLANLAMA).istek('POST', yol, { kaynak: { tur: 'kart' } });
      const ortak = { yontem: 'POST', yol, beklenen: '200 ya da kendiliğinden açılmış taslak', gelen: String(c.durum) };
      if (c.durum === 200) { revId = sayi(c.govde, 'id'); return ortak; }
      const acik = c.durum === 409 ? liste(await this.oku(PLANLAMA, `/api/rota/urunler/${String(mamulNo)}`), 'revizyonlar').find((r) => alan(r, 'durum') === 'taslak') : undefined;
      if (acik === undefined) return { ...ortak, sonuc: 'dustu' as const, ileti: metin(c.govde).slice(0, 400) };
      revId = sayi(acik, 'id');
      return { ...ortak, ileti: 'Taslağı dakikalık tarama açmış.' };
    });
    if (revId === null) throw new Durdu(ad);
    return revId;
  }

  // Rota OP 10, 20, 30...: her operasyon kendi istasyonunda, hammadde ilk adıma girer.
  async parca(ist: readonly Istasyon[], ek: RotaEki = {}): Promise<Parca> {
    const mamulNo = await this.kart('mamul', ist.length);
    const hammaddeNo = await this.kart('hammadde');
    const secenek = await this.tamam(PLANLAMA, 'rota seçenekleri', 'GET', '/api/rota/secenekler');
    const tip = (k: string): number => sayi(liste(secenek, 'operasyonTipleri').find((x) => alan(x, 'kod') === k), 'id');
    const revId = await this.rotaTaslagi(mamulNo);
    const rev = await this.tamam(PLANLAMA, 'rota taslağını oku', 'GET', `/api/rota/revizyonlar/${String(revId)}`);
    const adimlar = ist.map((x, i) => ({
      ...rotaAdimi((i + 1) * 10, tip(i === 0 ? 'TRN' : 'FRZ'), `Adım ${String((i + 1) * 10)}`, x.makineId, null),
      bilesenler: i === 0 ? [{ malzemeId: hammaddeNo, miktar: PARCA_KG, fireYuzde: 0 }] : [],
      ...(ek.fasonOp?.opNo === (i + 1) * 10
        ? { kaynak: { tur: 'fason', id: ek.fasonOp.firmaId }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3, donusKontrolu: ek.donusKontrolu ?? 'gkk' }
        : {}),
    }));
    const kayit = await this.tamam(PLANLAMA, 'rotayı kaydet', 'POST', `/api/rota/revizyonlar/${String(revId)}/kaydet`, { surum: sayi(rev, 'revizyon', 'surum'), aciklama: this.kod('rota'), adimlar });
    const gonder = await this.tamam(PLANLAMA, 'rotayı onaya gönder', 'POST', `/api/rota/revizyonlar/${String(revId)}/onaya-gonder`, { surum: sayi(kayit, 'surum') });
    await this.tamam(MUDUR, 'rotayı onayla, yürürlüğe al', 'POST', `/api/rota/revizyonlar/${String(revId)}/onayla`, { surum: sayi(gonder, 'surum'), yururlugeAl: true });
    return { mamulNo, hammaddeNo, revId };
  }

  // Örnek parçanın satış fiyatı 100 TL, KDV %20 (TIKLAMA-SENARYOLARI.md).
  async siparisAc(mamulNo: number, adet: number): Promise<Siparis> {
    const firmaId = await this.firmaAc(PLANLAMA, { tur: 'musteri' });
    const no = this.kod('ms'), termin = gunEkle(this.bugun, 20);
    const sip = await this.tamam(PLANLAMA, 'satış siparişi aç', 'POST', '/api/siparisler/ekle', siparisGovdesi(firmaId, no, this.bugun, termin, mamulNo, adet, null));
    const id = sayi(sip, 'id');
    const gu = await this.tamam(MUDUR, 'sipariş fiyatını gir', 'POST', `/api/siparisler/${String(id)}/guncelle`,
      { ...siparisGovdesi(firmaId, no, this.bugun, termin, mamulNo, adet, '100'), surum: sayi(sip, 'surum') });
    await this.tamam(MUDUR, 'siparişi onayla', 'POST', `/api/siparisler/${String(id)}/onayla`, { surum: sayi(gu, 'surum') });
    const oku = await this.tamam(PLANLAMA, 'siparişi oku', 'GET', `/api/siparisler/${String(id)}`);
    const proje = await this.tamam(PLANLAMA, 'siparişten proje aç', 'POST', `/api/projeler/siparisten/${String(id)}/ac`,
      { kod: this.kod('p').replace(/-/g, '.'), ad: this.kod('proje'), baslangic: this.bugun, bitis: termin, aciklama: null });
    return { id, satirId: sayi(oku, 'satirlar', 0, 'id'), projeId: sayi(proje, 'id'), firmaId };
  }

  // Bütün operasyonlar sayılır, parça her seferinde teslim edilip alınır; emir biter, ürün depoya girer.
  async bastanSona(e: Emir): Promise<void> {
    for (const [i, is] of e.isler.entries()) {
      await this.tamamla(e, is, e.adet);
      const sonraki = e.isler[i + 1];
      if (sonraki !== undefined) await this.teslimAl(OPERATOR, ...await this.parcaGonder(e, is, sonraki, e.adet));
    }
  }

  // Biten ürünü depo sevke bırakır, firma kendisi alır; dönen kimlik depoda çıkışını bekleyen kalemdir.
  async sevkeBirak(e: Emir): Promise<number> {
    const c = await this.tamam(DEPO, 'ürünü sevke bırak (firma alır)', 'POST', '/api/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(e.id)}`], tasima: 'firma' });
    return sayi(c, 'kalemIdleri', 0);
  }

  async emirAc(parca: Parca, ist: readonly Istasyon[], adet: number, siparis: Siparis | null = null): Promise<Emir> {
    const e = await this.tamam(PLANLAMA, 'rotadan üretim emri aç', 'POST', `/api/rota/revizyonlar/${String(parca.revId)}/emre-kopyala`,
      { adet, teslim: gunEkle(this.bugun, 20), stoktanRezerve: false, projeId: siparis?.projeId ?? null, ...(siparis === null ? { emirTuru: 'stok' } : { siparisSatiriId: siparis.satirId }) });
    const id = sayi(e, 'uretimEmriId');
    const oku = await this.tamam(PLANLAMA, 'emri oku', 'GET', `/api/adimli-emirler/${String(id)}`);
    const isler = liste(oku, 'emir', 'isEmirleri').slice().sort((x, y) => sayi(x, 'sira') - sayi(y, 'sira'))
      .map((x, i) => ({ id: sayi(x, 'id'), opNo: sayi(x, 'opNo'), ist: ist[i] as Istasyon }));
    const fasonlar = new Set(liste(oku, 'emir', 'isEmirleri').filter((x) => alan(x, 'kaynak', 'tur') === 'fason').map((x) => sayi(x, 'id')));
    await this.yayinla(isler.filter((x) => !fasonlar.has(x.id)));
    return { id, no: String(alan(oku, 'emir', 'emirNo')), adet, parca, isler, kart: null };
  }

  // Yayınlanmamış iş terminalden başlatılmaz (2189-1 a).
  async yayinla(isler: readonly { id: number }[]): Promise<void> {
    const paketler = await this.tamam(PLANLAMA, 'Hazırlık paketlerini oku', 'GET', '/api/arkon/belgeler/pkgs');
    for (const ie of isler) {
      const pkgId = `tmi-ie-${String(ie.id)}`;
      const p = liste(paketler, 'belgeler').find((x) => alan(x, 'kimlik') === pkgId);
      const govde = alan(p, 'govde');
      if (typeof govde !== 'object' || govde === null) throw new Error(`${pkgId} Hazırlık'ta yok`);
      await this.tamam(PLANLAMA, "Hazırlık'ta yayınla", 'POST', `/api/arkon/belgeler/pkgs/${pkgId}/yaz`,
        { taban: null, govde: { ...govde, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' });
    }
  }

  // Depo malzemeyi kabul eder, kalite girişte onaylar; malzeme depoda serbesttir.
  async malzemeGelsin(hammaddeNo: number, adet: number): Promise<{ partiId: number; konumId: number }> {
    const etiket = this.kod('tp').slice(0, 30);
    const kabul = await this.tamam(DEPO, 'hammadde kabul', 'POST', '/api/stok/mal-kabul', {
      tur: 'diger', irsaliyeNo: this.kod('irs').slice(0, 30),
      satirlar: [{ malzemeId: hammaddeNo, miktar: String(adet * PARCA_KG), parti: { tedarikciPartiNo: etiket, dokumNo: null, sertifikaNo: null } }],
    });
    if (!(await girisKontroluKabul(this.b, kabul))) throw new Durdu('giriş kontrolü');
    const p = liste(await this.oku(DEPO, `/api/stok/partiler?malzemeId=${String(hammaddeNo)}`), 'satirlar').find((x) => alan(x, 'tedarikciPartiNo') === etiket);
    const hm = await this.oku(DEPO, `/api/stok/malzemeler/${String(hammaddeNo)}`);
    const partiId = sayi(p, 'id');
    const k = liste(hm, 'bakiyeler').find((x) => alan(x, 'partiId') === partiId && Number(alan(x, 'miktar')) > 0);
    return { partiId, konumId: sayi(k, 'konumId') };
  }

  // Dönen kimlik malzemenin istasyondaki lotudur. Üretim lotu akışında depodan verilen pay işin kendi lotuna (UL) geçer ve depodaki lot numarasıyla
  // istasyonda aranmaz; eski akışta ikisi aynıdır.
  async malzemeVer(e: Emir, stok: { partiId: number; konumId: number }, adet = e.adet): Promise<number> {
    const hedef = e.isler[0] as IsEmri;
    const lotlar = async (): Promise<number[]> => (await this.durumlar(e.parca.hammaddeNo, `IST-${String(hedef.ist.id)}`)).flatMap((x) => (x.partiId === null ? [] : [x.partiId]));
    const once = this.lotAkisi ? await lotlar() : [];
    const t = await this.gonder(DEPO, { malzemeId: e.parca.hammaddeNo, miktar: String(adet * PARCA_KG), partiId: stok.partiId, statuId: null,
      kaynak: { konumId: stok.konumId }, hedef: { istasyonId: hedef.ist.id }, uretimEmriId: e.id, isEmriId: hedef.id, kartOnayi: true });
    await this.teslimAl(OPERATOR, t);
    return this.lotAkisi ? (await lotlar()).find((x) => !once.includes(x)) ?? stok.partiId : stok.partiId;
  }

  async gonder(rol: Hesap, govde: Record<string, unknown>): Promise<Teslim> {
    const c = await this.tamam(rol, 'teslim et', 'POST', '/api/stok/teslimler/gonder', { not: null, kaynakKimligi: randomUUID(), ...govde });
    return { id: sayi(c, 'teslim', 'id'), surum: sayi(c, 'teslim', 'surum'), miktar: String(alan(c, 'teslim', 'miktar')), no: String(alan(c, 'teslim', 'no')), statuId: (govde['statuId'] ?? null) as number | null };
  }

  async teslimAl(rol: Hesap, ...teslimler: readonly Teslim[]): Promise<void> {
    for (const t of teslimler) await this.tamam(rol, 'teslim al', 'POST', `/api/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: t.miktar });
  }

  // Terminalin sunucuya yazdığı satır; ret 200 ile döner, bu yüzden cevabın içi okunur.
  async kayitIste(rol: Hesap, tur: 'events' | 'counts', satirlar: readonly Record<string, unknown>[]): Promise<Cevap> {
    for (const s of tur === 'events' ? satirlar : []) {
      if (s['state'] === 'done') this.surenler.delete(s['pkgId']);
      else this.surenler.set(s['pkgId'], s['machine']);
    }
    return this.b.rol(rol).istek('POST', `/api/arkon/kayitlar/${tur}/ekle`, { satirlar, kaynak: 'y1' });
  }

  async kayit(rol: Hesap, ad: string, tur: 'events' | 'counts', satir: Record<string, unknown>): Promise<void> {
    const yol = `/api/arkon/kayitlar/${tur}/ekle`;
    const gecti = await this.b.adim(rol, ad, async () => {
      let c = await this.kayitIste(rol, tur, [satir]);
      const lot = this.lotAkisi ? await sorulanLot(String(alan(c.govde, 'reddedilen', 0, 'ileti') ?? ''), 0, (y) => this.oku(DEPO, y)) : null;
      if (lot !== null) c = await this.kayitIste(rol, tur, [lotlaKayit(satir, lot)]);
      const red = alan(c.govde, 'reddedilen');
      const uygun = c.durum === 200 && Array.isArray(red) && red.length === 0;
      return { yontem: 'POST', yol, beklenen: '200, reddedilen boş', gelen: String(c.durum), ileti: metin(c.govde).slice(0, 400), ...(uygun ? {} : { sonuc: 'dustu' as const }) };
    });
    if (!gecti) throw new Durdu(ad);
  }

  // Birden çok lotu olan işte terminal kartı okutturur; okutulan kart başlatma ve sayımla gider.
  async kartSec(e: Emir, partiId: number): Promise<number> {
    const c = await this.tamam(DEPO, 'emrin malzeme kartlarını oku', 'GET', `/api/stok/uretim-emirleri/${String(e.id)}/refakat-partileri`);
    return sayi(liste(c, 'partiler').find((x) => alan(x, 'partiId') === partiId), 'id');
  }

  satir(is: IsEmri, ek: Record<string, unknown>): Record<string, unknown> {
    return { cid: this.kod('cid'), pkgId: `tmi-ie-${String(is.id)}`, machine: is.ist.kod, ...ek };
  }

  async baslat(e: Emir, is: IsEmri, rol: Hesap = OPERATOR): Promise<void> {
    await this.kayit(rol, `OP ${String(is.opNo)} başlat`, 'events', this.satir(is, { state: 'running', ...(e.kart === null ? {} : { refakatPartisiId: e.kart }) }));
  }

  async say(is: IsEmri, adet: number, rol: Hesap = OPERATOR, kart: number | null = null): Promise<void> {
    await this.kayit(rol, `OP ${String(is.opNo)}: ${adet > 0 ? '+' : ''}${String(adet)} sağlam`, 'counts', this.satir(is, { kind: 'good', delta: adet, ...(kart === null ? {} : { refakatPartisiId: kart }) }));
  }

  // Ölçüsü tanımlı olmayan parçanın bekleyen sayımı yalnız gerekçeyle onaylanır (4901).
  async ilkParca(e: Emir, is: IsEmri): Promise<void> {
    await this.tamam(KALITE, `OP ${String(is.opNo)}: ilk parça onayı`, 'POST', `/api/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: 'onay', isEmriId: is.id, gerekce: 'Benzetim: kontrol planı yok' });
  }

  async bitir(is: IsEmri, rol: Hesap = OPERATOR): Promise<void> {
    await this.kayit(rol, `OP ${String(is.opNo)} bitir`, 'events', this.satir(is, { state: 'done' }));
  }

  async hurda(is: IsEmri, adet: number, neden: string, rol: Hesap = OPERATOR, kart: number | null = null): Promise<void> {
    await this.kayit(rol, `OP ${String(is.opNo)}: ${adet > 0 ? '+' : ''}${String(adet)} hurda`, 'counts', this.satir(is, { kind: 'scrap', delta: adet, reason: neden, ...(kart === null ? {} : { refakatPartisiId: kart }) }));
  }

  async hurdaNedeni(): Promise<string> {
    const g = await this.tamam(KALITE, 'hurda nedenlerini oku', 'GET', '/api/hurda-nedenleri');
    return String(alan(liste(g, 'nedenler').find((x) => alan(x, 'aktif') !== false), 'kod'));
  }

  // İlk parça onayı bitişten önce gelir: talaşlı adım onaysız bitmez (744 a).
  async tamamla(e: Emir, is: IsEmri, adet: number, rol: Hesap = OPERATOR): Promise<void> {
    await this.baslat(e, is, rol);
    await this.say(is, adet, rol);
    await this.ilkParca(e, is);
    await this.bitir(is, rol);
  }

  // Terminalin "Teslim et"i: istasyonun sepetinde bu emrin çıkan parçası sıradaki istasyona gider; üretim lotu akışında her lot ayrı teslimdir.
  async parcaGonder(e: Emir, kaynak: IsEmri, hedef: IsEmri, adet: number, rol: Hesap = OPERATOR): Promise<[Teslim, ...Teslim[]]> {
    const sepet = await this.tamam(rol, `OP ${String(kaynak.opNo)} çıkan parçayı gör`, 'GET',
      `/api/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(kaynak.ist.id)}&uretimEmriId=${String(e.id)}`);
    const emrin = liste(sepet, 'cikan').filter((x) => alan(x, 'uretimEmriId') === e.id);
    if (emrin.length === 0) throw new Error(`OP ${String(kaynak.opNo)} sepetinde emrin çıkan parçası yok`);
    const paylar = this.lotAkisi ? cikanPaylar(emrin, adet * PARCA_KG) : [{ malzemeId: sayi(emrin[0], 'malzemeId'), partiId: alan(emrin[0], 'partiId'), statuId: alan(emrin[0], 'statuId'), miktar: adet * PARCA_KG }];
    const teslimler: Teslim[] = [];
    for (const s of paylar) {
      teslimler.push(await this.gonder(rol, { malzemeId: s.malzemeId, miktar: String(s.miktar), partiId: s.partiId, statuId: s.statuId,
        kaynak: { istasyonId: kaynak.ist.id }, hedef: { istasyonId: hedef.ist.id }, uretimEmriId: e.id, isEmriId: hedef.id }));
    }
    return teslimler as [Teslim, ...Teslim[]];
  }

  // Terminalin "Hatalı"sı; dönen kayıt kalitenin kararını bekler.
  async hatali(e: Emir, is: IsEmri, adet: number, neden: string, rol: Hesap = OPERATOR): Promise<number> {
    const c = await this.tamam(rol, `OP ${String(is.opNo)}: ${String(adet)} hatalı ayır`, 'POST', `/api/uretim-emirleri/${String(e.id)}/hatali`,
      { isEmriId: is.id, hurdaNedeniKodu: neden, adet, aciklama: null });
    return sayi(c, 'kayitId');
  }

  async karar(kayitId: number, karar: 'hurda' | 'rework' | 'kabul' | 'red'): Promise<unknown> {
    return this.tamam(KALITE, `hatalı parça kararı: ${karar}`, 'POST', `/api/kalite-merkezi/hatali/${String(kayitId)}/karar`,
      { karar, ncrKimlik: this.kod('ncr').toLowerCase(), ciddiyet: 'Minör', not: null });
  }

  // Kalitenin rework'ü öneridir; planlama adımı yazarak onaylar, sonra hatalı operasyonun tekrarına da tezgâh verir. Parça kola ayrıldıysa
  // adımlar kolun emrindedir; dönen emir adımların durduğu emirdir.
  async reworkPlanla(e: Emir, kayitId: number, ist: Istasyon): Promise<{ emir: Emir; rework: IsEmri; tekrar: IsEmri }> {
    const kayit = liste(await this.oku(PLANLAMA, `/api/hatali-parcalar?emirId=${String(e.id)}`), 'kayitlar').find((x) => alan(x, 'id') === kayitId);
    const emirId = sayi(kayit, 'hedefEmir', 'id'), reworkId = sayi(kayit, 'reworkIsEmriId');
    const yol = `/api/adimli-emirler/${String(emirId)}`;
    const oku = async (): Promise<unknown> => this.tamam(PLANLAMA, 'rework adımlarını oku', 'GET', yol);
    const adimlar = (g: unknown): unknown[] => liste(g, 'emir', 'isEmirleri').slice().sort((x, y) => sayi(x, 'sira') - sayi(y, 'sira'));
    const kaynak = { tur: 'makine', id: ist.makineId };
    const tip = sayi(liste(await this.oku(PLANLAMA, '/api/rota/secenekler'), 'operasyonTipleri').find((x) => alan(x, 'kod') === 'FRZ'), 'id');
    await this.tamam(PLANLAMA, 'rework önerisini onayla', 'POST', `/api/rework-onerileri/${String(sayi(kayit, 'oneri', 'id'))}/onayla`,
      { surum: sayi(kayit, 'oneri', 'surum'), adim: { ad: 'Rework', operasyonTipiId: tip, kaynak, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null }, sartnameler: [] });
    const once = await oku();
    const sira = adimlar(once).findIndex((x) => alan(x, 'id') === reworkId);
    const tekrar = adimlar(once)[sira + 1];
    await this.tamam(PLANLAMA, 'tekrar adımına tezgâh ver', 'POST', `${yol}/adim-kaynagi`, { opNo: sayi(tekrar, 'opNo'), kaynak, surum: sayi(await oku(), 'emir', 'surum') });
    const isler = [{ id: reworkId, opNo: sayi(adimlar(once)[sira], 'opNo'), ist }, { id: sayi(tekrar, 'id'), opNo: sayi(tekrar, 'opNo'), ist }] as const;
    await this.yayinla(isler);
    return { emir: { ...e, id: emirId, no: String(alan(once, 'emir', 'emirNo')) }, rework: isler[0], tekrar: isler[1] };
  }

  async firmaAc(rol: Hesap, ek: Record<string, unknown>): Promise<number> {
    return sayi(await this.tamam(rol, 'firma aç', 'POST', '/api/musteri-tedarikci/firmalar/ekle', { ad: this.kod('firma'), ...ek }), 'firma', 'id');
  }
}

export async function hataKos(b: SenaryoBaglami, is: (a: Atolye) => Promise<void>): Promise<void> {
  try {
    const a = new Atolye(b);
    await is(a);
    a.birak();
  } catch (hata) {
    if (!(hata instanceof Durdu)) throw hata;
  }
}
