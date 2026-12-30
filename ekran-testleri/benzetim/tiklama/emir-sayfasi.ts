import type { Locator, Page } from '@playwright/test';
import { BULMA_SURESI, EskimisSenaryo, bekleGorunsun, dugme, sayfaAc, sec, tikla, varsaTikla, yaz, yazmayiBekle } from './ekran.ts';
import { alan } from '../senaryolar/uretim.ts';

const kacis = (m: string): string => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const altEmir = (g: unknown, ne: string): number => {
  const id = alan(g, 'altEmirId');
  if (typeof id !== 'number') throw new EskimisSenaryo(`"${ne}" cevabında kol emri yok`);
  return id;
};

// Üretim emri sayfası (`/uretim-emirleri/:id`): planlamacının emri böldüğü, adım eklediği ve adetleri okuduğu yer.
export class EmirSayfasi {
  readonly sayfa: Page;
  readonly emirId: number;
  constructor(sayfa: Page, emirId: number) { this.sayfa = sayfa; this.emirId = emirId; }

  async ac(): Promise<void> {
    await sayfaAc(this.sayfa, `/uretim-emirleri/${String(this.emirId)}?sekme=adimlar`);
    await bekleGorunsun('İş emirleri tablosu', this.sayfa.getByRole('columnheader', { name: /^Sağlam/ }), 30_000);
  }

  // İş emirleri tablosunun bir OP satırındaki sayı; çizgi "henüz yok" demektir. Hurda ve hatalı, Sağlam hücresinin altında yalnız varsa yazar.
  async adet(opNo: number, sutun: 'Sağlam' | 'Hurda' | 'Hatalı'): Promise<number | null> {
    const hucre = this.sayfa.getByRole('table', { name: 'İş emirleri' }).locator(`tr[data-satir="${String(opNo)}"] td[data-sutun="saglam"]`);
    await bekleGorunsun('İş emirleri tablosu', this.sayfa.getByRole('table', { name: 'İş emirleri' }));
    if (await hucre.count() === 0) throw new EskimisSenaryo(`Emir sayfasında OP ${String(opNo)} "${sutun}" yok`);
    const sayi = (m: string | undefined): number | null => { const x = /-?\d+/.exec((m ?? '').replace(/\./g, '')); return x === null ? null : Number(x[0]); };
    const saglam = sayi(await hucre.locator('b').first().innerText());
    if (sutun === 'Sağlam') return saglam;
    const ek = (await hucre.locator('small').allInnerTexts()).find((x) => x.trim().endsWith(sutun.toLocaleLowerCase('tr')));
    return ek === undefined ? (saglam === null ? null : 0) : sayi(ek);
  }

  private async emirMenusu(madde: RegExp): Promise<void> {
    await tikla('İşlemler', this.sayfa.getByRole('button', { name: /işlemleri$/ }));
    await tikla(String(madde), this.sayfa.getByRole('menuitem', { name: madde }));
  }

  async adimEkle(sonraOp: number, tipKodu: string): Promise<void> {
    const s = this.sayfa;
    await this.emirMenusu(/^Ek adım ekle/);
    await sec('Tür', s.getByLabel('Tür', { exact: true }), { label: 'Ek adım' });
    await sec('Yeri', s.getByLabel(/^Yeri( \*)?$/), String(sonraOp));
    await this.koduSec('Operasyon', s.getByLabel(/^Operasyon( \*)?$/), tipKodu);
    await yaz('Hazırlık dk', s.getByLabel('Hazırlık dk', { exact: true }), '10');
    await yaz('Birim dk', s.getByLabel('Birim dk', { exact: true }), '2');
    await yazmayiBekle('Ek adımı ekle', s, /\/ek-adim$/, () => tikla('Ek adımı ekle', dugme(s, 'Ek adımı ekle')));
  }

  private async koduSec(ne: string, l: Locator, kod: string): Promise<void> {
    await bekleGorunsun(ne, l);
    const deger = await l.locator('option').filter({ hasText: new RegExp(`^${kacis(kod)}(\\s|$)`) }).first().getAttribute('value', { timeout: BULMA_SURESI }).catch(() => null);
    if (deger === null) throw new EskimisSenaryo(`"${ne}" listesinde ${kod} yok`);
    await sec(ne, l, deger);
  }

  async makineSec(opNo: number, makineKod: string): Promise<void> {
    await tikla(`OP ${String(opNo)} işlemleri`, this.sayfa.getByRole('button', { name: new RegExp(`^OP ${String(opNo)} .*işlemleri$`) }));
    await tikla('İş emrini düzenle', this.sayfa.getByRole('menuitem', { name: 'İş emrini düzenle' }));
    const p = await bekleGorunsun('Adım penceresi', this.sayfa.getByRole('dialog'));
    await this.koduSec('Ana makine', p.getByLabel('Ana makine'), makineKod);
    await yazmayiBekle('Kaydet', this.sayfa, /\/adim-kaynagi$/, () => tikla('Kaydet', dugme(p, 'Kaydet')));
  }

