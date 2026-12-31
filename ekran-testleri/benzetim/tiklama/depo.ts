import type { Locator, Page } from '@playwright/test';
import { AL_DUGMESI, BULMA_SURESI, bekleGorunsun, dugme, sayfaAc, sayiyiBekle, teslimiOnayla, tikla, yazmayiBekle } from './ekran.ts';

// Örnek verinin zemin gözü.
export const DEPO_YERI = 'ORN-ZEMIN-1';

// Depo işleri (`/stok`): depocunun bekleyen işi satırından yaptığı yer.
export class DepoIsleri {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async ac(): Promise<void> {
    await sayfaAc(this.sayfa, '/stok');
    await bekleGorunsun('Depo işleri', this.sayfa.getByRole('heading', { name: 'Depo işleri' }), 30_000);
  }

  private satirDugmesi(metin: string, ad: string | RegExp): Locator {
    return this.sayfa.locator('tr').filter({ hasText: metin }).getByRole('button', { name: ad, exact: true });
  }

  // Gönderim penceresinde firmanın aldığı seçilir. Eski sürümde taşıma düğmedir; kısa tur eski sürümde de aynı senaryoyu koşar (E1).
  private async firmayaVer(p: Locator, ad: string, eskiAd: string, dugmeAdi: string | RegExp = ad): Promise<void> {
    const firma = p.getByRole('radio', { name: 'Firma alır' });
    await bekleGorunsun('Gönderim seçimi', firma.or(dugme(p, eskiAd)));
    const yeni = await firma.count() > 0;
    if (yeni) await firma.check();
    await yazmayiBekle(ad, this.sayfa, /\/stok\/(depo-gonderim|depo-sevk\/\d+\/cikis)$/, () => tikla(ad, dugme(p, yeni ? dugmeAdi : eskiAd)));
  }

  // Üretilip gönderilmemiş adedin hepsi çıkar; firma kendisi alır.
  async fasonaGonder(emirNo: string, adet: number): Promise<void> {
    await this.ac();
    await tikla('Fasona gönder', this.satirDugmesi(emirNo, /^(Gönder|Fasona gönder)$/), 30_000);
    const p = await bekleGorunsun('Fasona gönder penceresi', this.sayfa.getByRole('dialog', { name: 'Fasona gönder' }));
    await sayiyiBekle('Fasona gidecek adet', String(adet), () => p.getByRole('textbox', { name: /Gidecek adet/ }).inputValue(), BULMA_SURESI);
    // İstasyonda duran parçayı gönderen depocu aynı düğmeyle teslim alır (5415).
    await this.firmayaVer(p, 'Gönder', 'Firma alır', /^(Teslim al ve gönder|Gönder)$/);
  }

  // Emrin hammaddesi depodan ilk adımın istasyonuna verilir.
  async uretimeVer(emirNo: string, kg: number): Promise<void> {
    await sayfaAc(this.sayfa, '/stok/uretim-emri-isleri');
    await tikla('Malzeme hazırla', this.satirDugmesi(emirNo, 'Malzeme hazırla'), 30_000);
    const p = await bekleGorunsun('Malzeme hazırla penceresi', this.sayfa.getByRole('dialog'));
    await yazmayiBekle('Teslim et', this.sayfa, /\/stok\/.+/, async () => { await tikla(`Teslim et · ${String(kg)} kg`, p.getByRole('button', { name: `Teslim et · ${String(kg)} kg` })); await teslimiOnayla(this.sayfa); });
  }

