import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { json, KAPI, sunucuKur, yeniEmirAc } from '../test-ortak.tsx';
import { onizlemeOrnegi, ucKatOrnegi } from '../rotalar/onizleme-ornegi.ts';
import { rotaDurumu } from '../rotalar/test-veri.ts';
import { cokKatmanOzeti, stoktanCikar, yariMamulEksikleri } from './kurallar.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kisi = (islemler: string[]): Kullanici => ({ id: 9, ad: 'Deneme 9', islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', ...islemler] as Kullanici['islemler'] });
const ONIZLEME = '/rota/revizyonlar/71/patlatma-onizleme';
const KOPYA = '/rota/revizyonlar/71/emre-kopyala';
const sunucu = (islemler: string[], onizleme = onizlemeOrnegi()) => sunucuKur(kisi(islemler), {
  durum: rotaDurumu(),
  yazmalar: {
    [`GET ${ONIZLEME}`]: () => json(200, onizleme),
    'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
    'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
    [`POST ${KOPYA}`]: () => json(200, { uretimEmriId: 62, isEmriIdleri: [1, 2, 3] }),
  },
});
// 3039: emir Üretim Emirleri'nin yeni emir penceresinde açılır.
const formAc = async () => {
  const p = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
  await within(p).findByLabelText('Miktar *');
  return p;
};

describe('1476-F çok katmanlı seçim kuralları', () => {
  it('stoktan seçilen düğüm alt ağacıyla çıkar; gönderilen yalnız en üstteki seçimdir; kök çıkmaz', () => {
    const d = onizlemeOrnegi().dugumler;
    expect(stoktanCikar('0.1.1', new Set(['0.1']))).toBe(true);
    expect(stoktanCikar('0.10', new Set(['0.1']))).toBe(false);
    expect(stoktanCikar('0', new Set(['0']))).toBe(false);
    expect(cokKatmanOzeti(d, new Set())).toMatchObject({ parca: 3, kokAdim: 1, altAdim: 2, gonderilecek: [] });
    expect(cokKatmanOzeti(d, new Set(['0.1', '0.1.1']))).toMatchObject({ parca: 1, kokAdim: 1, altAdim: 0, gonderilecek: ['0.1'] });
  });
});

describe('1476-F emir açılışında çok katmanlı seçim: izinli', () => {
  it('işaretlenince bölme gizlenir, durum seçilebilir kalır; stoktan seçilen düğüm emre kopya gövdesine gider', async () => {
    const istekler = sunucu(['rota.emre-kopyala']);
    yeniEmirAc();
    const form = await formAc();
    const kutu = await within(form).findByRole('checkbox', { name: 'Çok katmanlı: alt parçalar bu emirde üretilir' });
    expect((kutu as HTMLInputElement).checked).toBe(false);
    fireEvent.click(kutu);
    expect((within(form).getByRole('combobox', { name: 'Durum' }) as HTMLSelectElement).disabled).toBe(false);
    expect(within(form).getByText(/partilere bölünemez; açıldıktan sonra da bölünemez/)).toBeTruthy();
    fireEvent.click(within(within(form).getByRole('group', { name: 'K1 karşılama' })).getByRole('button', { name: /Stoktan/ }));
    expect(within(form).getByText('Üst parça stoktan; bu parça da emre girmez')).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === KOPYA)).toBe(true));
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ cokKatmanli: true, stoktanDugumler: ['0.1'] });
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).not.toHaveProperty('taslak');
  });

  it('işaretlenmezse gövde bugünkü gibidir (çok katmanlı alanı yok)', async () => {
    const istekler = sunucu(['rota.emre-kopyala']);
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByRole('checkbox', { name: /Çok katmanlı/ });
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === KOPYA)).toBe(true));
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).not.toHaveProperty('cokKatmanli');
  });

  it('Risk N1: form önizlediği revizyonu gönderir; emir başka revizyondan açılacaksa komut durur, emre kopya gitmez', async () => {
    const istekler = sunucuKur(kisi(['rota.emre-kopyala']), {
      durum: rotaDurumu(),
      yazmalar: {
        [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi()),
        'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 72, rotaId: 2, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 2, ad: 'ORN Yeni', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
        'POST /rota/revizyonlar/72/emre-kopyala': () => json(200, { uretimEmriId: 63, isEmriIdleri: [1] }),
      },
    });
    yeniEmirAc();
    const form = await formAc();
    fireEvent.click(await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }));
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    expect(await within(form).findByText(/çok katmanlı emir için formda bu türü seçip katmanları yeniden seçin/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/emre-kopyala'))).toBe(false);
  });

  it('engel varsa kutu kapalıdır ve nedeni gösterilir', async () => {
    sunucu(['rota.emre-kopyala'], onizlemeOrnegi({ engel: 'Kök başına adet tam sayı olmalı.' }));
    yeniEmirAc();
    const form = await formAc();
    const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ });
    expect((kutu as HTMLInputElement).disabled).toBe(true);
    expect(within(form).getByRole('alert').textContent).toMatch(/tam sayı/);
  });
});

