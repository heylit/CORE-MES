import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { HazirlikMaddeleriCevabi, HazirlikSablonuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SABLON_ADRESI } from './AdimDurumu.tsx';
import { HazirlikSayfasi } from './HazirlikSayfasi.tsx';
import { EmreOzelSablon } from './EmreOzelSablon.tsx';
import { OKUYUCU, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 3688, 4627: Üretim Emirleri › Hazırlık listesi › Şablon. Adlar uydurmadır (ORN).
const BOS_MATRIS = { yazabilir: false, emirler: [] };
const SAYFA = [{ yol: '/uretim-emirleri/hazirlik-listesi', ekran: HazirlikSayfasi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const madde = (kod: string, ad: string, sira: number) => ({ kod, ad, kisa: ad, sira, acik: true, sistem: true, durduran: kod === 'cnc', sahip: 'ORN', isEmriDuzeyi: true, surum: 1 });
const MADDELER: HazirlikMaddeleriCevabi = { maddeler: [madde('cnc', 'CNC kurulumu', 1), madde('aparat', 'Aparat', 2)], yazabilir: false };
const KALITE = { anahtar: 'kalite', ad: 'ORN kalite', gerekmez: ['cnc', 'aparat'] };
const sablon = (yazar: boolean, durduranAcabilir = false): HazirlikSablonuCevabi => ({
  yazar, durduranAcabilir,
  turler: [
    { operasyonTipiId: null, grup: null, ad: 'Varsayılan (türü olmayan adım)', surum: null, kisiAdi: null, an: null, gerekce: null, satirlar: [], oneri: null },
    { operasyonTipiId: 7, grup: 'TAL', ad: 'ORN freze', surum: 2, kisiAdi: 'ORN Müdür', an: '2026-11-25T08:00:00.000Z', gerekce: 'ilk', satirlar: [
      { madde: 'cnc', gerekli: true, rolId: null, gun: 1, rolAdi: null }, { madde: 'aparat', gerekli: false, rolId: null, gun: 0, rolAdi: null },
    ], oneri: { anahtar: 'talasli-cnc', ad: 'ORN talaşlı', gerekmez: [] } },
    { operasyonTipiId: 9, grup: 'KAL', ad: 'ORN kontrol A', surum: null, kisiAdi: null, an: null, gerekce: null, satirlar: [], oneri: KALITE },
    { operasyonTipiId: 10, grup: 'KAL', ad: 'ORN kontrol B', surum: null, kisiAdi: null, an: null, gerekce: null, satirlar: [], oneri: KALITE },
  ],
});
const kur = (yazar: boolean) => {
  const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
    'GET /adimli-emirler': () => json(200, { emirler: [] }),
    'GET /hazirlik-maddeleri': () => json(200, MADDELER),
    'GET /hazirlik-sablonu': () => json(200, sablon(yazar)),
    'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
    'PUT /hazirlik-sablonu/7': () => json(200, { surum: 3 }),
  });
  ac(SAYFA, SABLON_ADRESI);
  return istekler;
};

const kutu = (ad: string) => screen.getByRole('checkbox', { name: ad }) as HTMLInputElement;
const kaydetDugmesi = () => screen.getByRole('button', { name: /^(Kaydet|\d+ türe kaydet)$/ }) as HTMLButtonElement;
const putlar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'PUT');

