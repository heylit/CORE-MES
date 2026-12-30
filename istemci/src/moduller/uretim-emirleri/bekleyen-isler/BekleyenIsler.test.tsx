import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { BekleyenIs, BekleyenIslerCevabi } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { IsAcmaYuvalari } from '../is-acma/ortak.tsx';
import { isAcmaCevabiYap } from '../is-acma/test-ortak.ts';
import { ac, filtrePaneli, json, OKUYUCU, sunucuKur, YAZAR } from '../test-ortak.tsx';
import { UretimEmirleri } from '../UretimEmirleri.tsx';
import { bekleyenIsYap, telafiIsiYap } from './test-ortak.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YUVALAR: IsAcmaYuvalari = {
  reworkOnayla: ({ is, kapat }) => <button type="button" onClick={kapat}>{`Onay ${is.emir.emirNo}`}</button>,
  reworkDoldur: ({ emirId, isEmriId, kapat }) => <button type="button" onClick={kapat}>{`Doldur ${String(emirId)}/${String(isEmriId)}`}</button>,
};
const sayfa = (isAcma: IsAcmaYuvalari) => () => (
  <UretimEmirleri emirAcma={{ acabilir: false, ustDugmeler: null, sar: (icerik) => icerik, yeniEmir: () => null, isAcma }} />
);
// Sunucu işi olan emirlerin liste satırını da verir; bitmiş emir açık listede olmadığı hâlde burada görünür.
const cevap = (isler: BekleyenIs[]) => ({ isler, emirler: isler.map(({ emir: e }) => ({
  id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: e.adet, durum: e.bitti ? 'bitti' : 'basladi', istasyon: null, acan: { id: 7, ad: 'ORN Planlamaci' },
  acilma: '2030-01-01T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
})) }) satisfies BekleyenIslerCevabi;
function kur(isler: BekleyenIs[], { kisi = YAZAR, isAcma = YUVALAR, adres = '/uretim-emirleri?gorunum=bekleyen', uclar = {} }: {
  kisi?: Kullanici; isAcma?: IsAcmaYuvalari; adres?: string; uclar?: Parameters<typeof sunucuKur>[1];
} = {}) {
  const istekler = sunucuKur(kisi, {
    'GET /uretim-emirleri': () => json(200, { emirler: [] }), 'GET /adimli-emirler/bekleyen-isler': () => json(200, cevap(isler)), ...uclar,
  });
  ac([{ yol: '/uretim-emirleri', ekran: sayfa(isAcma) }], adres);
  return istekler;
}
const tablo = () => screen.findByRole('table', { name: 'Üretim emirleri' });
const satir = async (emirNo: string) => within((await screen.findByRole('link', { name: emirNo })).closest('tr')!);
const doldur = bekleyenIsYap({ tur: 'doldur', emir: { ...bekleyenIsYap().emir, id: 3, emirNo: 'ORN-3' }, rework: { ...bekleyenIsYap().rework!, hataliKaydiId: 6, oneri: null } });