describe('1476-F emir açılışında çok katmanlı seçim: reddedilen', () => {
  it('rota.emre-kopyala olmayan seçimi görmez ve önizleme sorulmaz', async () => {
    const istekler = sunucu(['uretim-emirleri.rotasiz-ac']);
    yeniEmirAc();
    const b = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    await within(b).findByText(/Emir açmak için mamul ya da yarı mamul gerekli/);
    expect(within(b).queryByRole('checkbox', { name: /Çok katmanlı/ })).toBeNull();
    expect(istekler.some((i) => i.yol === ONIZLEME)).toBe(false);
  });
});

// 3843 a, 3977 b: kendi rotası olan yarı mamulün stoğu emre yetmiyorsa form uyarır ve kutu (açılabiliyorsa) kendiliğinden işaretli gelir;
// engel değildir, kullanıcı kaldırabilir.
const stoklu = (stoklar: Record<number, number | null>) => {
  const d = rotaDurumu();
  const kart = (id: number, kod: string, ad: string) => ({ id: String(id), kayitNo: id, code: kod, name: ad, type: 'yari' as const, unit: 'adet', cost: null,
    stock: stoklar[id] ?? null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true });
  return { ...d, items: [...(d.items ?? []), kart(13, 'YM-0013', 'Örnek mil'), kart(14, 'YM-0014', 'Örnek burç')] };
};
const urun = (id: number) => ({ id, stokKodu: `YM-00${String(id)}`, ad: `ORN parça ${String(id)}`, tur: 'yari', stokBirimi: 'adet', onayDurumu: 'onayli' });
const dugum = (ad: string, katman: number, id: number, kokBasina: string) => ({ ...onizlemeOrnegi().dugumler[1]!, dugum: ad, katman, malzeme: urun(id), kokBasina });

describe('3843 yarı mamul eksik hesabı', () => {
  const stok = (m: Record<number, number | null>) => (id: number) => m[id] ?? null;
  it('yalnız birinci kat sayılır; gereken kök başına x adettir, stok düşülür', () => {
    const e = yariMamulEksikleri(onizlemeOrnegi().dugumler, 10, stok({ 13: 5, 14: 0 }));
    expect(e).toEqual([{ malzemeId: 13, kod: 'YM-0013', ad: 'Örnek mil', gereken: 20, stok: 5, eksik: 15 }]);
  });
  it('stok yetiyorsa, okunamıyorsa ya da adet tam sayı değilse uyarı yoktur', () => {
    const d = onizlemeOrnegi().dugumler;
    expect(yariMamulEksikleri(d, 10, stok({ 13: 20 }))).toEqual([]);
    expect(yariMamulEksikleri(d, 10, stok({}))).toEqual([]);
    expect(yariMamulEksikleri(d, 2.5, stok({ 13: 0 }))).toEqual([]);
    expect(yariMamulEksikleri(d, null, stok({ 13: 0 }))).toEqual([]);
  });
  it('aynı malzeme iki adımda girerse gereken toplanır, eksi stok sıfır sayılır', () => {
    const d = [dugum('0.1', 1, 21, '1'), dugum('0.2', 1, 21, '2'), dugum('0.3', 1, 22, '1')];
    expect(yariMamulEksikleri(d, 4, stok({ 21: 10, 22: -3 }))).toEqual([
      { malzemeId: 21, kod: 'YM-0021', ad: 'ORN parça 21', gereken: 12, stok: 10, eksik: 2 },
      { malzemeId: 22, kod: 'YM-0022', ad: 'ORN parça 22', gereken: 4, stok: -3, eksik: 4 },
    ]);
  });
});

