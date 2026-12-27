import type { Locator, Page } from '@playwright/test';
import { alan } from '../senaryolar/uretim.ts';
import { AL_DUGMESI, BULMA_SURESI, EskimisSenaryo, IstekGitmedi, basiliTut, bekleGorunsun, dugme, listedenSec, pencereleriKapat, sayfaAc, sayiyiBekle, teslimiOnayla, tikla, varsaTikla, yaz, yazmayiBekle } from './ekran.ts';

// Üretim Terminali'nin düğmeleri: operatörün eliyle bastığı yerler. Sayılar ekrandan okunur, sunucuya sorulmaz.
const SAYIM = /\/api\/arkon\/kayitlar\/counts\/ekle$/;
const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;
const TESLIM = /\/api\/stok\/teslimler\/gonder$/;
const HATALI = /\/hatali[^/]*(\/ekle)?$/;
const TESLIM_ALMA = /\/api\/stok\/teslimler\/\d+\/teslim-al$/;

// Hedef dolunca aynı işi büyük tuş yapar.
export const BITIR = /^(İşi bitir|Hedef doldu, işi bitir|Parça kalmadı, işi bitir)/;

const OLCME_SURESI = 3_000;

const makineDolu = (red: unknown): boolean => alan(red, 'makineDolu') !== undefined;

// null: ekran sayıyı "okunamadı" diye gösteriyor.
export interface MalzemeSayilari { elde: number | null; gelecek: number | null; edildi: number | null; bekliyor: number | null }

const sayiBul = (metin: string, desen: RegExp, ne: string): number => {
  const m = desen.exec(metin)?.[1];
  if (m === undefined) throw new EskimisSenaryo(`"${ne}" okunamadı: ${metin.slice(0, 120)}`);
  return Number(m.replace(/\./g, '').replace(',', '.'));
};

// Tüpün adı: "Giren: elde 10 (2 eksik), gelecek 0".
export function tupSayisi(ad: string, alan: string): number | null {
  if (new RegExp(`${alan} okunamadı`).test(ad)) return null;
  return sayiBul(ad, new RegExp(`${alan} (-?[\\d.,]*\\d)`), alan);
}

export class Terminal {
  readonly sayfa: Page;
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

  // Tüpler ve malzeme satırları işin Malzeme görünümündedir. Teslim et adımı onu her zaman açar; Teslim al tek teslim varken onay sorar.
  async malzemeGorunumu(): Promise<Locator> {
    const gorunum = this.sayfa.locator('.tc-ay1-malzeme');
    if (await gorunum.filter({ visible: true }).count() === 0) await tikla('Teslim et adımı', this.adim('et'));
    return await bekleGorunsun('Malzeme görünümü', gorunum);
  }

  private async malzemeKapat(): Promise<void> {
    await pencereleriKapat(this.sayfa);
    await tikla('Üretim adımı', this.adim('uretim'));
  }

  private adim(id: 'uretim' | 'et'): Locator { return this.sayfa.locator(`.tc-akis [data-adim="${id}"]`); }

  private async tupler(): Promise<MalzemeSayilari> {
    const g = await this.malzemeGorunumu();
    const [al, et] = await Promise.all([this.ad('Giren', g.getByRole('group', { name: /^Giren: / })), this.ad('Çıkan', g.getByRole('group', { name: /^Çıkan: / }))]);
    return { elde: tupSayisi(al, 'elde'), gelecek: tupSayisi(al, 'gelecek'), edildi: tupSayisi(et, 'edildi'), bekliyor: tupSayisi(et, 'bekliyor') };
  }