describe('3688 hazırlık şablonu sayfası (4076-2 tür × madde tablosu)', () => {
  it('yetkisiz kişi okur, değiştiremez', async () => {
    kur(false);
    expect(await screen.findByText('Şablonu yalnız yetkili kişiler değiştirebilir.')).toBeTruthy();
    expect((await screen.findByRole('checkbox', { name: 'ORN freze: CNC kurulumu' }) as HTMLInputElement).disabled).toBe(true);
    expect(kutu('ORN talaşlı grubundaki bütün türler: Aparat').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /kaydet/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /önerileni yükle/i })).toBeNull();
  });

  it('bütün türler tek tabloda, öneri adıyla gruplu; satırı olmayan madde gerekli, şablon satırı ne diyorsa o', async () => {
    kur(true);
    const tablo = await screen.findByRole('region', { name: 'Hazırlık şablonu tablosu' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Operasyon türü', 'CNC kurulumu', 'Aparat']);
    expect(within(tablo).getByRole('button', { name: /ORN talaşlı, 1 tür/ }).getAttribute('aria-expanded')).toBe('true');
    expect(within(tablo).getByRole('button', { name: /ORN kalite, 2 tür/ })).toBeTruthy();
    expect(kutu('ORN freze: Aparat').checked).toBe(false);
    expect(kutu('ORN kontrol A: Aparat').checked).toBe(true);
    expect(kutu('Varsayılan (türü olmayan adım): Aparat').checked).toBe(true);
    expect(within(tablo).getByText('v2')).toBeTruthy();
    expect(within(tablo).getAllByText('şablon yok')).toHaveLength(3);
    // Değişiklik yokken kayıt çubuğu çıkmaz (tablonun altını örtmez).
    expect(screen.queryByRole('region', { name: 'Kaydedilmemiş değişiklikler' })).toBeNull();
  });

  it('hücre değişir, yalnız değişen tür beklenen sürümle ve istek kimliğiyle PUT olur', async () => {
    const istekler = kur(true);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN freze: Aparat' }));
    expect(screen.getByText('1 türde 1 değişiklik')).toBeTruthy();
    expect(kutu('ORN freze: Aparat').closest('td')?.hasAttribute('data-degisti')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '1 türe kaydet' }));
    await waitFor(() => { expect(putlar(istekler)).toHaveLength(1); });
    const put = putlar(istekler)[0]!;
    expect(put.yol).toBe('/hazirlik-sablonu/7');
    expect(put.kimlik, 'tekrar korumalı uç istek kimliği ister').toMatch(/\S/);
    const g = put.govde as { beklenenSurum: number; gerekce: null; satirlar: { madde: string; gerekli: boolean; gun: number }[] };
    expect(g.beklenenSurum).toBe(2);
    expect(g.gerekce).toBeNull();
    expect(g.satirlar).toEqual([expect.objectContaining({ madde: 'cnc', gerekli: true, gun: 1 }), expect.objectContaining({ madde: 'aparat', gerekli: true })]);
  });

  it('4471 Gönderirken: satırsız hücre "İş türünün kuralı"; seçim tür sürümüne gönderme satırıyla yazılır, hazırlık satırları kalır', async () => {
    const istekler = kur(true);
    const bolum = (await screen.findByText(/^Gönderirken \(eksik bilgi/)).closest('details') as HTMLDetailsElement;
    bolum.open = true;
    const resim = within(bolum).getByRole('combobox', { name: 'ORN freze: Gönderirken Teknik resim' }) as HTMLSelectElement;
    expect([...resim.options].map((o) => o.textContent)).toEqual(['İş türünün kuralı', 'Gerekli', 'Gerekmez']);
    expect(resim.value).toBe('tur');
    fireEvent.change(resim, { target: { value: 'hayir' } });
    expect(screen.getByText('1 türde 1 değişiklik')).toBeTruthy();
    expect(resim.closest('td')?.hasAttribute('data-degisti')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '1 türe kaydet' }));
    await waitFor(() => { expect(putlar(istekler)).toHaveLength(1); });
    const g = putlar(istekler)[0]!.govde as { satirlar: { madde: string; gerekli: boolean }[] };
    expect(g.satirlar.map((x) => [x.madde, x.gerekli])).toEqual([['cnc', true], ['aparat', false], ['gonderme-resim', false]]);
  });

  it('grup satırı gruptaki bütün türleri değiştirir; karışık hâl yarım işaretlidir; kayıt her türe ayrı PUT', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, MADDELER),
      'GET /hazirlik-sablonu': () => json(200, sablon(true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
      'PUT /hazirlik-sablonu/9': () => json(200, { surum: 1 }),
      'PUT /hazirlik-sablonu/10': () => json(200, { surum: 1 }),
    });
    ac(SAYFA, SABLON_ADRESI);
    const grup = await screen.findByRole('checkbox', { name: 'ORN kalite grubundaki bütün türler: Aparat' }) as HTMLInputElement;
    expect(grup.checked).toBe(true);
    fireEvent.click(grup);
    expect([kutu('ORN kontrol A: Aparat').checked, kutu('ORN kontrol B: Aparat').checked]).toEqual([false, false]);
    fireEvent.click(kutu('ORN kontrol A: Aparat'));
    expect(kutu('ORN kalite grubundaki bütün türler: Aparat').indeterminate).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '2 türe kaydet' }));
    await waitFor(() => { expect(putlar(istekler).map((i) => i.yol)).toEqual(['/hazirlik-sablonu/9', '/hazirlik-sablonu/10']); });
    expect(new Set(putlar(istekler).map((i) => i.kimlik)).size, 'her türün kendi istek kimliği').toBe(2);
    expect((putlar(istekler)[1]!.govde as { beklenenSurum: null }).beklenenSurum).toBeNull();
    expect(await screen.findByText('Şablon 2 türe yeni sürüm olarak kaydedildi.')).toBeTruthy();
  });

  it('grup kapanır ve açılır; arama türü ya da grubu süzer', async () => {
    kur(true);
    const dugme = await screen.findByRole('button', { name: /ORN kalite, 2 tür/ });
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('checkbox', { name: 'ORN kontrol A: Aparat' })).toBeNull();
    fireEvent.click(dugme);
    expect(screen.getByRole('checkbox', { name: 'ORN kontrol A: Aparat' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'freze' } });
    expect(screen.queryByRole('checkbox', { name: 'ORN kontrol A: Aparat' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'ORN freze: Aparat' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'yok böyle' } });
    expect(screen.getByText('Aramaya uyan tür yok.')).toBeTruthy();
  });

  it('başlatmayı durduran madde kilitli: işaretliyse kapatılamaz, grup kutusu da kapatamaz', async () => {
    kur(true);
    const cnc = await screen.findByRole('checkbox', { name: 'ORN freze: CNC kurulumu' }) as HTMLInputElement;
    expect([cnc.checked, cnc.disabled]).toEqual([true, true]);
    expect(kutu('ORN kalite grubundaki bütün türler: CNC kurulumu').disabled).toBe(true);
    expect(screen.getByRole('columnheader', { name: 'CNC kurulumu' }).querySelector('svg')).not.toBeNull();
  });

  it('3740 müdür: durduran madde kapanır; uyarı çıkar, gerekçe zorunlu olur; PUT gerekçeyle gider', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, MADDELER),
      'GET /hazirlik-sablonu': () => json(200, sablon(true, true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
      'PUT /hazirlik-sablonu/7': () => json(200, { surum: 3 }),
    });
    ac(SAYFA, SABLON_ADRESI);
    const cnc = await screen.findByRole('checkbox', { name: 'ORN freze: CNC kurulumu' }) as HTMLInputElement;
    expect(cnc.disabled).toBe(false);
    fireEvent.click(cnc);
    expect(screen.getByText(/Durduran madde kapanıyor/)).toBeTruthy();
    expect(kaydetDugmesi().disabled).toBe(true);
    expect(screen.getByText('Başlatmayı durduran maddeyi kapatmak için gerekçe yazın.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Gerekçe (zorunlu)'), { target: { value: 'Bu tür programsız çalışır' } });
    expect(kaydetDugmesi().disabled).toBe(false);
    fireEvent.click(kaydetDugmesi());
    await waitFor(() => { expect(putlar(istekler)).toHaveLength(1); });
    const put = putlar(istekler)[0]!.govde as { gerekce: string; satirlar: { madde: string; gerekli: boolean }[] };
    expect(put.gerekce).toBe('Bu tür programsız çalışır');
    expect(put.satirlar.find((x) => x.madde === 'cnc')?.gerekli).toBe(false);
  });

  it('5363: "Terminale gönderildi" sütunu ve kapatma uyarısı işin yine gönderildiğini söyler; öteki maddelerde yazmaz', async () => {
    const YAZI = 'Kapatmak yalnız denetimi kaldırır; iş yine terminale gönderilir.';
    const turler = sablon(true, true);
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, { ...MADDELER, maddeler: [...MADDELER.maddeler, { ...madde('yayin', 'Terminale gönderildi', 3), durduran: true }] }),
      'GET /hazirlik-sablonu': () => json(200, turler),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
    });
    ac(SAYFA, SABLON_ADRESI);
    const tablo = await screen.findByRole('region', { name: 'Hazırlık şablonu tablosu' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.title.includes(YAZI))).toEqual([false, false, false, true]);
    fireEvent.click(kutu('ORN freze: Terminale gönderildi'));
    expect(screen.getByText(new RegExp(YAZI))).toBeTruthy();
    expect(screen.queryByText(/Durduran madde kapanıyor/)).toBeNull();
    fireEvent.click(kutu('ORN freze: CNC kurulumu'));
    expect(screen.getByText(/Durduran madde kapanıyor/).textContent).toContain(YAZI);
  });

  it('3739 yeni madde: yetkisi olanda düğme görünür, eklenen madde tabloda sütun olur; yetkisizde düğme yok', async () => {
    const eklenmis: HazirlikMaddeleriCevabi = { yazabilir: true, maddeler: [...MADDELER.maddeler, { ...madde('ozel-a', 'Boya onayı', 3), sistem: false, isEmriDuzeyi: true }] };
    let eklendi = false;
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const, 'uretim-emirleri.hazirlik-ayar' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, eklendi ? eklenmis : MADDELER),
      'GET /hazirlik-sablonu': () => json(200, sablon(true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
      'POST /hazirlik-maddeleri/ozel-ekle': () => { eklendi = true; return json(200, eklenmis); },
    });
    ac(SAYFA, SABLON_ADRESI);
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni madde' }));
    fireEvent.change(await screen.findByLabelText(/Madde adı/), { target: { value: 'Boya onayı' } });
    fireEvent.change(screen.getByLabelText(/Kısa ad/), { target: { value: 'Boya' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/hazirlik-maddeleri/ozel-ekle')).toBe(true); });
    expect(await screen.findByRole('checkbox', { name: 'ORN freze: Boya onayı' })).toBeTruthy();
    cleanup();
    kur(true);
    await screen.findByRole('checkbox', { name: 'ORN freze: CNC kurulumu' });
    expect(screen.queryByRole('button', { name: 'Yeni madde' })).toBeNull();
  });

  it('bir tür yazılamazsa ötekiler yazılır; hatalı türün işaretleri kalır, güncel şablonu kişi kendisi yükler', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, MADDELER),
      'GET /hazirlik-sablonu': () => json(200, sablon(true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
      'PUT /hazirlik-sablonu/7': () => json(409, { kod: 'CAKISMA', mesaj: 'Şablon başkası tarafından değiştirildi; sayfayı yenileyip tekrar deneyin.' }),
      'PUT /hazirlik-sablonu/9': () => json(200, { surum: 1 }),
    });
    ac(SAYFA, SABLON_ADRESI);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN freze: Aparat' }));
    fireEvent.click(kutu('ORN kontrol A: Aparat'));
    fireEvent.click(screen.getByRole('button', { name: '2 türe kaydet' }));
    const uyari = await screen.findByRole('alert');
    expect(within(uyari).getByText('ORN freze')).toBeTruthy();
    expect(putlar(istekler).map((i) => i.yol)).toEqual(['/hazirlik-sablonu/7', '/hazirlik-sablonu/9']);
    expect(kutu('ORN freze: Aparat').checked, 'hatalı türün işareti kalır').toBe(true);
    expect(screen.getByText('1 türde 1 değişiklik')).toBeTruthy();
    fireEvent.click(within(uyari).getByRole('button', { name: /Güncel şablonu yükle/ }));
    await waitFor(() => { expect(kutu('ORN freze: Aparat').checked).toBe(false); });
  });

  it('3948 önerileni yükle: grup öneriye göre işaretlenir, durduran madde müdür değilse gerekli kalır; gerekçe dolar; yazılmadan önce kayıt beklenir', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, MADDELER),
      'GET /hazirlik-sablonu': () => json(200, sablon(true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
      'PUT /hazirlik-sablonu/9': () => json(200, { surum: 1 }),
      'PUT /hazirlik-sablonu/10': () => json(200, { surum: 1 }),
    });
    ac(SAYFA, SABLON_ADRESI);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN kalite: önerileni yükle' }));
    expect(istekler.some((i) => i.yontem !== 'GET'), 'öneri kendiliğinden yazılmaz').toBe(false);
    expect([kutu('ORN kontrol A: Aparat').checked, kutu('ORN kontrol B: Aparat').checked]).toEqual([false, false]);
    expect(kutu('ORN kontrol A: CNC kurulumu').checked).toBe(true);
    expect(kutu('ORN freze: Aparat').checked, 'başka grup değişmez').toBe(false);
    expect((screen.getByLabelText(/Gerekçe/) as HTMLTextAreaElement).value).toBe('Önerilen liste');
    fireEvent.click(screen.getByRole('button', { name: '2 türe kaydet' }));
    await waitFor(() => { expect(putlar(istekler)).toHaveLength(2); });
    expect(putlar(istekler)[0]!.govde).toMatchObject({ gerekce: 'Önerilen liste', beklenenSurum: null, satirlar: [expect.objectContaining({ madde: 'cnc', gerekli: true }), expect.objectContaining({ madde: 'aparat', gerekli: false })] });
  });

  it('şablonu olmayan türe dokunmak (aynı değer bile) ilk sürümü yazar; şablonu olan türde fark yoksa yazılmaz', async () => {
    kur(true);
    const a = await screen.findByRole('checkbox', { name: 'ORN kontrol A: Aparat' }) as HTMLInputElement;
    fireEvent.click(a);
    fireEvent.click(a);
    expect(screen.getByText('1 türde 0 değişiklik')).toBeTruthy();
    fireEvent.click(kutu('ORN freze: Aparat'));
    fireEvent.click(kutu('ORN freze: Aparat'));
    expect(screen.getByText('1 türde 0 değişiklik')).toBeTruthy();
  });

  it('3948 operasyona özgü madde: yalnız kendi grubundaki türde kutu, ötekinde "·"', async () => {
    const ozgu: HazirlikMaddeleriCevabi = { yazabilir: false, maddeler: [...MADDELER.maddeler, { ...madde('ayna', 'Ayna / pens / bağlama hazır', 3), operasyonGruplari: ['TAL'] }] };
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /hazirlik-maddeleri': () => json(200, ozgu),
      'GET /hazirlik-sablonu': () => json(200, sablon(true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
    });
    ac(SAYFA, SABLON_ADRESI);
    expect((await screen.findByRole('checkbox', { name: 'ORN freze: Ayna / pens / bağlama hazır' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'ORN kontrol A: Ayna / pens / bağlama hazır' })).toBeNull();
    expect(screen.getByLabelText('ORN kontrol A: Ayna / pens / bağlama hazır bu türde geçerli değil')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'ORN kalite grubundaki bütün türler: Ayna / pens / bağlama hazır' })).toBeNull();
  });

  it('emre özel: farklar listelenir, gerekçeyle yazılır, "Şablona dön" farkı kaldırır', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] }, {
      'GET /hazirlik-maddeleri': () => json(200, MADDELER),
      'GET /hazirlik-sablonu': () => json(200, sablon(true)),
      'GET /adimli-emirler/adim-matrisi': () => json(200, BOS_MATRIS),
      'GET /adimli-emirler/5/hazirlik-sablonu-ozel': () => json(200, { farklar: [{ madde: 'aparat', gerekli: true, kisiAdi: 'ORN Müdür', an: '2026-11-25T08:00:00.000Z', gerekce: 'Bu emirde aparat şart' }] }),
      'PUT /adimli-emirler/5/hazirlik-sablonu-ozel/cnc': () => json(200, { farklar: [] }),
      'POST /adimli-emirler/5/hazirlik-sablonu-ozel/aparat/sil': () => json(200, { farklar: [] }),
    });
    ac([{ yol: '/e', ekran: () => <EmreOzelSablon emirId={5} /> }], '/e');
    const liste = await screen.findByRole('list', { name: 'Emre özel farklar' });
    expect(within(liste).getByText(/bu emirde gerekli/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Şablona dön' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST' && i.yol.endsWith('/aparat/sil'))).toBe(true); });
    fireEvent.change(screen.getByLabelText('Madde'), { target: { value: 'cnc' } });
    const uygula = screen.getByRole('button', { name: 'Bu emirde uygula' }) as HTMLButtonElement;
    expect(uygula.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Gerekçe/), { target: { value: 'Bu emirde CNC yok' } });
    fireEvent.click(uygula);
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'PUT' && i.yol.endsWith('/cnc'))).toBe(true); });
    expect((istekler.find((i) => i.yontem === 'PUT')!.govde as { gerekli: boolean }).gerekli).toBe(false);
    expect(istekler.find((i) => i.yontem === 'PUT')!.kimlik).toMatch(/\S/);
    expect(istekler.find((i) => i.yol.endsWith('/sil'))!.kimlik).toMatch(/\S/);
  });
});
