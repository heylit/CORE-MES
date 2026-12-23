import type { Locator, Page } from '@playwright/test';
import { alan } from '../senaryolar/uretim.ts';
import { BULMA_SURESI, EskimisSenaryo, IstekGitmedi, basiliTut, bekleGorunsun, dugme, pencereleriKapat, sayfaAc, sayiyiBekle, tikla, varsaTikla, yaz, yazmayiBekle } from './ekran.ts';

// Üretim Terminali'nin düğmeleri: operatörün eliyle bastığı yerler. Sayılar ekrandan okunur, sunucuya sorulmaz.
const SAYIM = /\/api\/arkon\/kayitlar\/counts\/ekle$/;
const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;
const TESLIM = /\/api\/stok\/teslimler\/gonder$/;
const HATALI = /\/hatali[^/]*(\/ekle)?$/;
const TESLIM_ALMA = /\/api\/stok\/teslimler\/\d+\/teslim-al$/;

const OLCME_SURESI = 3_000;

const makineDolu = (red: unknown): boolean => alan(red, 'makineDolu') !== undefined;

// null: ekran sayıyı "okunamadı" diye gösteriyor.
export interface TerminalSayilari { op: number; iyi: number; elde: number | null; gelecek: number | null; edildi: number | null; bekliyor: number | null }

const sayiBul = (metin: string, desen: RegExp, ne: string): number => {
  const m = desen.exec(metin)?.[1];
  if (m === undefined) throw new EskimisSenaryo(`"${ne}" okunamadı: ${metin.slice(0, 120)}`);
  return Number(m.replace(/\./g, '').replace(',', '.'));
};

