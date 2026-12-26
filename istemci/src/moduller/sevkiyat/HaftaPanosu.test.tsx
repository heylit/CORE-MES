import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { HaftaCevabi, HaftaOgesi, Is, PlanaAlCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { gunKaydir } from './bicim.ts';
import { HaftaPanosu, haftaAdi, haftaBasi } from './HaftaPanosu.tsx';
import { fazlaSevkSorusu } from './test-verisi.ts';
import { kisaTarih } from './donem.ts';

const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const oge = (gun: string, o: Partial<HaftaOgesi> = {}): HaftaOgesi => ({
  anahtar: `${gun}:${o.yon ?? 'gidis'}:${o.durum ?? 'planda'}`, kalemId: 1, isId: 1, gun, yon: 'gidis', kaynak: null, durum: 'planda', tasima: 'biz',
  firmaAd: 'ORN Firma', parca: 'ORN-P1', adet: '5', birim: 'adet', belge: null, istenenTarih: null, gecikti: false, ...o,
});
// Sunucu haftayı istenen pazartesiden kurar; bugün haftanın çarşambasıdır (ekran saatinden bağımsız).
function hafta(bas: string, ogeler: (b: string) => HaftaOgesi[]): HaftaCevabi {
  return {
    baslangic: bas, bugun: gunKaydir(bas, 2),
    gunler: Array.from({ length: 7 }, (_, i) => ({ tarih: gunKaydir(bas, i), plan: i === 1 ? 'onayli' : i === 2 ? 'taslak' : 'yok', aracSayisi: i === 1 ? 2 : 0 })),
    ogeler: ogeler(bas),
  };
}
const ISLEMLER: Kullanici['islemler'] = ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz'];
const IS = (id: number, tarih: string): Is => ({
  id, tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: 4, agirlikKilogram: '12.5', paletSayisi: 2, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: '09:00', birakisEnGec: null, belgeNo: 'ORN-IRS-1', aciklama: 'ORN açıklama', sabitAracId: null,
  istenenTarih: tarih, durum: 'havuzda', yapilamadiSayisi: 0, sonNot: null, surum: 3,
});
function sunucuKur(ogeler: (b: string) => HaftaOgesi[], durum = 200, ayar: { islemler?: Kullanici['islemler']; planaAl?: PlanaAlCevabi; fazla?: boolean; tasindigiGun?: (hedef: string) => string } = {}) {
  const istenen: string[] = [];
  const yazilan: unknown[] = [];
  const kullanici: Kullanici = { id: 5, ad: 'Deneme Sevkiyatçı', islemler: ayar.islemler ?? ['sayfa.sevkiyat', 'sevkiyat.oku'] };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const u = new URL(adres, 'http://x');
    if (u.pathname === '/api/oturum') return json({ kullanici } satisfies OturumCevabi);
    if (u.pathname === '/api/sevkiyat/tum-isler/plana-al' && istek?.method === 'POST') {
      const g = JSON.parse(String(istek.body)) as { fazlaOnayi?: unknown };
      yazilan.push(g);
      if (ayar.fazla && !g.fazlaOnayi) return json(fazlaSevkSorusu({}, { satirId: 32, siparisNo: 'ORN-SIP-2', fazla: 1 }), 409);
      return json(ayar.planaAl ?? { isIdleri: [1], noktasiz: [] });
    }
    const plan = /^\/api\/sevkiyat\/planlar\/(.+)$/.exec(u.pathname);
    if (plan) return json({ tarih: plan[1], isler: [IS(11, plan[1]!), IS(12, plan[1]!)] });
    const guncelle = /^\/api\/sevkiyat\/isler\/(\d+)\/guncelle$/.exec(u.pathname);
    if (guncelle && istek?.method === 'POST') {
      const g = JSON.parse(String(istek.body)) as { tarih: string };
      yazilan.push({ yol: u.pathname, govde: g });
      return json({ is: { ...IS(Number(guncelle[1]), ayar.tasindigiGun?.(g.tarih) ?? g.tarih), surum: 4 } });
    }
    if (u.pathname !== '/api/sevkiyat/hafta') return json({ kod: 'BULUNAMADI', mesaj: 'yok' }, 404);
    const bas = u.searchParams.get('baslangic')!;
    istenen.push(bas);
    return durum === 200 ? json(hafta(bas, ogeler)) : json({ kod: 'HATA', mesaj: 'Sunucu hatası' }, durum);
  }));
  return Object.assign(istenen, { yazilan });
}
function ac() {
  const gunuAc = vi.fn();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><HaftaPanosu gunuAc={gunuAc} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return gunuAc;
}
const sutunlar = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.tc-hf-pano > li')];
const gunListesi = (): HTMLDetailsElement[] => [...document.querySelectorAll<HTMLDetailsElement>('.tc-hf-gunler > details')];
const sayilar = (sutun: HTMLElement): HTMLElement => sutun.querySelector<HTMLElement>('.tc-hf-gun-sayi')!;
const kartlar = (yer: HTMLElement) => [...yer.querySelectorAll<HTMLElement>('.tc-hf-kart')];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('haftaBasi ve haftaAdi', () => {
  it('haftanın pazartesisi; ay içi ve ay aşan hafta adı', () => {
    expect(haftaBasi('2026-12-09')).toBe('2026-12-07');
    expect(haftaBasi('2026-12-13')).toBe('2026-12-07');
    expect(haftaBasi('2026-12-07')).toBe('2026-12-07');
    expect(haftaAdi('2026-12-07')).toBe('7–13 Aralık 2026');
    expect(haftaAdi('2026-12-28')).toBe('28 Aralık – 3 Ocak 2027');
  });
});

