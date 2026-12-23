import type { Locator, Page } from '@playwright/test';
import { BULMA_SURESI, EskimisSenaryo, basiliTut, bekleGorunsun, dugme, pencereleriKapat, sayfaAc, sayiyiBekle, tikla, varsaTikla, yaz, yazmayiBekle } from './ekran.ts';

// Üretim Terminali'nin düğmeleri: operatörün eliyle bastığı yerler. Sayılar ekrandan okunur, sunucuya sorulmaz.
const SAYIM = /\/api\/arkon\/kayitlar\/counts\/ekle$/;
const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;
const TESLIM = /\/api\/stok\/teslimler\/gonder$/;
const TESLIM_ALMA = /\/api\/stok\/teslimler\/\d+\//;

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

  async op(): Promise<number> {
    return sayiBul(await (await bekleGorunsun('Operasyon', this.sayfa.getByText(/^Op \d+ · /))).innerText(), /Op (\d+)/, 'Operasyon');
  }

  // Uyarı penceresi çıkarsa operatör geçer (engel varsayılanı "Uyarıyla geç"); geçilen uyarının metni döner.
  async baslat(): Promise<string[]> {
    const uyarilar: string[] = [];
    await yazmayiBekle('İşi Başlat', this.sayfa, OLAY, async () => {
      await tikla('İşi Başlat', dugme(this.sayfa, /^(İşi Başlat|Devam et)/));
      const pencere = this.sayfa.getByRole('dialog').filter({ visible: true });
      for (let n = 0; n < 4; n += 1) {
        await this.sayfa.waitForTimeout(700);
        if (await pencere.count() === 0) break;
        const metin = (await pencere.last().innerText()).replace(/\s+/g, ' ');
        if (!await varsaTikla(pencere.last().getByRole('button', { name: /başlat$|Okudum|geç$/i }).last())) throw new EskimisSenaryo(`Başlatma penceresi tanınmadı: ${metin.slice(0, 200)}`);
        uyarilar.push(metin);
      }
    });
    return uyarilar;
  }

  async iyiArti(kez = 1): Promise<void> {
    for (let n = 0; n < kez; n += 1) await yazmayiBekle('İyi +1', this.sayfa, SAYIM, () => tikla('İyi +1', dugme(this.sayfa, /^İyi \+1/)));
  }

  // Bağlantı yokken: istek gitmez, sayım cihazda kalır.
  async iyiArtiKopuk(kez = 1): Promise<void> {
    for (let n = 0; n < kez; n += 1) { await tikla('İyi +1', dugme(this.sayfa, /^İyi \+1/)); await this.sayfa.waitForTimeout(400); }
  }

  async topluGiris(saglam: number): Promise<void> {
    await tikla('Toplu giriş', dugme(this.sayfa, /^Toplu giriş/));
    const p = await bekleGorunsun('Toplu giriş penceresi', this.sayfa.getByRole('dialog', { name: 'Toplu giriş' }));
    await yaz('Sağlam', p.getByLabel('Toplu sağlam'), String(saglam));
    await yazmayiBekle('Toplu giriş', this.sayfa, SAYIM, () => tikla('Kaydet', dugme(p, 'Kaydet')));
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

  // Aynı istasyonda başka operasyona ya da emre geçiş, İşler listesinden.
  async iseGec(satir: string | RegExp, op: number): Promise<void> {
    await tikla('İşler', dugme(this.sayfa, /^İşler/));
    const p = await bekleGorunsun('İşler listesi', this.sayfa.getByRole('dialog'));
    await tikla(`Op ${String(op)} satırı`, p.locator('tbody tr').filter({ hasText: satir }).filter({ hasText: `Op ${String(op)} ` }));
    await tikla('Bu işe geç', dugme(this.sayfa, /Bu işe geç/));
    await varsaTikla(dugme(this.sayfa, 'Devam etsin, geç'));
    await pencereleriKapat(this.sayfa);
    const son = Date.now() + BULMA_SURESI;
    while (await this.op() !== op) {
      if (Date.now() > son) throw new EskimisSenaryo(`Op ${String(op)} ekrana gelmedi`);
      await this.sayfa.waitForTimeout(200);
    }
  }
}
