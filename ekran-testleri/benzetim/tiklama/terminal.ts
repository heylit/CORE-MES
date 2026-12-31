import type { Locator, Page } from '@playwright/test';
import { alan } from '../senaryolar/uretim.ts';
import { AL_DUGMESI, BULMA_SURESI, EskimisSenaryo, IstekGitmedi, basiliTut, bekleGorunsun, dugme, listedenSec, pencereleriKapat, sayfaAc, sayiyiBekle, teslimiOnayla, tikla, varsaTikla, yaz, yazmayiBekle } from './ekran.ts';

// Üretim Terminali'nin düğmeleri: operatörün eliyle bastığı yerler. Sayılar ekrandan okunur, sunucuya sorulmaz.
const SAYIM = /\/api\/arkon\/kayitlar\/counts\/ekle$/;
const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;
const TESLIM = /\/api\/stok\/teslimler\/gonder$/;
const HATALI = /\/hatali[^/]*(\/ekle)?$/;
const ALMA = /\/api\/stok\/(teslimler\/\d+\/teslim-al|teslim-kutusu\/sepet\/cek)$/;
const SEPETTE_YOK = /sepetinde yok/;

// Hedef dolunca aynı işi büyük tuş yapar.
export const BITIR = /^(İşi bitir|Hedef doldu, işi bitir|Parça kalmadı, işi bitir)/;

const OLCME_SURESI = 3_000;

const kacir = (metin: string): string => metin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const makineDolu = (red: unknown): boolean => alan(red, 'makineDolu') !== undefined;
const lotSorusu = (red: unknown): boolean => JSON.stringify(red ?? null).includes('"neden":"lot-secilmeli"');

const sayiBul = (metin: string, desen: RegExp, ne: string): number => {
  const m = desen.exec(metin)?.[1];
  if (m === undefined) throw new EskimisSenaryo(`"${ne}" okunamadı: ${metin.slice(0, 120)}`);
  return Number(m.replace(/\./g, '').replace(',', '.'));
};

// Malzeme sayfalarındaki adet: Teslim al "burada 4 / 6 m", Teslim et "Gitti 3 Burada 4". null: ekran sayıyı okuyamadı, "—" yazıyor.
export function sayfadakiAdet(metin: string, etiket: string): number | null {
  if (new RegExp(`${etiket}\\s*—`).test(metin)) return null;
  return sayiBul(metin, new RegExp(`${etiket}\\s*(-?[\\d.,]*\\d)`), etiket);
}

// "Hangi lotla?" cevaplanır; gösterilen lotlar döner.
async function lotSec(pencere: Locator, lot?: string): Promise<string[]> {
  const lotlar = pencere.getByRole('group', { name: 'Bu istasyondaki lotlar' }).getByRole('button');
  const gosterilen = await lotlar.allInnerTexts();
  await tikla('Lot', lot === undefined ? lotlar : lotlar.filter({ hasText: lot }));
  return gosterilen;
}

export class Terminal {
  readonly sayfa: Page;
  // "Hangi lotla?" penceresinin gösterdiği lotlar, soruldukça.
  readonly sorulanLotlar: string[][] = [];
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async ac(): Promise<void> {
    await sayfaAc(this.sayfa, '/uretim-terminali');
    await this.hazir();
  }

  async hazir(): Promise<void> {
    await bekleGorunsun('İyi parça sayacı', this.sayfa.locator('.tc-ie-sayi > b'), 30_000);
    await varsaTikla(this.sayfa.getByRole('button', { name: /^(Başlayalım|Şimdi değil)$/ }), 1_000);
  }

  private async ad(ne: string, l: Locator): Promise<string> {
    return await (await bekleGorunsun(ne, l)).getAttribute('aria-label') ?? '';
  }

  async iyi(): Promise<number> {
    return sayiBul(await (await bekleGorunsun('İyi parça sayacı', this.sayfa.locator('.tc-ie-sayi > b'))).innerText(), /(-?[\d.,]+)/, 'İyi parça');
  }

  private readonly sayfalar = (): Locator => this.sayfa.locator('.tc-ay1-malzeme');