  async malzemeSayilari(): Promise<MalzemeSayilari> {
    const s = await this.tupler();
    await this.malzemeKapat();
    return s;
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
  async baslat(): Promise<string[]> {
    const uyarilar: string[] = [];
    const cevap = await yazmayiBekle('İşi Başlat', this.sayfa, OLAY, async () => {
      await tikla('İşi Başlat', dugme(this.sayfa, /^(İşi Başlat|Devam et|Yeniden Başlat)/i));
      const pencere = this.sayfa.getByRole('dialog').filter({ visible: true });
      for (let n = 0; n < 4; n += 1) {
        await this.sayfa.waitForTimeout(700);
        if (await pencere.count() === 0) break;
        const metin = (await pencere.last().innerText()).replace(/\s+/g, ' ');
        if (/^Makine dolu/.test(metin)) break;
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

  // Hatalı parça sayım kuyruğundan geçmez, kaliteye ayrılır; bir giriş bir hatalı kaydıdır.
  async hataliGir(adet: number, saglam = 0): Promise<void> {
    const p = await this.topluAc();
    if (saglam > 0) await yaz('Sağlam', p.getByLabel('Toplu sağlam'), String(saglam));
    await yaz('Hatalı', p.getByLabel('Toplu hatalı'), String(adet));
    await tikla('Hatalı nedeni', p.getByRole('radiogroup', { name: 'Hatalı nedeni' }).getByRole('radio'));
    await yazmayiBekle('Hatalı kaydı', this.sayfa, HATALI, () => tikla('Kaydet', dugme(p, 'Kaydet')));
    await pencereleriKapat(this.sayfa);
  }

  // Bekleyen parçanın hepsi teslim edilir. Sayım çıkana birkaç saniyede düşer; operatör kutudaki adedi görmeden basmaz. Teslim yeri döner.
  async teslimEt(adet: number): Promise<string> {
    await sayiyiBekle('Teslim et: bekliyor', adet, async () => (await this.tupler()).bekliyor);
    await tikla('Teslim et', dugme(await this.malzemeGorunumu(), /^Teslim et: /));
    const p = await bekleGorunsun('Teslim ediyor musun? penceresi', this.sayfa.getByRole('dialog', { name: 'Teslim ediyor musun?' }));
    await sayiyiBekle('Teslim edilen adet', String(adet), () => p.getByRole('textbox').first().inputValue(), BULMA_SURESI);
    const yer = await this.ad('Teslim yeri', dugme(p, /^Teslim yeri: /));
    await yazmayiBekle('Teslim et ve etiket bas', this.sayfa, TESLIM, () => tikla('Teslim et ve etiket bas', dugme(p, 'Teslim et ve etiket bas')));
    await this.malzemeKapat();
    return yer.replace(/^Teslim yeri: /, '');
  }

  async teslimAl(): Promise<void> {
    const al = await bekleGorunsun('Teslim al satırı', dugme(await this.malzemeGorunumu(), /^Teslim al: /));
    await yazmayiBekle('Teslim al', this.sayfa, TESLIM_ALMA, async () => { await tikla('Teslim al', al); await teslimiOnayla(this.sayfa); });
    await this.malzemeKapat();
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

  // Liste yenilenip sıralanırken başlık bir an listedeki başka işi gösterir; iş, iki bakışta da başlıktaysa ekrandadır.
  private async ekranda(emirNo: string, op: number): Promise<boolean> {
    const baslik = this.sayfa.getByRole('heading', { name: emirNo, exact: true }).filter({ visible: true });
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
    const satir = new RegExp(`${emirNo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!/)`);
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
    await tikla('Tek tek bak', dugme(this.sayfa, /Tek tek bak/));
    const alDugmesi = this.sayfa.getByRole('button', { name: AL_DUGMESI });
    const al = this.sayfa.getByRole('dialog').getByRole('listitem').filter({ hasText: parcaAdi }).getByRole('button', { name: AL_DUGMESI });
    await bekleGorunsun('Teslim al (Bana gelen)', al.first());
    let toplam = 0;
    for (let tur = 0; tur < 5 && await al.count() > 0; tur += 1) {
      const bekleyen = await alDugmesi.count();
      await yazmayiBekle('Teslim al', this.sayfa, TESLIM_ALMA, async () => {
        await tikla('Teslim al', al.first());
        const pencere = await bekleGorunsun('Teslim alıyor musun? penceresi', this.sayfa.getByRole('dialog', { name: 'Teslim alıyor musun?' }));
        for (const adet of await pencere.locator('.tc-stok-kontrol-kac').allTextContents()) toplam += sayiBul(adet, /([\d.,]+)/, 'Teslim al adedi');
        await teslimiOnayla(this.sayfa);
      });
      // Alınan kart listeden düşmeden ikinci teslim alınmaz; yoksa aynı kart bir daha alınır.
      for (let n = 0; n < 50 && await alDugmesi.count() >= bekleyen; n += 1) await this.sayfa.waitForTimeout(200);
    }
    await pencereleriKapat(this.sayfa);
    return toplam;
  }

  async baslat(): Promise<void> {
    await yazmayiBekle('İşi Başlat', this.sayfa, OLAY, async () => {
      await tikla('İşi Başlat', dugme(this.sayfa, /^İşi Başlat/));
      const pencere = this.sayfa.getByRole('dialog').filter({ visible: true });
      for (let n = 0; n < 4; n += 1) {
        await this.sayfa.waitForTimeout(700);
        if (await pencere.count() === 0) break;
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
    await tikla('Teslim yeri', dugme(p, /^Teslim yeri: /));
    await tikla(depoYeri, dugme(this.sayfa, new RegExp(`${depoYeri}$`)));
    await yazmayiBekle('Etiket bas ve teslim et', this.sayfa, TESLIM, async () => { await tikla('Etiket bas ve teslim et', dugme(p, /teslim et$/i)); await teslimiOnayla(this.sayfa); });
    await pencereleriKapat(this.sayfa);
  }
}
