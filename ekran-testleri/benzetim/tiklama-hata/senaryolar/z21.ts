import type { Page } from '@playwright/test';
import { IstekGitmedi, SayiHatasi, bekleGorunsun, dugme, sayfaAc, tikla, yaz, yazmayiBekle } from '../../tiklama/ekran.ts';
import { firmaAc, kartAc } from '../../tiklama/hazirlik.ts';
import type { Istasyon, Kurulum } from '../../tiklama/hazirlik.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { alan, liste, sayi } from '../../senaryolar/uretim.ts';

const PLANLAMA = 'ornek.planlama', MUDUR = 'ornek.mudur';
const ADET = 7;
const SIPARISSIZ = 'Bu projede bu ürünün onaylı siparişi yok. Emir projeye bağlanır, siparişe bağlanmaz.';
const AC = 'Siparişi olmayan proje seçilir, çok katmanlı 7 adetlik emir açılır';
const KAYIT = 'Emir projeye bağlı, siparişe bağsız; 6 adımı emir sayfasında görünür';
const SEVIYE = 'Seviye 1 ve ayrı emir: ana ve alt emir aynı projeye açılır';
const SON = 'Son denetim';
type Giren = readonly (readonly [malzemeNo: number, miktar: number])[];

// Her giren listesi bir adımdır.
async function rotaAc({ i }: Kurulum, malzemeNo: number, istasyon: Istasyon, adimlar: readonly Giren[]): Promise<void> {
  const tip = sayi(liste(await i.oku(PLANLAMA, '/rota/secenekler'), 'operasyonTipleri').find((x) => alan(x, 'kod') === 'TRN'), 'id');
  const urun = `/rota/urunler/${String(malzemeNo)}`;
  const c = await i.dene(PLANLAMA, `${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
  // Onaylanan kartın taslağını sunucunun dakikalık taraması da açabilir; varsa onunla sürülür.
  const id = c.durum === 200 ? sayi(c.govde, 'id') : sayi(liste(await i.oku(PLANLAMA, urun), 'revizyonlar').find((x) => alan(x, 'durum') === 'taslak'), 'id');
  const yol = `/rota/revizyonlar/${String(id)}`;
  const kayit = await i.yaz(PLANLAMA, `${yol}/kaydet`, {
    surum: sayi(await i.oku(PLANLAMA, yol), 'revizyon', 'surum'), aciklama: null,
    adimlar: adimlar.map((girenler, n) => ({
      opNo: null, operasyonTipiId: tip, ad: `Adım ${String(n + 1)}`, kaynak: { tur: 'makine', id: istasyon.makineId }, ayarSuresiDk: 10, birimSureDk: 1,
      bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
      adaylar: [], bilesenler: girenler.map(([no, miktar]) => ({ malzemeId: no, miktar, fireYuzde: 0 })), yanUrunler: [],
    })),
  });
  const onayda = await i.yaz(PLANLAMA, `${yol}/onaya-gonder`, { surum: sayi(kayit, 'surum') });
  await i.yaz(MUDUR, `${yol}/onayla`, { surum: sayi(onayda, 'surum'), yururlugeAl: true });
}

const form = (sayfa: Page) => sayfa.getByRole('dialog', { name: 'Yeni üretim emri' });

async function formdanSec(sayfa: Page, ad: string, metin: string): Promise<void> {
  await tikla(ad, dugme(form(sayfa), ad), 30_000);
  await yaz(`${ad} ara`, sayfa.getByRole('combobox', { name: `${ad} ara` }), metin);
  await tikla(`${ad}: ${metin}`, sayfa.getByRole('listbox', { name: ad }).getByRole('option').filter({ hasText: metin }));
}

async function formDoldur(sayfa: Page, mamulKod: string, projeKod: string): Promise<void> {
  await sayfaAc(sayfa, '/uretim-emirleri?yeni=1');
  await formdanSec(sayfa, 'Ürün', mamulKod);
  await formdanSec(sayfa, 'Proje', projeKod);
  await yaz('Miktar', form(sayfa).getByRole('textbox', { name: 'Miktar', exact: true }), String(ADET));
  await tikla('Çok katmanlı', form(sayfa).getByRole('checkbox', { name: /Çok katmanlı/ }), 30_000);
}

// Hatanın görünüşü tam da isteğin gitmemesiydi: form sipariş satırı istiyor, seçecek alan göstermiyordu. Bu yüzden burada "eskimiş" sayılmaz.
async function emriOlustur(sayfa: Page): Promise<unknown> {
  try {
    return await yazmayiBekle('Emri oluştur', sayfa, /\/emre-kopyala$/, () => tikla('Emri oluştur', dugme(form(sayfa), 'Emri oluştur')));
  } catch (h) {
    if (!(h instanceof IstekGitmedi)) throw h;
    const uyari = await form(sayfa).getByRole('alert').allInnerTexts();
    throw new SayiHatasi('Emri oluştur', 'emir açılır', `istek gitmedi: ${uyari.join(' ').slice(0, 200)}`);
  }
}

export const z21: TiklamaSenaryosu = {
  ad: 'Z21', baslik: 'Siparişi olmayan projeyle çok katmanlı emir (5463)', tesis: 1,
  adimlar: [AC, KAYIT, SEVIYE, SON],
  async kos(s) {
    const { sayfa } = await s.cihaz(PLANLAMA);
    let mamulKod = '', dipKod = '', projeKod = '', projeId = 0, emirId = 0;
    const emir = async (id: number) => {
      const e = alan(await s.k.i.oku(PLANLAMA, `/adimli-emirler/${String(id)}`), 'emir');
      return { adet: alan(e, 'adet'), projeId: alan(e, 'projeId'), siparisSatiriId: alan(e, 'siparisSatiriId'), adim: liste(e, 'isEmirleri').length };
    };
    await s.adim(HAZIRLIK_ADIMI, async () => {
      // Mamul iki yarı mamul kullanır, birincisinin de kendi yarı mamulü vardır: 2 + 1 + 1 + 2 = 6 adım.
      const ham = await kartAc(s.k, 'hammadde'), dip = await kartAc(s.k, 'yarimamul'), bir = await kartAc(s.k, 'yarimamul'), iki = await kartAc(s.k, 'yarimamul'), mamul = await kartAc(s.k, 'mamul');
      await rotaAc(s.k, dip.no, s.tesis.torna, [[[ham.no, 1]]]);
      await rotaAc(s.k, bir.no, s.tesis.torna, [[[dip.no, 1]], []]);
      await rotaAc(s.k, iki.no, s.tesis.torna, [[[ham.no, 1]]]);
      await rotaAc(s.k, mamul.no, s.tesis.freze, [[[bir.no, 1]], [[iki.no, 2]]]);
      const p = await s.k.i.yaz(PLANLAMA, '/projeler', { ad: s.k.r.kod('proje'), kategori: 'PRJ', firmaId: (await firmaAc(s.k, 'musteri')).id });
      [mamulKod, dipKod, projeKod, projeId] = [mamul.kod, dip.kod, String(alan(p, 'kod')), sayi(p, 'id')];
    });
    await s.adim(AC, async () => {
      await formDoldur(sayfa, mamulKod, projeKod);
      emirId = sayi(await emriOlustur(sayfa), 'uretimEmriId');
    });
    await s.adim(KAYIT, async () => {
      await s.esit('Açılan emir', { adet: ADET, projeId, siparisSatiriId: null, adim: 6 }, () => emir(emirId), 0);
      await sayfaAc(sayfa, `/uretim-emirleri/${String(emirId)}?sekme=adimlar`);
      const tablo = sayfa.locator('table').filter({ has: sayfa.getByRole('columnheader', { name: /^Sağlam/ }) }).first();
      await bekleGorunsun('İş emirleri tablosu', tablo, 30_000);
      await s.esit('Emir sayfasındaki adım satırı', 6, () => tablo.locator('tbody tr[data-satir]').count(), 10_000);
    });
    await s.adim(SEVIYE, async () => {
      await formDoldur(sayfa, mamulKod, projeKod);
      await bekleGorunsun(SIPARISSIZ, form(sayfa).getByText(SIPARISSIZ));
      await tikla('Seviye 1', dugme(form(sayfa).getByRole('group', { name: 'Patlatma seviyesi' }), 'Seviye 1'));
      await tikla(`${dipKod} ayrı emir aç`, form(sayfa).getByRole('checkbox', { name: new RegExp(`^${dipKod} .*ayrı emir aç$`) }));
      const c = await emriOlustur(sayfa);
      const altlar = liste(c, 'altEmirler');
      await s.esit('Alt emir sayısı', 1, () => Promise.resolve(altlar.length), 0);
      await s.esit('Ana emir', { adet: ADET, projeId, siparisSatiriId: null, adim: 5 }, () => emir(sayi(c, 'uretimEmriId')), 0);
      await s.esit('Alt emir', { adet: ADET, projeId, siparisSatiriId: null, adim: 1 }, () => emir(sayi(altlar[0], 'uretimEmriId')), 0);
    });
    await s.adim(SON, () => { s.hataYok(); return Promise.resolve(); });
  },
};