describe('HaftaPanosu', () => {
  it('yedi gün sütunu; başlıkta Gidecek/Gelecek sayısı, plan durumu ve Bugün; kartlar kendi gününde ve yönünde', async () => {
    const istenen = sunucuKur((b) => [
      oge(gunKaydir(b, 2), { firmaAd: 'ORN Gidecek Firma', parca: 'ORN-P1', adet: '1250', belge: 'ORN-EMR-1' }),
      oge(gunKaydir(b, 2), { yon: 'gelis', tasima: 'firma', parca: 'ORN-P2' }),
      oge(gunKaydir(b, 2), { yon: 'gelis', durum: 'hazir-olunca', parca: 'ORN-P3' }),
      oge(gunKaydir(b, 4), { durum: 'plana-alinacak', parca: 'ORN-SERIT' }),
      oge(gunKaydir(b, 0), { gecikti: true, parca: 'ORN-GEC' }),
    ]);
    ac();
    await waitFor(() => expect(within(sayilar(sutunlar()[2]!)).getByTitle('Gelecek').textContent).toBe('2'));
    const bas = istenen[0]!;
    expect(sutunlar()).toHaveLength(7);
    const car = sutunlar()[2]!;
    expect(within(sayilar(car)).getByTitle('Gidecek').textContent).toBe('1');
    expect(within(car).getByText('Bugün')).toBeTruthy();
    expect(within(car).getByText('Taslak')).toBeTruthy();
    expect(within(sutunlar()[1]!).getByText('Onaylı · 2 araç')).toBeTruthy();
    const gidis = car.querySelector<HTMLElement>('.tc-hf-bolum[data-yon="gidis"]')!;
    const gelis = car.querySelector<HTMLElement>('.tc-hf-bolum[data-yon="gelis"]')!;
    expect(kartlar(gidis)).toHaveLength(1);
    expect(gidis.textContent).toContain('ORN Gidecek Firma');
    expect(gidis.textContent).toContain('ORN-P1');
    expect(gidis.querySelector('.tc-hf-miktar')?.textContent).toBe('1.250 adet');
    expect(gidis.textContent).toContain('ORN-EMR-1');
    expect(gidis.textContent).toContain('Planda');
    expect(kartlar(gelis).map((k) => k.textContent)).toEqual([expect.stringContaining('Hazır olunca'), expect.stringContaining('Firma getirir')]);
    // Şerit ve gecikmiş gün sütununda yer almaz.
    expect(kartlar(sutunlar()[4]!)).toHaveLength(0);
    expect(kartlar(sutunlar()[0]!)).toHaveLength(0);
    const serit = screen.getByRole('group', { name: 'Plana alınacak' });
    expect(kartlar(serit)).toHaveLength(1);
    expect(serit.textContent).toContain('ORN-SERIT');
    // Yazma yetkisi yoksa seçim ve Güne al yok.
    expect(within(serit).queryByRole('checkbox')).toBeNull();
    expect(within(serit).queryByRole('button', { name: /Güne al/ })).toBeNull();
    const gecikmis = screen.getByRole('group', { name: 'Gecikmiş' });
    expect(kartlar(gecikmis)).toHaveLength(1);
    expect(gecikmis.textContent).toContain('ORN-GEC');
    expect(gecikmis.textContent).toContain(`${kisaTarih(bas)} günüydü`);
    expect(screen.getByText(haftaAdi(bas))).toBeTruthy();
  });

  it('yön düğmesi o yönü her yerden gizler; son açık yön kapanmaz', async () => {
    sunucuKur((b) => [oge(gunKaydir(b, 2)), oge(gunKaydir(b, 2), { yon: 'gelis' }), oge(gunKaydir(b, 3), { yon: 'gelis', gecikti: true })]);
    ac();
    const gelecek = await screen.findByRole('button', { name: /^Gelecek/, pressed: true });
    await waitFor(() => expect(gelecek.textContent).toContain('2'));
    fireEvent.click(gelecek);
    expect(sutunlar()[2]!.querySelector('.tc-hf-bolum[data-yon="gelis"]')).toBeNull();
    expect(within(sayilar(sutunlar()[2]!)).queryByTitle('Gelecek')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Gecikmiş' })).toBeNull();
    const gidecek = screen.getByRole('button', { name: /^Gidecek/, pressed: true });
    fireEvent.click(gidecek);
    expect(gidecek.getAttribute('aria-pressed')).toBe('true');
  });

  it('dar ekran listesi: aynı günler, yalnız bugün açık; boş günde "İş yok" ve Günün planı düğmesi', async () => {
    const istenen = sunucuKur((b) => [oge(gunKaydir(b, 2))]);
    const gunuAc = ac();
    await waitFor(() => expect(kartlar(gunListesi()[2]!)).toHaveLength(1));
    expect(gunListesi()).toHaveLength(7);
    expect(gunListesi().map((d) => d.open)).toEqual([false, false, true, false, false, false, false]);
    expect(within(gunListesi()[5]!).getAllByText('İş yok')).toHaveLength(2);
    fireEvent.click(within(gunListesi()[5]!).getByRole('button', { name: 'Günün planı' }));
    expect(gunuAc).toHaveBeenCalledWith(gunKaydir(istenen[0]!, 5));
  });

  it('Güne al: seçilen şerit kalemleri tek komutla seçilen güne gider; geçmiş gün ve onaylı plan pasif', async () => {
    const istenen = sunucuKur((b) => [
      oge(gunKaydir(b, 3), { durum: 'plana-alinacak', parca: 'ORN-S1', istenenTarih: gunKaydir(b, 3) }),
      oge(gunKaydir(b, 4), { durum: 'plana-alinacak', parca: 'ORN-S2', yon: 'gelis' }),
    ], 200, { islemler: ISLEMLER });
    ac();
    const serit = await screen.findByRole('group', { name: 'Plana alınacak' });
    await waitFor(() => expect(kartlar(serit)).toHaveLength(2));
    const dugme = await within(serit).findByRole('button', { name: 'Seçilenleri güne al' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(serit).getByRole('checkbox', { name: 'ORN-S1 seç' }));
    fireEvent.click(within(serit).getByRole('checkbox', { name: 'ORN-S2 seç' }));
    expect(dugme.textContent).toContain('Güne al (2)');
    fireEvent.click(dugme);
    const bas = istenen[0]!;
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: new RegExp(`Pzt ${kisaTarih(bas)}`) }).getAttribute('aria-disabled')).toBe('true');
    expect(within(menu).getByRole('menuitem', { name: new RegExp(`Sal ${kisaTarih(gunKaydir(bas, 1))}`) }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(`Per ${kisaTarih(gunKaydir(bas, 3))}`) }));
    await waitFor(() => expect(istenen.yazilan).toHaveLength(1));
    expect(istenen.yazilan[0]).toEqual({ anahtarlar: [`${gunKaydir(bas, 3)}:gidis:plana-alinacak`, `${gunKaydir(bas, 4)}:gelis:plana-alinacak`], tarih: gunKaydir(bas, 3), erkenGerekce: null });
    expect(await screen.findByText(/2 kalem|1 kalem/)).toBeTruthy();
  });

  it('Güne al: serbest bırakmanın uyarısı bildirilir', async () => {
    const uyari = 'ORN-EMIR-1 partilere dağıtılmış; yerine partileri bırakıldı.';
    sunucuKur((b) => [oge(gunKaydir(b, 3), { durum: 'plana-alinacak', parca: 'ORN-S1' })], 200, { islemler: ISLEMLER, planaAl: { isIdleri: [5], noktasiz: [], uyarilar: [uyari] } });
    ac();
    const serit = await screen.findByRole('group', { name: 'Plana alınacak' });
    fireEvent.click(await within(serit).findByRole('checkbox', { name: 'ORN-S1 seç' }));
    fireEvent.click(within(serit).getByRole('button', { name: 'Seçilenleri güne al' }));
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /^Per / }));
    expect(await screen.findByText(uyari)).toBeTruthy();
    expect(screen.getByText(/1 kalem .* gününe alındı/)).toBeTruthy();
  });

  it('Güne al: noktası olmayan firmanın kalemi için kalıcı uyarı', async () => {
    sunucuKur((b) => [oge(gunKaydir(b, 3), { durum: 'plana-alinacak', parca: 'ORN-S1' })], 200, { islemler: ISLEMLER, planaAl: { isIdleri: [], noktasiz: [7] } });
    ac();
    const serit = await screen.findByRole('group', { name: 'Plana alınacak' });
    fireEvent.click(await within(serit).findByRole('checkbox', { name: 'ORN-S1 seç' }));
    fireEvent.click(within(serit).getByRole('button', { name: 'Seçilenleri güne al' }));
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /^Per / }));
    expect(await screen.findByText(/sevk noktası yok/)).toBeTruthy();
  });

  it('4819: siparişi aşan kalemler tek pencerede sorulur; vazgeçilince seçim durur ve hiçbiri alınmaz, onaylanınca hepsi tek komutla gider', async () => {
    const istenen = sunucuKur((b) => [oge(gunKaydir(b, 3), { durum: 'plana-alinacak', parca: 'ORN-S1' })], 200, { islemler: ISLEMLER, fazla: true });
    ac();
    const serit = await screen.findByRole('group', { name: 'Plana alınacak' });
    fireEvent.click(await within(serit).findByRole('checkbox', { name: 'ORN-S1 seç' }));
    const guneAl = async () => {
      fireEvent.click(within(serit).getByRole('button', { name: 'Seçilenleri güne al' }));
      fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /^Per / }));
      return screen.findByRole('dialog', { name: 'Siparişten fazla sevk' });
    };
    const p = await guneAl();
    expect(within(p).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istenen.yazilan).toHaveLength(1);
    expect((within(serit).getByRole('checkbox', { name: 'ORN-S1 seç' }) as HTMLInputElement).checked).toBe(true);
    expect(document.body.textContent).not.toMatch(/gününe alındı|onay ister|Plana alınamadı/);
    fireEvent.click(within(await guneAl()).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/1 kalem .* gününe alındı/)).toBeTruthy();
    expect(istenen.yazilan.at(-1)).toMatchObject({ fazlaOnayi: [{ satirId: 31, takvimId: null, fazla: 3 }, { satirId: 32, takvimId: null, fazla: 1 }] });
  });

  it('Taşı: havuzdaki iş menüden başka güne; gövde işin alanları, yeni gün ve sürüm; araçtaki işte menü yok, araçları onaylı güne ve günden geçer', async () => {
    const istenen = sunucuKur((b) => [
      oge(gunKaydir(b, 3), { parca: 'ORN-TASI', isId: 11 }),
      oge(gunKaydir(b, 3), { parca: 'ORN-ARAC', isId: 12, durum: 'aracta' }),
      oge(gunKaydir(b, 1), { parca: 'ORN-ONAYLI', isId: 13 }),
    ], 200, { islemler: ISLEMLER });
    ac();
    await waitFor(() => expect(kartlar(sutunlar()[3]!)).toHaveLength(2));
    const bas = istenen[0]!;
    expect(within(sutunlar()[3]!).queryByRole('button', { name: 'ORN-ARAC: başka güne taşı' })).toBeNull();
    expect(within(sutunlar()[1]!).getByRole('button', { name: 'ORN-ONAYLI: başka güne taşı' })).toBeTruthy();
    fireEvent.click(within(sutunlar()[3]!).getByRole('button', { name: 'ORN-TASI: başka güne taşı' }));
    const menu = await screen.findByRole('menu');
    for (const [i, ad] of [[0, 'Pzt'], [3, 'Per']] as const) {
      expect(within(menu).getByRole('menuitem', { name: new RegExp(`${ad} ${kisaTarih(gunKaydir(bas, i))}`) }).getAttribute('aria-disabled')).toBe('true');
    }
    fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(`Cum ${kisaTarih(gunKaydir(bas, 4))}`) }));
    await waitFor(() => expect(istenen.yazilan).toHaveLength(1));
    expect(istenen.yazilan[0]).toEqual({ yol: '/api/sevkiyat/isler/11/guncelle', govde: {
      tarih: gunKaydir(bas, 4), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: 4, agirlikKilogram: 12.5, paletSayisi: 2, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: '09:00', birakisEnGec: null, belgeNo: 'ORN-IRS-1', aciklama: 'ORN açıklama', sabitAracId: null, surum: 3,
    } });
    expect(await screen.findByText(/ORN-TASI Cum .* gününe taşındı/)).toBeTruthy();
  });

  it('Taşı: yetkisi olmayanda menü ve sürükleme yok', async () => {
    sunucuKur((b) => [oge(gunKaydir(b, 3), { parca: 'ORN-TASI', isId: 11 })]);
    ac();
    await waitFor(() => expect(kartlar(sutunlar()[3]!)).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'ORN-TASI: başka güne taşı' })).toBeNull();
    expect(kartlar(sutunlar()[3]!)[0]!.getAttribute('draggable')).toBeNull();
  });

  it('Taşı: sürüklenen kart bırakılabilecek güne gider; geçmiş güne bırakılmaz; planda kalan iş için uyarı', async () => {
    const istenen = sunucuKur((b) => [oge(gunKaydir(b, 3), { parca: 'ORN-TASI', isId: 11 })], 200, { islemler: ISLEMLER, tasindigiGun: () => '2000-01-01' });
    ac();
    await waitFor(() => expect(kartlar(sutunlar()[3]!)).toHaveLength(1));
    const bas = istenen[0]!;
    const veri = new Map<string, string>();
    const dataTransfer = { setData: (t: string, v: string) => veri.set(t, v), getData: (t: string) => veri.get(t) ?? '', get types() { return [...veri.keys()]; }, effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(kartlar(sutunlar()[3]!)[0]!, { dataTransfer });
    expect(sutunlar()[0]!.hasAttribute('data-birakilir')).toBe(false);
    expect(sutunlar()[5]!.hasAttribute('data-birakilir')).toBe(true);
    fireEvent.drop(sutunlar()[0]!, { dataTransfer });
    expect(istenen.yazilan).toHaveLength(0);
    fireEvent.dragStart(kartlar(sutunlar()[3]!)[0]!, { dataTransfer });
    fireEvent.drop(sutunlar()[5]!, { dataTransfer });
    await waitFor(() => expect(istenen.yazilan).toHaveLength(1));
    expect((istenen.yazilan[0] as { govde: { tarih: string } }).govde.tarih).toBe(gunKaydir(bas, 5));
    expect(await screen.findByText(/günün planında olduğu için günü değişmedi/)).toBeTruthy();
  });

  it('şerit boşsa "Plana alınacak kalem yok"', async () => {
    sunucuKur(() => [], 200, { islemler: ISLEMLER });
    ac();
    expect(await screen.findByText('Plana alınacak kalem yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Seçilenleri güne al' })).toBeNull();
  });

  it('gün başlığına basınca o günün planı açılır', async () => {
    const istenen = sunucuKur(() => []);
    const gunuAc = ac();
    await waitFor(() => expect(within(sayilar(sutunlar()[0]!)).getByTitle('Gidecek').textContent).toBe('0'));
    const bas = istenen[0]!;
    fireEvent.click(screen.getByRole('button', { name: `Per ${kisaTarih(gunKaydir(bas, 3))} günün planını aç` }));
    expect(gunuAc).toHaveBeenCalledWith(gunKaydir(bas, 3));
  });

  it('önceki ve sonraki hafta düğmesi bir hafta kaydırır; Bu hafta geri getirir', async () => {
    const istenen = sunucuKur(() => []);
    ac();
    await waitFor(() => expect(istenen).toHaveLength(1));
    const bas = istenen[0]!;
    expect((screen.getByRole('button', { name: 'Bu hafta' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki hafta' }));
    await screen.findByText(haftaAdi(gunKaydir(bas, 7)));
    expect(istenen).toContain(gunKaydir(bas, 7));
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    await waitFor(() => expect(istenen).toContain(gunKaydir(bas, -7)));
    fireEvent.click(screen.getByRole('button', { name: 'Bu hafta' }));
    await screen.findByText(haftaAdi(bas));
  });

  it('sunucu hatasında hata kutusu, gün sütunu yok', async () => {
    sunucuKur(() => [], 500);
    ac();
    expect(await screen.findByText(/Hafta yüklenemedi|Sunucu hatası/)).toBeTruthy();
    expect(sutunlar()).toHaveLength(0);
  });
});

describe('yön başlığının sayıları', () => {
  it('açık iş ile tamamlanan ayrı yazılır; tamamlananı olmayan yönde yalnız açık sayı durur', async () => {
    sunucuKur((b) => [oge(b), oge(b, { anahtar: 'b', durum: 'tamamlandi' }), oge(b, { anahtar: 'c', durum: 'tamamlandi' }), oge(b, { anahtar: 'd', yon: 'gelis' })]);
    ac();
    await screen.findByText('2 tamamlandı');
    const [gidis, gelis] = [...document.querySelectorAll('.tc-hf-cip')];
    expect(gidis!.textContent).toMatch(/1\s*2 tamamlandı$/);
    expect(gelis!.textContent).toMatch(/1$/);
  });
});
