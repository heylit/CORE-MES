import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { YeniRotaCevabi } from '#paylasilan/sozlesme/rota.ts';
import { emirSayfasiAc, json, ornekDurum, sunucuKur, YONETICI } from '../test-ortak.tsx';

// 5693: "Rotayı güncelle" çok katmanlı emirde parçaları gösterip onay ister; tek katmanlıda bugünkü gibi tek tıktır. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YETKILI: typeof YONETICI = { ...YONETICI, islemler: [...YONETICI.islemler, 'rota.emre-kopyala'] };
const YENI = '/rota/emirler/61/yeni-rota', UYGULA = '/rota/emirler/61/yururlukteki-rotayi-uygula';
const parca = (malzemeId: number, kod: string, ek: Partial<YeniRotaCevabi['parcalar'][number]> = {}): YeniRotaCevabi['parcalar'][number] =>
  ({ malzemeId, kod, ad: 'Deneme parça', eskiHarf: 'A', yeniHarf: 'B', degisim: 'degisti', yer: null, serbestStok: null, ...ek });
const uygun: YeniRotaCevabi = {
  cokKatmanli: true, hal: 'uygulanabilir', neden: null, surum: 4, ozet: 'ozet-1', ezilen: [],
  parcalar: [parca(1, 'ORN-1'), parca(2, 'ORN-2', { eskiHarf: null, degisim: 'yeni', serbestStok: 7 }), parca(3, 'ORN-3', { yeniHarf: null, degisim: 'cikacak' })],
};
const MALZEME = 'Malzeme ihtiyacı değişti.';
const NEDEN = 'OP 1010 başladığı için rota uygulanmaz.';
const revizyon = (id: string, no: string, status: 'onayli' | 'yururlukte') => ({ id, itemId: '11', no, status, surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } });
const IS = { anahtar: 'UE-0001|10', dondurulmus: false, sabit: false };
type Planli = 'makine' | 'kisi' | 'yok' | 'okunamadi';
const durum = (status: 'taslak' | 'serbest', planli: Planli) => () => {
  const d = ornekDurum();
  const planCanli = { planSurumu: 3, sonCanliyaAlma: null, planlanacak: [], kuyruklar: [{ makineId: 51, isler: planli === 'makine' ? [IS] : [] }], kisiKuyruklari: [{ kisiId: 7, isler: planli === 'kisi' ? [IS] : [] }] };
  return json(200, { ...d, ...(planli === 'okunamadi' ? {} : { planCanli }), routeRevs: [revizyon('90', 'A', 'onayli'), revizyon('91', 'B', 'yururlukte')], emirler: d.emirler && { ...d.emirler, orders: d.emirler.orders.map((o) => ({ ...o, status, rev: '90' })) } });
};
const ac = async (yeni: () => Response, uygula: () => Response = () => json(200, { degisenler: ['ORN-1 OP 1010 birim süre 2 → 3 dk'], kaynakRevizyon: { id: 1, harf: 'B' } }), status: 'taslak' | 'serbest' = 'serbest', kisi = YETKILI, planli: Planli = 'makine') => {
  const istekler = sunucuKur(kisi, { durum: durum(status, planli), yazmalar: { [`GET ${YENI}`]: yeni, [`POST ${UYGULA}`]: uygula } });
  emirSayfasiAc(61);
  await screen.findByRole('region', { name: 'Emir sayfası' });
  return istekler;
};
const pencereAc = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Rotayı güncelle' }));
  return screen.findByRole('dialog', { name: 'UE-0001 rotası güncellensin mi?' });
};