  // Alınacak ile verilecek ayrı sayfadadır. Teslim et adımı sayfasını her zaman açar.
  async teslimEtSayfasi(): Promise<Locator> {
    const bolum = this.sayfalar().getByRole('region', { name: 'Teslim et', exact: true });
    if (await bolum.filter({ visible: true }).count() === 0) await tikla('Teslim et adımı', this.adim('et'));
    return await bekleGorunsun('Teslim et sayfası', bolum);
  }

  private async malzemeKapat(): Promise<void> {
    await pencereleriKapat(this.sayfa);
    await tikla('Üretim adımı', this.adim('uretim'));
  }

  private adim(id: 'uretim' | 'al' | 'et'): Locator { return this.sayfa.locator(`.tc-akis [data-adim="${id}"]`); }

  // İşin girdisinden istasyonda duran, Teslim al sayfasından.
  async buradakiGirdi(): Promise<number | null> {
    await tikla('Teslim al adımı', this.adim('al'));
    const girdi = await bekleGorunsun('İşin malzemesi', this.sayfalar().getByRole('list', { name: 'İşin malzemesi' }).locator('.tc-isim-ust'));
    const adet = sayfadakiAdet(await girdi.innerText(), 'burada');
    await this.malzemeKapat();
    return adet;
  }

  private async verilecek(): Promise<number | null> {
    return sayfadakiAdet(await (await bekleGorunsun('Giden özeti', (await this.teslimEtSayfasi()).locator('.tc-sp-giden p'))).innerText(), 'Burada');
  }

  // Sayacın yanındaki Hatalı, Kalan ve Toplam. Hatalı parça da işlenmiştir: girilince Kalan iner, Toplam durur.
  async adetler(): Promise<{ hatali: number; kalan: number; toplam: number }> {
    const liste = await bekleGorunsun('Adetler', this.sayfa.getByRole('region', { name: 'Sayım' }).locator('.tc-ie-adetler'));
    const oku = async (tur: string, ne: string): Promise<number> => sayiBul(await liste.locator(`[data-tur="${tur}"] dd`).innerText({ timeout: BULMA_SURESI }), /^([\d.]+)$/, ne);
    return { hatali: await oku('hatali', 'Hatalı'), kalan: await oku('kalan', 'Kalan'), toplam: await oku('toplam', 'Toplam') };
  }

  async op(): Promise<number> {
    return sayiBul(await (await bekleGorunsun('Operasyon', this.sayfa.getByText(/^Op \d+ · /))).innerText(), /Op (\d+)/, 'Operasyon');
  }

  // Uyarı penceresi çıkarsa operatör geçer (engel varsayılanı "Uyarıyla geç"); geçilen uyarının metni döner.
  // Aynı malzemeden birden çok lot varsa ekran hangisiyle başlanacağını sorar; `lot` verilmezse ilki seçilir.
  async baslat(lot?: string): Promise<string[]> {
    const uyarilar: string[] = [];
    const cevap = await yazmayiBekle('İşi Başlat', this.sayfa, OLAY, async () => {
      await tikla('İşi Başlat', dugme(this.sayfa, /^(İşi Başlat|Devam et|Yeniden Başlat)/i));
      const pencere = this.sayfa.getByRole('dialog').filter({ visible: true });
      for (let n = 0; n < 4; n += 1) {
        await this.sayfa.waitForTimeout(700);
        if (await pencere.count() === 0) break;
        const metin = (await pencere.last().innerText()).replace(/\s+/g, ' ');
        if (/^Makine dolu/.test(metin)) break;
        if (/^Hangi lotla\?/.test(metin)) { this.sorulanLotlar.push(await lotSec(pencere.last(), lot)); continue; }
        if (!await varsaTikla(pencere.last().getByRole('button', { name: /başlat$|Okudum|geç$/i }).last())) throw new EskimisSenaryo(`Başlatma penceresi tanınmadı: ${metin.slice(0, 200)}`);
        uyarilar.push(metin);
      }
    }, makineDolu);
    // Makinede başka iş açıksa ekran sorar; operatör onu durdurup kendininkini başlatır.
    const red = alan(cevap, 'reddedilen');
    if (Array.isArray(red) && red.length > 0) {
      const p = await bekleGorunsun('Makine dolu penceresi', this.sayfa.getByRole('dialog', { name: 'Makine dolu' }));
      await yazmayiBekle('Durdur ve başlat', this.sayfa, /devral/, () => tikla('Durdur ve başlat', dugme(p, 'Durdur ve başlat')));
    }
    return uyarilar;
  }