  // Mal kabul alanındaki parça emrin sıradaki adımına gider; istasyon teslim alınca geçer.
  async malzemeHazirla(emirNo: string, adet: number): Promise<void> {
    await this.ac();
    await tikla('Malzeme hazırla', this.satirDugmesi(emirNo, 'Malzeme hazırla'), 30_000);
    const p = await bekleGorunsun('Malzeme hazırla penceresi', this.sayfa.getByRole('dialog', { name: /^Malzeme hazırla/ }));
    await sayiyiBekle('Hazırlanan adet', String(adet), () => p.getByLabel('Adet').inputValue(), BULMA_SURESI);
    await yazmayiBekle('Etiket bas ve teslim et', this.sayfa, /\/stok\/parca-hazirla$/, async () => { await tikla('Etiket bas ve teslim et', dugme(p, 'Etiket bas ve teslim et')); await teslimiOnayla(this.sayfa); });
  }

  // Bitmiş ürün: terminalin gönderdiği teslim depoda teslim alınır.
  async teslimAl(emirNo: string, parcaAdi: string): Promise<void> {
    await this.ac();
    await tikla('Teslim satırı', this.sayfa.locator('tr').filter({ hasText: emirNo }).filter({ hasText: 'Yolda' }).getByRole('button', { name: /^(Aç|Teslim al)$/ }), 30_000);
    const p = await bekleGorunsun('Teslim penceresi', this.sayfa.getByRole('dialog'));
    // Pencere depoya gelen bütün teslimleri dizer; yalnız bu parçanın kartı alınır.
    const al = p.getByRole('listitem').filter({ hasText: parcaAdi }).getByRole('button', { name: AL_DUGMESI });
    await bekleGorunsun('Teslim al', al.first());
    // Partileri birleşen işte her lot ayrı teslimdir; hepsi alınır.
    for (let kalan = await al.count(); kalan > 0; kalan -= 1) {
      await yazmayiBekle('Teslim al', this.sayfa, /\/stok\/teslimler\/\d+\/teslim-al$/, async () => { await tikla('Teslim al', al.first()); await teslimiOnayla(this.sayfa); });
      await sayiyiBekle('Alınmayı bekleyen teslim', kalan - 1, () => al.count(), BULMA_SURESI);
    }
  }

  // Son çıkış: sevke düşen ürün depodan çıkar.
  async sevkEt(emirNo: string, adet: number): Promise<void> {
    await sayfaAc(this.sayfa, '/stok?tur=sevk');
    await tikla('Sevk et', this.satirDugmesi(emirNo, 'Sevk et'), 30_000);
    // Eski sürüm adet sormaz, sevk listesini açar; kısa tur eski sürümde de aynı senaryoyu koşar (E1).
    const acilan = await bekleGorunsun('Sevk et penceresi', this.sayfa.getByRole('dialog', { name: /^(Sevk et|Depo sevk)$/ }));
    const sorar = await acilan.getByRole('textbox', { name: /Gidecek adet/ }).count() > 0;
    if (sorar) await sayiyiBekle('Gidecek adet', String(adet), () => acilan.getByRole('textbox', { name: /Gidecek adet/ }).inputValue(), BULMA_SURESI);
    if (sorar) { await this.firmayaVer(acilan, 'Sevk et', 'Sevk et'); return; }
    const cikis = dugme(acilan.locator('tr').filter({ hasText: emirNo }), 'Çıkışı yap');
    await yazmayiBekle('Sevk et', this.sayfa, /\/stok\/depo-sevk\/\d+\/cikis$/, () => tikla('Sevk et', cikis));
  }

  async fasondanKabul(emirNo: string, adet: number): Promise<void> {
    await this.ac();
    await tikla('Kabul et', this.satirDugmesi(emirNo, 'Kabul et'), 30_000);
    const p = await bekleGorunsun('Mal kabul penceresi', this.sayfa.getByRole('dialog', { name: 'Mal kabul' }));
    await sayiyiBekle('Dönen adet', String(adet), () => p.getByRole('textbox', { name: /Dönen adet/ }).inputValue(), BULMA_SURESI);
    await yazmayiBekle('Kabul et', this.sayfa, /\/stok\/mal-kabul$/, () => tikla('Kabul et', dugme(p, 'Kabul et')));
  }
}