describe('3843 emir formunda yarı mamul eksik uyarısı', () => {
  const kur = (stoklar: Record<number, number | null>, onizleme = onizlemeOrnegi()) => sunucuKur(kisi(['rota.emre-kopyala']), {
    durum: stoklu(stoklar),
    yazmalar: {
      [`GET ${ONIZLEME}`]: () => json(200, onizleme),
      'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
      'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
      [`POST ${KOPYA}`]: () => json(200, { uretimEmriId: 62, isEmriIdleri: [1, 2, 3] }),
    },
  });

  // 3977 b: stok yetmeyince kutu kendiliğinden açık gelir; kullanıcı kaldırınca uyarı ve düğme çıkar, stok artık seçimi değiştirmez.
  it('stok yetmeyince çok katmanlı kendiliğinden açılır; kaldırınca uyarı ve düğme çıkar, düğme kutuyu işaretler ve odağı alır', async () => {
    kur({ 13: 50 });
    yeniEmirAc();
    const form = await formAc();
    const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    await waitFor(() => expect(kutu.checked).toBe(true));
    expect(within(form).getByText(/Stokta yetmeyen: YM-0013 \(eksik 150\)\. Bu yüzden çok katmanlı açıldı/)).toBeTruthy();
    expect(within(form).queryByText(/stok yetmiyor/)).toBeNull();
    fireEvent.click(kutu);
    expect(kutu.checked).toBe(false);
    const uyari = await within(form).findByText(/1 yarı mamul için stok yetmiyor/);
    expect(within(form).getByText('YM-0013 Örnek mil').closest('li')?.textContent).toBe('YM-0013 Örnek mil· eksik 150');
    fireEvent.click(within(form).getByRole('button', { name: 'Çok katmanlı yap' }));
    expect(kutu.checked).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(kutu));
    expect(uyari.isConnected).toBe(false);
    expect(within(form).getByText('Stokta yetmeyen: YM-0013 (eksik 150).')).toBeTruthy();
  });

  it('3977: kullanıcı kaldırdıktan sonra miktar değişse de kutu kendiliğinden açılmaz', async () => {
    kur({ 13: 50 });
    yeniEmirAc();
    const form = await formAc();
    const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    await waitFor(() => expect(kutu.checked).toBe(true));
    fireEvent.click(kutu);
    const miktar = within(form).getByLabelText('Miktar *');
    fireEvent.focus(miktar);
    fireEvent.change(miktar, { target: { value: '300' } });
    fireEvent.blur(miktar);
    await within(form).findByText(/stok yetmiyor/);
    expect(kutu.checked).toBe(false);
  });

  it('stok yetiyorsa uyarı yoktur; tek katmanlı açılış engellenmez', async () => {
    const istekler = kur({ 13: 500 });
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByRole('checkbox', { name: /Çok katmanlı/ });
    expect(within(form).queryByText(/stok yetmiyor/)).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === KOPYA)).toBe(true));
  });

  it('miktar yazılırken uyarı odak anındaki adetle kalır, alandan çıkınca güncellenir', async () => {
    kur({ 13: 150 });
    yeniEmirAc();
    const form = await formAc();
    const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    await waitFor(() => expect(kutu.checked).toBe(true));
    fireEvent.click(kutu);
    const miktar = within(form).getByLabelText('Miktar *');
    const satir = () => within(form).getByText('YM-0013 Örnek mil').closest('li')?.textContent;
    await within(form).findByText('YM-0013 Örnek mil');
    expect(satir()).toMatch(/eksik 50$/);
    fireEvent.focus(miktar);
    fireEvent.change(miktar, { target: { value: '200' } });
    expect(satir()).toMatch(/eksik 50$/);
    fireEvent.blur(miktar);
    await waitFor(() => expect(satir()).toMatch(/eksik 250$/));
  });

  it('çok katmanlı açılamıyorsa uyarı kalır ama düğme yoktur', async () => {
    kur({ 13: 0 }, onizlemeOrnegi({ engel: 'Kök başına adet tam sayı olmalı.' }));
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByText(/stok yetmiyor/);
    expect(within(form).queryByRole('button', { name: 'Çok katmanlı yap' })).toBeNull();
    // 3977: engelde seçim kendiliğinden açılmaz (panel kapalı kalır).
    const kutu = within(form).getByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    expect(kutu.checked).toBe(false);
    expect(kutu.closest('.tc-rr3-ck')?.hasAttribute('data-kapali')).toBe(true);
  });

  it('üçten fazla eksik "ve N yarı mamul daha" diye kısalır', async () => {
    const d = [...onizlemeOrnegi().dugumler.filter((x) => x.dugum === '0'), ...[21, 22, 23, 24, 25].map((id, i) => dugum(`0.${String(i + 1)}`, 1, id, '1'))];
    const durum = stoklu({});
    const kartlar = [21, 22, 23, 24, 25].map((id) => ({ id: String(id), kayitNo: id, code: `YM-00${String(id)}`, name: `ORN parça ${String(id)}`, type: 'yari' as const, unit: 'adet', cost: null,
      stock: 0, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }));
    sunucuKur(kisi(['rota.emre-kopyala']), {
      durum: { ...durum, items: [...(durum.items ?? []), ...kartlar] },
      yazmalar: {
        [`GET ${ONIZLEME}`]: () => json(200, onizlemeOrnegi({ dugumler: d })),
        'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
      },
    });
    yeniEmirAc();
    const form = await formAc();
    const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
    await waitFor(() => expect(kutu.checked).toBe(true));
    expect(within(form).getByText(/ve 2 daha\. Bu yüzden/)).toBeTruthy();
    fireEvent.click(kutu);
    await within(form).findByText(/5 yarı mamul için stok yetmiyor/);
    expect(within(form).getAllByText(/· eksik/)).toHaveLength(3);
    expect(within(form).getByText('ve 2 yarı mamul daha')).toBeTruthy();
  });
});