  // Başka işe geçince duran iş, dönünce yeniden başlatılır.
  async calistir(): Promise<void> {
    if (await dugme(this.sayfa, /^(İşi Başlat|Devam et|Yeniden Başlat)/i).filter({ visible: true }).count() > 0) await this.baslat();
  }

  // `girendenFazla`: önceki operasyondan henüz bu kadar parça çıkmadı. Ekran bir kez gerekçe ister; sorarsa operatör yazar.
  private async gerekceYaz(girendenFazla: boolean): Promise<void> {
    if (!girendenFazla) return;
    const p = this.sayfa.getByRole('dialog', { name: 'Adıma girenden fazla' });
    if (!await p.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)) return;
    await yaz('Gerekçe', p.getByRole('textbox'), 'Parça önceki operasyonda sayılmadan işlendi');
    await tikla('Gerekçeyle', dugme(p, /^Gerekçeyle/));
  }

  // Ekranın sayıp göndermediği adet (4747) "eskimiş" değildir: senaryo ardından ekrandaki sayıyı sunucudakiyle karşılaştırır, farkı o yazar.
  private async sayimBekle(ne: string, is: () => Promise<void>): Promise<void> {
    try {
      await yazmayiBekle(ne, this.sayfa, SAYIM, is);
    } catch (h) {
      if (!(h instanceof IstekGitmedi)) throw h;
    }
  }

  async iyiArti(kez = 1, girendenFazla = false): Promise<void> {
    for (let n = 0; n < kez; n += 1) {
      await this.sayimBekle('İyi +1', async () => {
        await tikla('İyi +1', dugme(this.sayfa, /^İyi \+1/));
        await this.gerekceYaz(girendenFazla);
      });
    }
  }

  // Bağlantı yokken: istek gitmez, sayım cihazda kalır.
  async iyiArtiKopuk(kez = 1): Promise<void> {
    for (let n = 0; n < kez; n += 1) { await tikla('İyi +1', dugme(this.sayfa, /^İyi \+1/)); await this.sayfa.waitForTimeout(400); }
  }

  // Kaydedilen giriş pencerede kalırsa operatör aynı adedi ikinci kez yazar: açılan pencere boş olmalıdır.
  private async topluAc(): Promise<Locator> {
    await tikla('Toplu giriş', dugme(this.sayfa, /^Toplu giriş/));
    const p = await bekleGorunsun('Toplu giriş penceresi', this.sayfa.getByRole('dialog', { name: 'Toplu giriş' }));
    await sayiyiBekle('Açılan toplu girişte sağlam ve hatalı', ['', ''], () => Promise.all([p.getByLabel('Toplu sağlam').inputValue(), p.getByLabel('Toplu hatalı').inputValue()]), 0);
    return p;
  }

  async topluGiris(saglam: number, girendenFazla = false): Promise<void> {
    const p = await this.topluAc();
    await yaz('Sağlam', p.getByLabel('Toplu sağlam'), String(saglam));
    await this.sayimBekle('Toplu giriş', async () => {
      await tikla('Kaydet', dugme(p, 'Kaydet'));
      await this.gerekceYaz(girendenFazla);
    });
  }

  // Nedenler kendi sayfasında açılır; ekrana sığmazsa önce grup seçilir. Seçince sayfa kapanır, yazılan adetler yerinde durur.
  private async hataliNedeniSec(p: Locator): Promise<void> {
    await tikla('Hatalı nedenini seç', dugme(p, 'Hatalı nedenini seç'));
    const nedenler = await bekleGorunsun('Hatalı nedeni sayfası', this.sayfa.getByRole('radiogroup', { name: 'Hatalı nedeni' }));
    const neden = nedenler.getByRole('radio'), grup = nedenler.getByRole('group', { name: 'Gruplar' }).getByRole('button');
    if (await neden.filter({ visible: true }).count() === 0) await tikla('Neden grubu', grup);
    await tikla('Hatalı nedeni', neden);
  }

  // Hatalı parça sayım kuyruğundan geçmez, kaliteye ayrılır; bir giriş bir hatalı kaydıdır.
  // İşte birden çok lot varsa ekran hatalının hangisinden olduğunu sorar; operatör `lot`u seçer.
  async hataliGir(adet: number, saglam = 0, lot?: string): Promise<void> {
    const p = await this.topluAc();
    if (saglam > 0) await yaz('Sağlam', p.getByLabel('Toplu sağlam'), String(saglam));
    await yaz('Hatalı', p.getByLabel('Toplu hatalı'), String(adet));
    await this.hataliNedeniSec(p);
    let soruldu = false;
    await yazmayiBekle('Hatalı kaydı', this.sayfa, HATALI, () => tikla('Kaydet', dugme(p, 'Kaydet')), (red) => (soruldu = lot !== undefined && lotSorusu(red)));
    if (soruldu && lot !== undefined) {
      const soru = await bekleGorunsun('Hatalı parça hangi lottan?', this.sayfa.getByRole('dialog').filter({ hasText: 'Hatalı parça hangi lottan?' }));
      await tikla(lot, soru.getByRole('button', { name: new RegExp(`${kacir(lot)}(?![\\w-])`) }).or(soru.getByRole('radio', { name: new RegExp(`${kacir(lot)}(?![\\w-])`) })));
      await yazmayiBekle('Kaliteye ayır', this.sayfa, HATALI, () => tikla('Kaliteye ayır', dugme(soru, 'Kaliteye ayır')));
    }
    await pencereleriKapat(this.sayfa);
  }

  // Teslim et açılır, bakılır, kapatılır.
  async teslimEtBak(): Promise<number | null> {
    const adet = await this.verilecek();
    await this.malzemeKapat();
    return adet;
  }

  // Bekleyen parçanın hepsi teslim edilir. Sayım verilecek adede birkaç saniyede düşer; operatör kutudaki adedi görmeden basmaz. Teslim yeri döner.
  // İşin parçası birden çok lottaysa ekran satırları ayrı gösterir; hepsi tek onayla gider.
  async teslimEt(adet: number): Promise<string> {
    await sayiyiBekle('Teslim et: burada', adet, () => this.verilecek());
    const satirlar = dugme(await this.teslimEtSayfasi(), /^Teslim et: /);
    await bekleGorunsun('Teslim et', satirlar);
    if (await satirlar.filter({ visible: true }).count() > 1) { await this.lotlariTeslimEt(adet); return ''; }
    await tikla('Teslim et', satirlar);
    const p = await bekleGorunsun('Teslim ediyor musunuz? penceresi', this.sayfa.getByRole('dialog', { name: 'Teslim ediyor musunuz?' }));
    await sayiyiBekle('Teslim edilen adet', String(adet), () => p.getByRole('textbox').first().inputValue(), BULMA_SURESI);
    const yer = await this.ad('Teslim yeri', dugme(p, /^Teslim yeri: /));
    await yazmayiBekle('Teslim et ve etiket bas', this.sayfa, TESLIM, () => tikla('Teslim et ve etiket bas', dugme(p, 'Teslim et ve etiket bas')));
    await this.malzemeKapat();
    return yer.replace(/^Teslim yeri: /, '');
  }

  // `beklenen` lotların adetleri ya da yalnız toplamıdır.
  async lotlariTeslimEt(beklenen: number | readonly number[]): Promise<void> {
    const topla = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
    await sayiyiBekle('Teslim et: burada', typeof beklenen === 'number' ? beklenen : topla(beklenen), () => this.verilecek());
    await tikla('Sonraki istasyona teslim et', dugme(await this.teslimEtSayfasi(), /^Sonraki istasyona teslim et/));
    const p = await bekleGorunsun('Teslim ediyor musunuz? penceresi', this.sayfa.getByRole('dialog', { name: 'Teslim ediyor musunuz?' }));
    await sayiyiBekle('Teslim edilen lotların adedi', typeof beklenen === 'number' ? beklenen : [...beklenen].sort((a, b) => a - b), async () => {
      const kutular = await p.getByRole('textbox').all();
      const adetler = (await Promise.all(kutular.map((k) => k.inputValue()))).map(Number);
      return typeof beklenen === 'number' ? topla(adetler) : adetler.sort((a, b) => a - b);
    }, BULMA_SURESI);
    await yazmayiBekle('Teslim et ve etiket bas', this.sayfa, TESLIM, () => tikla('Teslim et ve etiket bas', dugme(p, /^Teslim et ve etiket bas/)));
    await sayiyiBekle('Teslimden sonra burada', 0, () => this.verilecek());
    await this.malzemeKapat();
  }

  // Açık duran ekran gelen teslimi kendi yenilenmesiyle (dakikada bir) gösterir; operatör sayfayı yenilemez.
  async teslimGelsin(): Promise<void> {
    await sayiyiBekle('Açık ekranda gelen teslim', true, async () => /geldi/.test(await this.adim('al').innerText()));
  }

  // Alınacak tek teslim varsa adım doğrudan onayını sorar; birden çoksa ya da liste henüz okunmadıysa sayfa açılır, satırından alınır.
  // Parça ekran okuduktan sonra yola çıktıysa sunucu eski satırı geri çevirir ve ekran listeyi yeniler; operatör bir kez daha dener.
  async teslimAl(yeniden = false): Promise<void> {
    let eskidi = false;
    await tikla('Teslim al adımı', this.adim('al'));
    const onay = this.sayfa.getByRole('dialog', { name: 'Teslim alıyor musunuz?' }), satir = dugme(this.sayfalar(), /^Teslim al: /);
    await bekleGorunsun('Teslim al onayı ya da satırı', onay.or(satir));
    if (await onay.count() === 0) await tikla('Teslim al', satir);
    await yazmayiBekle('Teslim al', this.sayfa, ALMA, () => teslimiOnayla(this.sayfa), (red) => (eskidi = !yeniden && SEPETTE_YOK.test(String(alan(red, 'mesaj')))));
    if (!eskidi) { await this.malzemeKapat(); return; }
    console.log('TERMINAL · Teslim al · ekran eski listeyi gösteriyordu, ret geldi; operatör yeniden denedi');
    await pencereleriKapat(this.sayfa);
    await tikla('Üretim adımı', this.adim('uretim'));
    await this.teslimAl(true);
  }

  async bitir(): Promise<void> {
    await yazmayiBekle('Bitir', this.sayfa, OLAY, () => basiliTut('Bitir', dugme(this.sayfa, BITIR)));
    await pencereleriKapat(this.sayfa);
  }

  // İstasyon hangi işi açtıysa; istenen emir zaten ekrandaysa liste açılmaz.
  async emreGec(emirNo: string, op: number): Promise<void> {
    if (await this.ekranda(emirNo, op)) return;
    await this.iseGec(emirNo, op);
  }

  // Sonradan gelen parçanın işinde ana emrin numarası öndedir, işin kendi numarası yanında yazar.
  // Liste yenilenip sıralanırken başlık bir an listedeki başka işi gösterir; iş, iki bakışta da başlıktaysa ekrandadır.
  private async ekranda(emirNo: string, op: number): Promise<boolean> {
    const baslik = this.sayfa.getByRole('heading', { name: new RegExp(`(^|\\s)${kacir(emirNo)}$`) }).filter({ visible: true });
    for (let n = 0; n < 2; n += 1) {
      if (n > 0) await this.sayfa.waitForTimeout(500);
      if (await baslik.count() === 0 || await this.op() !== op) return false;
    }
    return true;
  }

  // Aynı istasyonda başka operasyona ya da emre geçiş, İşler listesinden. Biten iş yerini kendiliğinden sıradakine bırakabilir: istenen iş
  // dokunmadan da ekrana gelmiş olabilir. Dokunulan satırın önizlemesi liste yenilenince kapanmaz (5084); yeniden dokunmak hatayı gizler.
  async iseGec(emirNo: string, op: number): Promise<void> {
    // Rework kolunun numarası ana emrinkiyle başlar ("…-006/2").
    const no = kacir(emirNo);
    const satir = new RegExp(`${no}(?!/)(?!\\s*${no}/)`);
    const sonDeneme = Date.now() + BULMA_SURESI;
    do {
      if (Date.now() > sonDeneme) throw new EskimisSenaryo(`"Bu işe geç" ile ${emirNo} Op ${String(op)} ekrana gelmedi`);
      if (await listedenSec(this.sayfa, `Op ${String(op)} satırı`, [satir, `Op ${String(op)} `]) === 'secildi') {
        if (await varsaTikla(dugme(this.sayfa, /Bu işe geç/))) await varsaTikla(dugme(this.sayfa, 'Devam etsin, geç'));
        else if (!await this.ekranda(emirNo, op)) throw new EskimisSenaryo('"Bu işe geç" ekranda yok ya da kapalı');
      }
      await pencereleriKapat(this.sayfa);
    } while (!await this.ekranda(emirNo, op));
  }
}