describe('5693 çok katmanlı emirde rotayı güncelle', () => {
  it('pencere parçaları gösterir; onaylanınca görülen sürüm ve özet gider, değişenler listelenir, planda ise planı yeniden kurun der', async () => {
    const istekler = await ac(() => json(200, uygun));
    expect((await screen.findByText(/3 parçanın rotası yürürlüktekinden farklı/)).textContent).toContain('ORN-1, ORN-2, ORN-3');
    const p = await pencereAc();
    expect(istekler.some((i) => i.yol === UYGULA)).toBe(false);
    const metin = p.textContent ?? '';
    for (const x of ['Rev A → Rev B', 'Değişir', 'Girer', 'Çıkar', 'Stokta 7 serbest var, yine de üretilir']) expect(metin).toContain(x);
    fireEvent.click(within(p).getByRole('button', { name: 'Rotayı güncelle' }));
    const s = await screen.findByRole('dialog', { name: 'UE-0001 rotası güncellendi' });
    expect(istekler.find((i) => i.yol === UYGULA)?.govde).toEqual({ surum: 4, ozet: 'ozet-1' });
    expect(within(s).getByText('ORN-1 OP 1010 birim süre 2 → 3 dk')).toBeTruthy();
    expect(within(s).getByText('Emir planda. Planı yeniden kurun.')).toBeTruthy();
  });

  it('planda işi olmayan emirde plan notu yok, yalnız kişi işi varsa var, plan okunamadıysa bilinmediği yazar; malzeme uyarısı listede değil üstte kutudadır', async () => {
    const sonuc = () => json(200, { degisenler: ['ORN-9 ihtiyacı 1 → 2'], uyari: MALZEME, kaynakRevizyon: { id: 1, harf: 'B' } });
    const uygula = async (planli: Planli) => {
      await ac(() => json(200, uygun), sonuc, 'serbest', YETKILI, planli);
      fireEvent.click(within(await pencereAc()).getByRole('button', { name: 'Rotayı güncelle' }));
      return screen.findByRole('dialog', { name: 'UE-0001 rotası güncellendi' });
    };
    const s = await uygula('yok');
    expect(within(s).queryByText(/planı yeniden kurun/i)).toBeNull();
    expect(within(s).getByText(MALZEME).closest('ul')).toBeNull();
    expect(within(s).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN-9 ihtiyacı 1 → 2']);
    cleanup();
    expect(within(await uygula('kisi')).getByText('Emir planda. Planı yeniden kurun.')).toBeTruthy();
    cleanup();
    expect(within(await uygula('okunamadi')).getByText('Plan bu değişikliği bilmiyor; emir plandaysa planı yeniden kurun.')).toBeTruthy();
  });

  it('şerit ilk üç parçayı yazar, kalanını sayar', async () => {
    await ac(() => json(200, { ...uygun, parcalar: [1, 2, 3, 4, 5].map((n) => parca(n, `ORN-${String(n)}`)) }));
    expect((await screen.findByText(/5 parçanın rotası/)).textContent).toContain('ORN-1, ORN-2, ORN-3 ve 2 parça daha.');
  });

  it('yeri değişen parça pencerede söylenir, şeritte rotası değişmiş sayılmaz', async () => {
    await ac(() => json(200, { ...uygun, parcalar: [parca(1, 'ORN-1', { yer: 'cikar' }), parca(4, 'ORN-4', { yeniHarf: 'A', degisim: 'yeri', yer: 'tasinir' }), parca(5, 'ORN-5', { yeniHarf: 'A', degisim: 'yeri', yer: 'girer' })] }));
    expect((await screen.findByText(/1 parçanın rotası/)).textContent).not.toContain('ORN-4');
    const p = await pencereAc(), satir = (k: string) => within(p).getByText(k).closest('tr')?.textContent ?? '';
    for (const x of ['Rev A → Rev B', 'Değişir', 'Bir yerden çıkar']) expect(satir('ORN-1')).toContain(x);
    for (const x of ['Rev A', 'Aynı rota', 'Montajdaki yeri değişir']) expect(satir('ORN-4')).toContain(x);
    expect(satir('ORN-4')).not.toContain('→');
    expect(satir('ORN-5')).toContain('Bir yere daha girer');
  });

  it('elle verilen değer rotadakiyle değişecekse onaydan önce tek tek yazar; yoksa hepsi kalır der', async () => {
    await ac(() => json(200, { ...uygun, ezilen: ['ORN-1 OP 1010: süre 9 dk → 5 dk'] }));
    const p = await pencereAc();
    expect(within(within(p).getByRole('list', { name: 'Rotadakiyle değişecek elle verilen değerler' })).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN-1 OP 1010: süre 9 dk → 5 dk']);
    expect(p.textContent).toContain('Elle değiştirilen öteki tezgâh ve süreler kalır.');
    cleanup();
    await ac(() => json(200, uygun));
    const q = await pencereAc();
    expect(within(q).queryByRole('list', { name: 'Rotadakiyle değişecek elle verilen değerler' })).toBeNull();
    expect(q.textContent).toContain('Elle değiştirilen tezgâh ve süreler kalır.');
  });

  it('taslak emirde plan notu yok', async () => {
    await ac(() => json(200, uygun), undefined, 'taslak');
    fireEvent.click(within(await pencereAc()).getByRole('button', { name: 'Rotayı güncelle' }));
    const s = await screen.findByRole('dialog', { name: 'UE-0001 rotası güncellendi' });
    expect(within(s).queryByText(/Planı yeniden kurun/)).toBeNull();
  });

  it('uygulanamıyorsa neden şerittedir ve düğme kapalıdır', async () => {
    await ac(() => json(200, { ...uygun, hal: 'engelli', neden: NEDEN, ozet: null }));
    expect((await screen.findByText(new RegExp(NEDEN))).textContent).toContain('ORN-1');
    expect((screen.getByRole('button', { name: 'Rotayı güncelle' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sunucu reddederse neden pencerede kalır, okuma yenilenir ve düğme kapanır', async () => {
    let okunan = 0;
    await ac(() => { okunan += 1; return json(200, okunan === 1 ? uygun : { ...uygun, hal: 'engelli', neden: NEDEN, ozet: null }); }, () => json(409, { kod: 'CAKISMA', mesaj: NEDEN }));
    const p = await pencereAc();
    fireEvent.click(within(p).getByRole('button', { name: 'Rotayı güncelle' }));
    expect((await within(p).findByRole('alert')).textContent).toContain(`Emir değişmedi: ${NEDEN}`);
    await waitFor(() => { expect(okunan).toBeGreaterThan(1); });
    await waitFor(() => { expect((within(p).getByRole('button', { name: 'Rotayı güncelle' }) as HTMLButtonElement).disabled).toBe(true); });
    expect((p.textContent ?? '').split(NEDEN)).toHaveLength(2);
    expect([...document.querySelectorAll('.tc-bildirim')].map((x) => x.textContent)).toEqual([]);
  });

  it('güncelse şerit yok; yetkisi olmayan kişide sorulmaz', async () => {
    const guncel = await ac(() => json(200, { ...uygun, hal: 'guncel', parcalar: [], ozet: null }));
    await waitFor(() => { expect(guncel.some((i) => i.yol === YENI)).toBe(true); });
    expect(screen.queryByRole('button', { name: 'Rotayı güncelle' })).toBeNull();
    cleanup();
    const istekler = await ac(() => json(200, uygun), undefined, 'serbest', YONETICI);
    await screen.findByText(/Bu emir Rota A ile açıldı; yürürlükte Rota B var/);
    expect(istekler.some((i) => i.yol === YENI)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Rotayı güncelle' })).toBeNull();
  });

  it('tek katmanlı emirde pencere yok: bugünkü şerit, tek tık, gövdesiz istek', async () => {
    const istekler = await ac(() => json(200, { cokKatmanli: false, hal: 'guncel', neden: null, parcalar: [], ezilen: [], surum: null, ozet: null }));
    await screen.findByText(/Bu emir Rota A ile açıldı; yürürlükte Rota B var/);
    fireEvent.click(await screen.findByRole('button', { name: 'Rotayı güncelle' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === UYGULA)?.govde).toEqual({}); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('ORN-1 OP 1010 birim süre 2 → 3 dk')).toBeTruthy();
  });

  it('okunamazsa onaysız uygulanmaz: "Yeniden dene" çıkar', async () => {
    let okunan = 0;
    await ac(() => { okunan += 1; return okunan === 1 ? json(500, { kod: 'SUNUCU', mesaj: 'Olmadı.' }) : json(200, uygun); });
    const dene = await screen.findByRole('button', { name: 'Yeniden dene' });
    expect(screen.queryByRole('button', { name: 'Rotayı güncelle' })).toBeNull();
    fireEvent.click(dene);
    await screen.findByText(/3 parçanın rotası yürürlüktekinden farklı/);
  });
});