// 4309 D2b: "Patlat: Seviye N" seçilince seviyenin altındaki rotalı parçalar stok durumuyla listelenir, "Ayrı emir aç" sorulur (kendiliğinden
// seçilmez, 3977 b); gövde ve özet aynı kümeden.
const STOK_ISLEMI = 'sayfa.stok';
const ucKatDurumu = (stoklar: Record<number, number | null>) => {
  const d = rotaDurumu();
  const kart = (id: number) => ({ id: String(id), kayitNo: id, code: `YM-00${String(id)}`, name: `ORN parça ${String(id)}`, type: 'yari' as const, unit: 'adet', cost: null,
    stock: stoklar[id] ?? null, min: null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true });
  return { ...d, items: [...(d.items ?? []), ...[13, 14, 15, 16, 17].map(kart)] };
};
const SAHIPSIZ = { satirlar: [
  { malzemeId: 14, malzemeKod: null, malzemeAd: null, statuId: 5, kaliteDurumu: 'serbest', miktar: '8', ayrilan: '0', sahipsiz: '8', konumlar: [] },
] };
const STATULER = { statuler: [{ id: 5, malzemeNo: '14', ad: 'ORN Taşlama bekliyor', kaynakAdim: '14-o1', urunKodu: null }] };
const ucKatKur = (islemler: string[], stoklar: Record<number, number | null> = { 13: 1000, 14: 12, 15: 5000, 16: 1000 }) => sunucuKur(kisi(islemler), {
  durum: ucKatDurumu(stoklar),
  yazmalar: {
    [`GET ${ONIZLEME}`]: () => json(200, ucKatOrnegi()),
    'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
    'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
    'GET /stok/sahipsiz-statulu': () => json(200, SAHIPSIZ),
    'GET /stok/statuler': () => json(200, STATULER),
    [`POST ${KOPYA}`]: (g) => json(200, {
      uretimEmriId: 62, isEmriIdleri: [1, 2],
      altEmirler: ((g as { ayriEmirDugumleri?: string[] }).ayriEmirDugumleri ?? []).map((d, i) => ({ uretimEmriId: 70 + i, emirNo: `ORN-UE-${String(70 + i)}`, malzemeNo: 14, dugum: d, adet: 600 })),
    }),
  },
});
const seviyeAc = async (form: HTMLElement, seviye: string) => {
  const kutu = await within(form).findByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement;
  if (!kutu.checked) fireEvent.click(kutu);
  fireEvent.click(within(within(form).getByRole('group', { name: 'Patlatma seviyesi' })).getByRole('button', { name: seviye }));
};
const liste = (form: HTMLElement) => within(form).getByRole('region', { name: 'Seçilen seviyenin altındaki parçalar' });
const ayriKutu = (form: HTMLElement, kod: string) => within(liste(form)).getByRole('checkbox', { name: new RegExp(`^${kod} .* için ayrı emir aç$`) }) as HTMLInputElement;
const satir = (form: HTMLElement, kod: string) => ayriKutu(form, kod).closest('tr')!;