// Tüp düğmesinin adı: "Teslim al: giren, elde 10, gelecek 0".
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
    await bekleGorunsun('İyi parça sayacı', this.sayfa.locator('.tc-sp-sayi'), 30_000);
    await varsaTikla(this.sayfa.getByRole('button', { name: /^(Başlayalım|Şimdi değil)$/ }), 1_000);
  }

  private async ad(ne: string, l: Locator): Promise<string> {
    return await (await bekleGorunsun(ne, l)).getAttribute('aria-label') ?? '';
  }

  async sayilar(): Promise<TerminalSayilari> {
    const [iyi, al, et, is] = await Promise.all([
      bekleGorunsun('İyi parça sayacı', this.sayfa.locator('.tc-sp-sayi')).then((l) => l.innerText()),
      this.ad('Teslim al', dugme(this.sayfa, /^Teslim al: /)),
      this.ad('Teslim et', dugme(this.sayfa, /^Teslim et: /)),
      this.op(),
    ]);
    return {
      op: is, iyi: sayiBul(iyi, /(-?[\d.,]+)/, 'İyi parça'), elde: tupSayisi(al, 'elde'), gelecek: tupSayisi(al, 'gelecek'),
      edildi: tupSayisi(et, 'edildi'), bekliyor: tupSayisi(et, 'bekliyor'),
    };
  }

  // Sayacın yanındaki "/ 7 adet": hatalı ayrılınca iner.
  async hedef(): Promise<number> {
    return sayiBul(await (await bekleGorunsun('Hedef', this.sayfa.getByText(/^\/ [\d.]+ adet$/))).innerText(), /([\d.]+)/, 'Hedef');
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

  async topluGiris(saglam: number, girendenFazla = false): Promise<void> {
    await tikla('Toplu giriş', dugme(this.sayfa, /^Toplu giriş/));
    const p = await bekleGorunsun('Toplu giriş penceresi', this.sayfa.getByRole('dialog', { name: 'Toplu giriş' }));
    await yaz('Sağlam', p.getByLabel('Toplu sağlam'), String(saglam));
    await this.sayimBekle('Toplu giriş', async () => {
      await tikla('Kaydet', dugme(p, 'Kaydet'));
      await this.gerekceYaz(girendenFazla);
    });
  }

  // Hatalı parça sayım kuyruğundan geçmez, kaliteye ayrılır; bir giriş bir hatalı kaydıdır.
  async hataliGir(adet: number, saglam = 0): Promise<void> {
    await tikla('Toplu giriş', dugme(this.sayfa, /^Toplu giriş/));
    const p = await bekleGorunsun('Toplu giriş penceresi', this.sayfa.getByRole('dialog', { name: 'Toplu giriş' }));
    if (saglam > 0) await yaz('Sağlam', p.getByLabel('Toplu sağlam'), String(saglam));
    await yaz('Hatalı', p.getByLabel('Toplu hatalı'), String(adet));
    await tikla('Hatalı nedeni', p.getByRole('radiogroup', { name: 'Hatalı nedeni' }).getByRole('radio'));
    await yazmayiBekle('Hatalı kaydı', this.sayfa, HATALI, () => tikla('Kaydet', dugme(p, 'Kaydet')));
    await pencereleriKapat(this.sayfa);
  }

  // Bekleyen parçanın hepsi teslim edilir. Sayım çıkana birkaç saniyede düşer; operatör kutudaki adedi görmeden basmaz. Teslim yeri döner.
  async teslimEt(adet: number): Promise<string> {
    await sayiyiBekle('Teslim et: bekliyor', adet, async () => (await this.sayilar()).bekliyor);
    await tikla('Teslim et', dugme(this.sayfa, /^Teslim et: /));
    const p = await bekleGorunsun('Teslim et penceresi', this.sayfa.getByRole('dialog', { name: 'Teslim et' }));
    await sayiyiBekle('Teslim et penceresindeki adet', String(adet), () => p.getByRole('textbox').last().inputValue(), BULMA_SURESI);
    const yer = await this.ad('Teslim yeri', dugme(p, /^Teslim yeri: /));
    await yazmayiBekle('Teslim et', this.sayfa, TESLIM, () => tikla('Etiket bas ve teslim et', dugme(p, /teslim et$/i)));
    await pencereleriKapat(this.sayfa);
    return yer.replace(/^Teslim yeri: /, '');
  }

  async teslimAl(): Promise<void> {
    await tikla('Teslim al', dugme(this.sayfa, /^Teslim al: /));
    const p = await bekleGorunsun('Teslim al penceresi', this.sayfa.getByRole('dialog', { name: 'Teslim al' }));
    await yazmayiBekle('Teslim al', this.sayfa, TESLIM_ALMA, () => tikla('Teslim al', dugme(p, /^Teslim al, /)));
    await pencereleriKapat(this.sayfa);
  }

  async bitir(): Promise<void> {
    await yazmayiBekle('Bitir', this.sayfa, OLAY, () => basiliTut('Bitir', dugme(this.sayfa, /^Bitir/)));
    await pencereleriKapat(this.sayfa);
  }

  // İstasyon hangi işi açtıysa; istenen emir zaten ekrandaysa liste açılmaz.
  async emreGec(emirNo: string, op: number): Promise<void> {
    if (await this.sayfa.getByText(emirNo, { exact: true }).filter({ visible: true }).count() > 0 && await this.op() === op) return;
    await this.iseGec(emirNo, op);
  }

  // Aynı istasyonda başka operasyona ya da emre geçiş, İşler listesinden.
  async iseGec(satir: string | RegExp, op: number): Promise<void> {
    await tikla('İşler', dugme(this.sayfa, /^İşler/));
    const p = await bekleGorunsun('İşler listesi', this.sayfa.getByRole('dialog'));
    await tikla(`Op ${String(op)} satırı`, p.locator('tbody tr').filter({ hasText: satir }).filter({ hasText: `Op ${String(op)} ` }));
    // Biten iş yerini kendiliğinden sıradakine bırakabilir: istenen iş, liste açıkken de ekrana gelmiş olabilir ("zaten ekranda").
    const gec = dugme(this.sayfa, /Bu işe geç/);
    const zatenEkranda = this.sayfa.getByText(/zaten ekranda/).filter({ visible: true });
    const sonDeneme = Date.now() + BULMA_SURESI;
    while (!await varsaTikla(gec, 1_000)) {
      if (await zatenEkranda.count() > 0) { await pencereleriKapat(this.sayfa); return; }
      if (Date.now() > sonDeneme) throw new EskimisSenaryo('"Bu işe geç" ekranda yok ya da kapalı');
    }
    await varsaTikla(dugme(this.sayfa, 'Devam etsin, geç'));
    await pencereleriKapat(this.sayfa);
    const son = Date.now() + BULMA_SURESI;
    while (await this.op() !== op) {
      if (Date.now() > son) throw new EskimisSenaryo(`Op ${String(op)} ekrana gelmedi`);
      await this.sayfa.waitForTimeout(200);
    }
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

  // Başka istasyonların teslimleri de aynı listededir; parçanın adını taşıyan kart alınır. Alınan adet döner.
  async teslimAl(parcaAdi: string): Promise<number> {
    await tikla('Okut', dugme(this.sayfa, /^Okut/));
    await tikla('Tek tek bak', dugme(this.sayfa, /Tek tek bak/));
    const alDugmesi = this.sayfa.getByRole('button', { name: /^Teslim al, / });
    const al = this.sayfa.getByRole('dialog').locator('li, article, section, div').filter({ hasText: parcaAdi }).filter({ has: alDugmesi }).last().getByRole('button', { name: /^Teslim al, / });
    const etiket = await (await bekleGorunsun('Teslim al (Bana gelen)', al)).getAttribute('aria-label') ?? '';
    const adet = sayiBul(etiket, /([\d.,]+) adet/, 'Teslim al adedi');
    const bekleyen = await alDugmesi.count();
    await yazmayiBekle('Teslim al', this.sayfa, TESLIM_ALMA, () => tikla('Teslim al', al));
    // Alınan kart listeden düşmeden ikinci teslim alınmaz; yoksa aynı kart bir daha alınır.
    for (let n = 0; n < 50 && await alDugmesi.count() >= bekleyen; n += 1) await this.sayfa.waitForTimeout(200);
    await pencereleriKapat(this.sayfa);
    return adet;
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
    await yazmayiBekle('Bitir', this.sayfa, OLAY, () => basiliTut('Bitir', dugme(this.sayfa, /^Bitir/)));
    const p = await bekleGorunsun('İş emri tamamlandı penceresi', this.sayfa.getByRole('dialog').filter({ hasText: 'İş emri tamamlandı' }));
    await tikla('Teslim yeri', dugme(p, /^Teslim yeri: /));
    await tikla(depoYeri, dugme(this.sayfa, new RegExp(`${depoYeri}$`)));
    await yazmayiBekle('Etiket bas ve teslim et', this.sayfa, TESLIM, () => tikla('Etiket bas ve teslim et', dugme(p, /teslim et$/i)));
    await pencereleriKapat(this.sayfa);
  }
}