describe('5453 bekleyen işler', () => {
  it('Filtre > Bekleyen işi olan yalnız o emirleri gösterir, iş sayısını yazar; sıra sunucununkidir, geciken ve müşterisi bekleyen işaretlidir', async () => {
    kur([bekleyenIsYap({ gecikti: true, musteriTermini: '2030-02-01' }), telafiIsiYap(), doldur]);
    await tablo();
    expect(screen.getByRole('status').textContent).toBe('3 bekleyen işi olan emir');
    expect(within(filtrePaneli()).getByRole('button', { name: 'Bekleyen işi olan 3' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(await tablo()).getAllByRole('link').map((a) => a.textContent)).toEqual(['ORN-1', 'ORN-2', 'ORN-3']);
    expect(within(await tablo()).getAllByRole('columnheader').map((h) => h.textContent).filter((h) => h !== '').at(3), 'düğmeler kaydırmadan görünür').toMatch(/^Bekleyen iş/);
    const ilk = await satir('ORN-1');
    for (const yazi of ['Rework önerisi', 'Ölçü dışı', 'OP 10 Tornalama, öneri: Çapı düşür', 'Gecikti', 'Müşteri termini 01.02.2030']) expect(ilk.getByText(yazi)).toBeTruthy();
    expect((await satir('ORN-2')).getByText('Hurda 3, red 1, telafi edilen 1')).toBeTruthy();
  });

  it('öneri onay penceresini, boş adım doldurma penceresini açar', async () => {
    kur([bekleyenIsYap(), doldur]);
    fireEvent.click((await satir('ORN-1')).getByRole('button', { name: 'İncele ve onayla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Onay ORN-1' }));
    fireEvent.click((await satir('ORN-3')).getByRole('button', { name: 'Adımı doldur' }));
    expect(await screen.findByRole('button', { name: 'Doldur 9/91' })).toBeTruthy();
  });

  it('"Telafi aç" iş açma penceresini o emirle açar', async () => {
    kur([telafiIsiYap()], { uclar: { 'GET /adimli-emirler/2/is-acma': () => json(200, isAcmaCevabiYap({ emir: { id: 2, emirNo: 'ORN-2' } })) } });
    fireEvent.click((await satir('ORN-2')).getByRole('button', { name: 'Telafi aç' }));
    const p = await screen.findByRole('dialog', { name: 'Telafi emri aç' });
    expect((await within(p).findByRole('button', { name: 'Üretim emri' })).textContent).toContain('ORN-2');
  });

  it('"Gerekmiyor" nedensiz gönderilmez; nedeniyle görülen adetle gider', async () => {
    const istekler = kur([telafiIsiYap()], { uclar: { 'POST /adimli-emirler/2/telafi-gerekmiyor': () => json(200, { kaldi: 0 }) } });
    fireEvent.click((await satir('ORN-2')).getByRole('button', { name: 'Gerekmiyor' }));
    const p = await screen.findByRole('dialog', { name: 'ORN-2: telafi gerekmiyor' });
    fireEvent.click(within(p).getByRole('button', { name: 'Listeden kaldır' }));
    expect((await within(p).findByRole('alert')).textContent).toBe('Nedenini yazın.');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.change(within(p).getByLabelText(/^Nedeni/), { target: { value: 'Stoktan verildi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Listeden kaldır' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ adet: 3, neden: 'Stoktan verildi' });
  });

  it('"Gerekmiyor" reddedilince pencere iletiyle açık kalır, arkadaki liste yenilenir', async () => {
    const mesaj = 'Eksik adet bu sırada değişti; pencereyi kapatıp yeniden bakın.';
    const istekler = kur([telafiIsiYap()], { uclar: { 'POST /adimli-emirler/2/telafi-gerekmiyor': () => json(409, { kod: 'CAKISMA', mesaj }) } });
    fireEvent.click((await satir('ORN-2')).getByRole('button', { name: 'Gerekmiyor' }));
    const p = await screen.findByRole('dialog', { name: 'ORN-2: telafi gerekmiyor' });
    const okuma = () => istekler.filter((i) => i.yontem === 'GET' && i.yol.includes('bekleyen-isler')).length;
    const once = okuma();
    fireEvent.change(within(p).getByLabelText(/^Nedeni/), { target: { value: 'Stoktan verildi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Listeden kaldır' }));
    expect(await within(p).findByText(mesaj)).toBeTruthy();
    await waitFor(() => { expect(okuma()).toBeGreaterThan(once); });
  });

  it('boş ve okunamayan liste ne olduğunu söyler', async () => {
    kur([]);
    expect(await screen.findByText('Bekleyen iş yok')).toBeTruthy();
    cleanup();
    kur([], { uclar: { 'GET /adimli-emirler/bekleyen-isler': () => json(500, { kod: 'SUNUCU', mesaj: 'Liste okunamadı.' }) } });
    expect(await screen.findByRole('button', { name: /Yeniden dene|Yenile/ })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Üretim emirleri' })).toBeNull();
  });

  it('açık listede "Bekleyen iş n" düğmesi bekleyenlere süzer, iş kısa yazar, ayrıntısı ipucundadır', async () => {
    const acik = cevap([bekleyenIsYap()]).emirler;
    kur([bekleyenIsYap(), telafiIsiYap()], { adres: '/uretim-emirleri', uclar: { 'GET /uretim-emirleri': () => json(200, { emirler: acik }) } });
    const ilk = await satir('ORN-1');
    expect((await ilk.findByText('Rework önerisi')).closest('.tc-emir-bekleyen-is')?.getAttribute('title')).toContain('Ölçü dışı');
    expect(ilk.queryByText('Ölçü dışı')).toBeNull();
    expect(ilk.getByRole('button', { name: 'İncele ve onayla' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bekleyen iş 2' }));
    expect((await satir('ORN-2')).getByText('Hurda 3, red 1, telafi edilen 1')).toBeTruthy();
  });

  it('yapacak işi olmayan süzgeci görmez, adresten de açılmaz; Reçete ve Rota yetkisi olmayan nedenini okur', async () => {
    const istekler = kur([bekleyenIsYap()], { kisi: OKUYUCU });
    expect(await screen.findByText('Açık emir yok')).toBeTruthy();
    expect(within(filtrePaneli()).queryByRole('button', { name: /Bekleyen işi olan/ })).toBeNull();
    expect(istekler.some((i) => i.yol.includes('bekleyen-isler'))).toBe(false);
    cleanup();
    kur([bekleyenIsYap()], { isAcma: {} });
    expect((await satir('ORN-1')).getByText('Reçete ve Rota yetkisi gerekir')).toBeTruthy();
  });
});