describe('4309 D2b seviyenin altındaki parçalar: ayrı emir sorusu', () => {
  it('Seviye 1: her katmandaki kesilen parça listelenir; kutular boş gelir; stok yetmeyen satır uyarıda ama seçili değil; stoksuz satır "—"', async () => {
    ucKatKur(['rota.emre-kopyala', STOK_ISLEMI]);
    yeniEmirAc();
    const form = await formAc();
    await seviyeAc(form, 'Seviye 1');
    const r = liste(form);
    const kutular = within(r).getAllByRole('checkbox', { name: /için ayrı emir aç$/ }) as HTMLInputElement[];
    expect(kutular.map((k) => k.getAttribute('aria-label'))).toEqual(['YM-0014 (K1.1) için ayrı emir aç', 'YM-0015 (K1.1.1) için ayrı emir aç', 'YM-0017 (K2.1) için ayrı emir aç']);
    expect(kutular.every((k) => !k.checked)).toBe(true);
    const k11 = within(satir(form, 'YM-0014'));
    expect(k11.getByText('Stok yetmiyor')).toBeTruthy();
    expect(k11.getByText('K1 OP 1020 için')).toBeTruthy();
    await waitFor(() => expect(k11.getByText('ORN Taşlama bekliyor')).toBeTruthy());
    expect(within(satir(form, 'YM-0015')).queryByText('Stok yetmiyor')).toBeNull();
    const k21 = satir(form, 'YM-0017');
    expect(within(k21).getAllByText('—')).toHaveLength(2);
    expect(within(k21).queryByText('Stok yetmiyor')).toBeNull();
    expect(within(r).getByText('Ayrı emir seçilmedi.')).toBeTruthy();
    // Ana emir tablosunda yalnız seviyeye kadar olan parçalar kalır.
    expect(within(form).queryByRole('group', { name: 'K1.1 karşılama' })).toBeNull();
    expect(within(form).getByRole('group', { name: 'K1 karşılama' })).toBeTruthy();
  });

  it('seçilen düğümler gövdede ayriEmirDugumleri; özet aynı kümeden; stokta olan seçilince uyarı, Emri oluştur açık; bildirim alt emir sayısıyla', async () => {
    const istekler = ucKatKur(['rota.emre-kopyala', STOK_ISLEMI]);
    yeniEmirAc();
    const form = await formAc();
    await seviyeAc(form, 'Seviye 1');
    await waitFor(() => expect(within(satir(form, 'YM-0014')).getByText('ORN Taşlama bekliyor')).toBeTruthy());
    fireEvent.click(ayriKutu(form, 'YM-0017'));
    fireEvent.click(ayriKutu(form, 'YM-0014'));
    const r = liste(form);
    expect(within(r).getByText('2 parça için ayrı emir açılacak: YM-0014, YM-0017.')).toBeTruthy();
    expect(within(r).getByText('Seçilmeyen 1 parça ana emirde girdi olarak beklenir: YM-0015.')).toBeTruthy();
    expect(within(r).getByText('YM-0014 stokta 12, ara halde 8 var; yine de ayrı emir açılır.')).toBeTruthy();
    const dugme = within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.some((i) => i.yol === KOPYA)).toBe(true));
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ cokKatmanli: true, stoktanDugumler: [], seviye: 1, ayriEmirDugumleri: ['0.1.1', '0.2.1'] });
    expect(await screen.findByText('Ana emir ve 2 alt parça emri açıldı.')).toBeTruthy();
  });

  it('seviye değişince artık kesilmeyen seçim düşer, kalan korunur; Tüm katlarda liste yok ve gövdede seviye yok', async () => {
    const istekler = ucKatKur(['rota.emre-kopyala', STOK_ISLEMI]);
    yeniEmirAc();
    const form = await formAc();
    await seviyeAc(form, 'Seviye 1');
    fireEvent.click(ayriKutu(form, 'YM-0014'));
    fireEvent.click(ayriKutu(form, 'YM-0015'));
    fireEvent.click(within(within(form).getByRole('group', { name: 'Patlatma seviyesi' })).getByRole('button', { name: 'Seviye 2' }));
    expect(ayriKutu(form, 'YM-0015').checked).toBe(true);
    expect(within(liste(form)).queryByRole('checkbox', { name: /^YM-0014 / })).toBeNull();
    fireEvent.click(within(within(form).getByRole('group', { name: 'Patlatma seviyesi' })).getByRole('button', { name: 'Seviye 1' }));
    expect(ayriKutu(form, 'YM-0014').checked).toBe(false);
    expect(ayriKutu(form, 'YM-0015').checked).toBe(true);
    fireEvent.click(within(within(form).getByRole('group', { name: 'Patlatma seviyesi' })).getByRole('button', { name: 'Tüm katlar' }));
    expect(within(form).queryByRole('region', { name: 'Seçilen seviyenin altındaki parçalar' })).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === KOPYA)).toBe(true));
    const govde = istekler.find((i) => i.yol === KOPYA)?.govde;
    expect(govde).toMatchObject({ cokKatmanli: true });
    expect(govde).not.toHaveProperty('seviye');
    expect(govde).not.toHaveProperty('ayriEmirDugumleri');
  });

  it('stok görme yetkisi yoksa stok sütunları "—" ve not; stok sorulmaz; seçim yine gövdeye gider', async () => {
    const istekler = ucKatKur(['rota.emre-kopyala']);
    yeniEmirAc();
    const form = await formAc();
    await seviyeAc(form, 'Seviye 1');
    expect(within(liste(form)).getByText(/Stok görme yetkiniz yok/)).toBeTruthy();
    expect(within(satir(form, 'YM-0014')).getAllByText('—')).toHaveLength(2);
    expect(within(liste(form)).queryByText('Stok yetmiyor')).toBeNull();
    expect(ayriKutu(form, 'YM-0015').disabled).toBe(false);
    fireEvent.click(ayriKutu(form, 'YM-0015'));
    expect(ayriKutu(form, 'YM-0015').checked).toBe(true);
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === KOPYA)).toBe(true));
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ seviye: 1, ayriEmirDugumleri: ['0.1.1.1'] });
    expect(istekler.some((i) => i.yol.startsWith('/stok/'))).toBe(false);
  });

  it('T10: üst parçalar stoktan seçilince seviyenin altında parça kalmaz ("Seviyenin altında parça yok")', async () => {
    ucKatKur(['rota.emre-kopyala', STOK_ISLEMI]);
    yeniEmirAc();
    const form = await formAc();
    await seviyeAc(form, 'Seviye 1');
    fireEvent.click(ayriKutu(form, 'YM-0017'));
    fireEvent.click(within(within(form).getByRole('group', { name: 'K1 karşılama' })).getByRole('button', { name: /Stoktan/ }));
    fireEvent.click(within(within(form).getByRole('group', { name: 'K2 karşılama' })).getByRole('button', { name: /Stoktan/ }));
    expect(within(liste(form)).getByText('Seviyenin altında parça yok.')).toBeTruthy();
    expect(within(liste(form)).queryByRole('checkbox')).toBeNull();
  });
});