// Son kontrol istasyonunun ekranı torna ve frezeninkinden ayrıdır: parça listeden okutulur, adet lot kararıyla yazılır.
export class KontrolTerminali {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async ac(): Promise<void> {
    await sayfaAc(this.sayfa, '/uretim-terminali');
    await varsaTikla(this.sayfa.getByRole('button', { name: /^(Başlayalım|Şimdi değil)$/ }), 3_000);
  }

  // Başka istasyonların teslimleri de aynı listededir; parçanın adını taşıyan işin gelen bütün teslimleri alınır. Alınan toplam döner.
  async teslimAl(parcaAdi: string): Promise<number> {
    await tikla('Okut', dugme(this.sayfa, /^Okut/));
    await tikla('Bana gelen', dugme(this.sayfa, /^Bana gelen/));
    const alDugmesi = this.sayfa.getByRole('button', { name: AL_DUGMESI });
    const al = this.sayfa.getByRole('dialog').getByRole('listitem').filter({ hasText: parcaAdi }).getByRole('button', { name: AL_DUGMESI });
    await bekleGorunsun('Teslim al (Bana gelen)', al.first());
    const pencere = this.sayfa.getByRole('dialog', { name: 'Teslim alıyor musunuz?' });
    // Liste, parça gönderenin istasyonundayken okunduysa sunucu eski satırı geri çevirir; pencere onu nedeniyle tutar, liste yenilenir ve operatör yeniden alır.
    const satirlar = pencere.getByRole('listitem'), eskiyen = satirlar.filter({ hasText: 'Artık bu listede değil' });
    const adedi = async (l: Locator): Promise<number> => (await l.locator('.tc-stok-kontrol-kac').allTextContents()).reduce((n, adet) => n + sayiBul(adet, /([\d.,]+)/, 'Teslim al adedi'), 0);
    let toplam = 0, geriCevrilen = 0;
    for (let tur = 0; tur < 5 && (geriCevrilen > 0 || await al.count() > 0); tur += 1) {
      if (geriCevrilen > 0) await bekleGorunsun('Yenilenen listede gelen parça', al.first());
      const bekleyen = await alDugmesi.count();
      let alinan = 0;
      await yazmayiBekle('Teslim al', this.sayfa, ALMA, async () => {
        await tikla('Teslim al', al.first());
        await bekleGorunsun('Teslim alıyor musunuz? penceresi', pencere);
        alinan = await adedi(satirlar);
        await teslimiOnayla(this.sayfa);
      }, (red) => SEPETTE_YOK.test(String(alan(red, 'mesaj'))));
      await pencere.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => undefined);
      const kalan = await adedi(eskiyen);
      toplam += alinan - kalan;
      geriCevrilen = kalan > 0 ? kalan : Math.max(0, geriCevrilen - alinan);
      if (kalan > 0) {
        await tikla('Kapat', dugme(pencere, 'Kapat').last());
        console.log('KONTROL · Teslim al · ekran eski listeyi gösteriyordu, ret geldi; operatör yeniden denedi');
        continue;
      }
      // Alınan kart listeden düşmeden ikinci teslim alınmaz; yoksa aynı kart bir daha alınır.
      for (let n = 0; n < 50 && await alDugmesi.count() >= bekleyen; n += 1) await this.sayfa.waitForTimeout(200);
    }
    await pencereleriKapat(this.sayfa);
    return toplam;
  }

  async emreGec(emirNo: string): Promise<void> {
    if (await this.sayfa.getByText(emirNo, { exact: true }).filter({ visible: true }).count() > 0) return;
    await listedenSec(this.sayfa, emirNo, [emirNo]);
    await varsaTikla(dugme(this.sayfa, /Bu işe geç/));
    await pencereleriKapat(this.sayfa);
  }

  async baslat(): Promise<void> {
    await yazmayiBekle('İşi Başlat', this.sayfa, OLAY, async () => {
      await tikla('İşi Başlat', dugme(this.sayfa, /^İşi Başlat/));
      const pencere = this.sayfa.getByRole('dialog').filter({ visible: true });
      for (let n = 0; n < 4; n += 1) {
        await this.sayfa.waitForTimeout(700);
        if (await pencere.count() === 0) break;
        const metin = (await pencere.last().innerText()).replace(/\s+/g, ' ');
        if (/^Hangi lotla\?/.test(metin)) { await lotSec(pencere.last()); continue; }
        if (!await varsaTikla(pencere.last().getByRole('button', { name: /başlat$|Okudum|geç$/i }).last())) break;
      }
    });
  }

  // Boş bırakılan "Kabul edilen adet" lotun hepsidir; kusurlu sayıları yazılmadan karar verilmez.
  async hepsiniKabulEt(): Promise<void> {
    // Başlatmanın sonuç kaydı ekrandan gecikmeli gider. Karar ondan önce basılırsa yerel kopyada ezilir ve adet yazılmaz (4861 bulgusu);
    // kaliteci parçayı ölçmeden karar vermediğinden senaryo o yarışı değil olağan sırayı oynar.
    await this.sayfa.waitForTimeout(OLCME_SURESI);
    for (const tur of ['Kritik', 'Majör', 'Minör']) await yaz(`${tur} kusurlu`, this.sayfa.getByLabel(`Bulunan ${tur} kusurlu`), '0');
    await yazmayiBekle('Kabul', this.sayfa, /\/api\/arkon\/belgeler\/results\/.+\/yaz$/, () => tikla('Kabul', dugme(this.sayfa, /^Kabul( |$)/)));
  }

  // Bitince açılan pencerede bitmiş ürün depoya teslim edilir.
  async bitirDepoyaVer(depoYeri: string): Promise<void> {
    await yazmayiBekle('Bitir', this.sayfa, OLAY, () => basiliTut('Bitir', dugme(this.sayfa, BITIR)));
    const p = await bekleGorunsun('İş emri tamamlandı penceresi', this.sayfa.getByRole('dialog').filter({ hasText: 'İş emri tamamlandı' }));
    // Son adımdan çıkan her lot kendi satırında durur ve kendi yeriyle teslim edilir.
    const teslimEt = dugme(p, /teslim et$/i);
    await bekleGorunsun('Etiket bas ve teslim et', teslimEt.first());
    for (let kalan = await teslimEt.count(); kalan > 0; kalan -= 1) {
      await tikla('Teslim yeri', dugme(p, /^Teslim yeri: /).first());
      await tikla(depoYeri, dugme(this.sayfa, new RegExp(`${depoYeri}$`)));
      await yazmayiBekle('Etiket bas ve teslim et', this.sayfa, TESLIM, async () => { await tikla('Etiket bas ve teslim et', teslimEt.first()); await teslimiOnayla(this.sayfa); });
      await sayiyiBekle('Teslim edilmemiş satır', kalan - 1, () => teslimEt.count(), BULMA_SURESI);
    }
    await pencereleriKapat(this.sayfa);
  }
}