  // Kalitenin önerisi planlamanın Bekleyen işler listesindedir; planlama operasyonu, makineyi ve süreyi yazıp onaylar.
  async reworkOnerisiniOnayla(emirNo: string, adet: number, tipKodu: string, makineKod: string): Promise<void> {
    await sayfaAc(this.sayfa, '/uretim-emirleri?gorunum=bekleyen');
    const satir = this.sayfa.getByRole('row').filter({ hasText: emirNo }).filter({ has: this.sayfa.getByText(`${String(adet)} adet`, { exact: true }) });
    await tikla('İncele ve onayla', satir.getByRole('button', { name: 'İncele ve onayla' }), 30_000);
    const p = await bekleGorunsun('Rework önerisi penceresi', this.sayfa.getByRole('dialog', { name: /rework önerisi$/ }));
    await yaz('Adımın adı', p.getByLabel('Adımın adı'), 'Çapak temizleme');
    await this.koduSec('Operasyon *', p.getByLabel('Operasyon *'), tipKodu);
    await this.koduSec('Makine', p.getByLabel('Makine', { exact: true }), makineKod);
    await yaz('Hazırlık dk', p.getByLabel('Hazırlık dk'), '10');
    await yaz('Birim dk', p.getByLabel('Birim dk'), '2');
    await yazmayiBekle('Onayla ve aç', this.sayfa, /\/rework-onerileri\/\d+\/onayla$/, () => tikla('Onayla ve aç', dugme(p, 'Onayla ve aç')));
  }

  async planaAl(): Promise<void> {
    await yazmayiBekle('Plana al', this.sayfa, /\/plana-al$/, () => tikla('Plana al', dugme(this.sayfa, 'Plana al')));
  }

  // Üretim tablosunun Hazırlık sütunları: emrin işleri birlikte seçilip gönderilir; eksik hazırlık uyarısı geçilir. Sonuç, işler sırayla
  // yazıldıktan sonra "N iş terminale gönderildi" diye söylenir.
  async terminaleGonder(emirNo: string, oplar: readonly number[]): Promise<void> {
    const s = this.sayfa;
    const gonder = new RegExp(`^${String(oplar.length)} işi gönder$`);
    await sayfaAc(s, '/arkon/uretim?bolum=tablo&sutunlar=hazirlik');
    for (const op of oplar) await tikla(`Op ${String(op)} seçimi`, s.getByRole('checkbox', { name: `Seç: ${emirNo} OP ${String(op)}`, exact: true }), 30_000);
    await tikla('Seçilenleri gönder', dugme(s.getByRole('toolbar', { name: 'Seçilen işler' }), gonder));
    const p = await bekleGorunsun('Terminale gönder penceresi', s.getByRole('dialog', { name: /^Terminale gönder/ }), 30_000);
    // Tek uyarıda "Hepsini işaretle" çıkmaz; ilk kutu her iki hâlde de hepsini kapsar.
    await varsaTikla(p.getByRole('checkbox').first());
    await yazmayiBekle('Terminale gönder', s, /\/arkon\/belgeler\/pkgs\/.+\/yaz$/, () => tikla('Gönder', dugme(p, gonder)));
    await bekleGorunsun(`${String(oplar.length)} iş terminale gönderildi`, s.getByText(new RegExp(`^${String(oplar.length)} iş terminale gönderildi`)), 30_000);
  }

  // `ayrilma` ve `birlesme` rotadaki sıra numarasıdır (1, 2, 3). Açılan kol emrinin kimliği döner.
  async kolAyir(ayrilma: number, birlesme: number, adet: number): Promise<number> {
    await this.emirMenusu(/^Böl/);
    await tikla('Kol ayır', dugme(this.sayfa, 'Kol ayır'));
    for (const n of [ayrilma, birlesme]) await tikla(`${String(n)}. adım`, dugme(this.sayfa, new RegExp(`^${String(n)}\\. adım`)));
    await yaz('Kol miktarı', this.sayfa.getByLabel('Kol miktarı'), String(adet));
    return altEmir(await yazmayiBekle('Kolu ayır', this.sayfa, /\/bol$/, () => tikla('Kolu ayır ve onaya gönder', dugme(this.sayfa, 'Kolu ayır ve onaya gönder'))), 'Kolu ayır');
  }

  async kismiFason(opNo: number, adet: number, firmaAd: string): Promise<number> {
    const s = this.sayfa;
    await tikla(`OP ${String(opNo)} işlemleri`, s.getByRole('button', { name: new RegExp(`^OP ${String(opNo)} .*işlemleri$`) }));
    await tikla('Fasona al', s.getByRole('menuitem', { name: 'Fasona al' }));
    const p = await bekleGorunsun('Nerede yapılsın penceresi', s.getByRole('dialog'));
    await sec('Nerede yapılır', p.getByLabel('Nerede yapılır'), 'fason');
    await sec('Ne kadarı', p.getByLabel('Ne kadarı'), 'kismi');
    await yaz('Fasona gidecek adet', p.getByLabel('Fasona gidecek adet'), String(adet));
    await tikla('Fason firma', dugme(p, /^Fason firma/));
    await yaz('Firma araması', s.getByRole('dialog').last().getByRole('textbox').or(s.getByRole('combobox', { expanded: true })).or(s.getByRole('searchbox')).last(), firmaAd);
    await tikla(firmaAd, s.getByRole('option', { name: new RegExp(kacis(firmaAd)) }).or(s.getByRole('button', { name: new RegExp(kacis(firmaAd)) })));
    return altEmir(await yazmayiBekle('Kaydet', s, /\/kismi-fason$/, () => tikla('Kaydet', dugme(p, 'Kaydet'))), 'Bir kısmı fasonda');
  }
}
