import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { SiradakiFasonCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { FasonaGonder } from './FasonaGonder.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const FASON = {
  uretimEmriId: 3, emirNo: 'EM-3', isEmriId: 31, opNo: 20, ad: 'Deneme kaplama', firma: 'Deneme Fason',
  gonderilen: 2, donenSaglam: 0, donenHurda: 0, gonderilebilir: 9,
} satisfies NonNullable<SiradakiFasonCevabi['fason']>;
const FASONCU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.fason' as const] };
const ekran = [{ yol: '/', ekran: () => <FasonaGonder uretimEmriId={3} /> }];
const siradaki = (fason: SiradakiFasonCevabi['fason']) => ({ 'GET /adimli-emirler/3/siradaki-fason': () => json(200, { fason } satisfies SiradakiFasonCevabi) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Fasona gönder bölümü', () => {
  it('fason yetkisi olmayan kişide bölüm görünmez ve uç sorulmaz', async () => {
    const istekler = sunucuKur(OKUYUCU, siradaki(FASON));
    ac(ekran, '/');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Fasona gönder' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler/'))).toBe(false);
  });

  it('kalan adet önerilir; gidiş tekrar korumalı komutla gönderilen adetle yazılır', async () => {
    const istekler = sunucuKur(FASONCU, { ...siradaki(FASON), 'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(200, { hareketId: 1 }) });
    ac(ekran, '/');
    const girdi = await screen.findByLabelText<HTMLInputElement>(/Gönderilen adet/);
    expect(girdi.value).toBe('7');
    fireEvent.change(girdi, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fasona gönder' }));
    expect((await screen.findByRole('status')).textContent).toBe('EM-3: 4 adet fasona gönderildi.');
    const gidis = istekler.find((i) => i.yontem === 'POST');
    expect(gidis?.govde).toEqual({ adet: 4 });
    expect(gidis?.kimlik).toBeTruthy();
  });

  it('4000: stoktan taşınamayan adet varsa gönderim yazıldı denir ve uyarı çıkar', async () => {
    sunucuKur(FASONCU, { ...siradaki(FASON), 'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(200, { hareketId: 1, tasinamayan: 7 }) });
    ac(ekran, '/');
    await screen.findByLabelText(/Gönderilen adet/);
    fireEvent.click(screen.getByRole('button', { name: 'Fasona gönder' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^EM-3 fasona gönderildi; 7 adet stoktan taşınamadı/);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('5464: malzemesi eksik gönderim yazıldı denir, eksik malzeme uyarı olarak çıkar', async () => {
    sunucuKur(FASONCU, { ...siradaki(FASON), 'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(200, { hareketId: 1, uyari: 'EM-3 OP 10: 3 adedin malzemesi stokta yok.' }) });
    ac(ekran, '/');
    await screen.findByLabelText(/Gönderilen adet/);
    fireEvent.click(screen.getByRole('button', { name: 'Fasona gönder' }));
    expect((await screen.findByRole('alert')).textContent).toBe('EM-3 OP 10: 3 adedin malzemesi stokta yok.');
    expect(screen.getByRole('status').textContent).toBe('EM-3: 7 adet fasona gönderildi.');
  });

  it('sunucunun reddi iletisiyle gösterilir; sıfır adet gönderilmez', async () => {
    const istekler = sunucuKur(FASONCU, {
      ...siradaki(FASON),
      'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(409, { kod: 'CAKISMA', mesaj: 'Gönderilen adet adıma girenden fazla.' }),
    });
    ac(ekran, '/');
    const girdi = await screen.findByLabelText(/Gönderilen adet/);
    fireEvent.change(girdi, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fasona gönder' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/sıfırdan büyük/);
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.change(girdi, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fasona gönder' }));
    expect(await screen.findByText('Gönderilen adet adıma girenden fazla.')).toBeTruthy();
  });

  it('5057: bir dalın parçası eksikse ret iletisi kalır, kutuya hazır adet yazılır; ikinci basışta o adet yeni kimlikle gider', async () => {
    let ilk = true;
    const istekler = sunucuKur(FASONCU, {
      ...siradaki(FASON),
      'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => {
        if (!ilk) return json(200, { hareketId: 1 });
        ilk = false;
        return json(409, { kod: 'CAKISMA', mesaj: 'Gidiş yazılmadı; 5 adet gönderin.', ayrinti: { hazirAdet: 5 } });
      },
    });
    ac(ekran, '/');
    const girdi = await screen.findByLabelText<HTMLInputElement>(/Gönderilen adet/);
    fireEvent.click(screen.getByRole('button', { name: 'Fasona gönder' }));
    expect(await screen.findByText('Gidiş yazılmadı; 5 adet gönderin.')).toBeTruthy();
    expect(girdi.value).toBe('5');
    const dugme = screen.getByRole<HTMLButtonElement>('button', { name: 'Fasona gönder' });
    fireEvent.click(dugme);
    expect(dugme.disabled, 'çift dokunuşun ikincisi yeni adedi göndermez').toBe(true);
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
    await waitFor(() => { expect(dugme.disabled).toBe(false); }, { timeout: 3000 });
    fireEvent.click(dugme);
    expect((await screen.findByRole('status')).textContent).toBe('EM-3: 5 adet fasona gönderildi.');
    const [a, b] = istekler.filter((i) => i.yontem === 'POST');
    expect([a?.govde, b?.govde]).toEqual([{ adet: 7 }, { adet: 5 }]);
    expect(a?.kimlik).not.toBe(b?.kimlik);
  });

  // 4657: gidiş açılmıyorsa sunucunun yazdığı gerçek neden görünür, form çıkmaz; engel null ya da yoksa (eski sunucu) form çıkar.
  it('4657: engel varsa nedeni yazılır ve gönderim formu çıkmaz', async () => {
    sunucuKur(FASONCU, siradaki({ ...FASON, gonderilen: 0, gonderilebilir: 0, engel: 'OP 20 fason; önceki adımda (OP 10) sayılmış sağlam parça yok.' }));
    ac(ekran, '/');
    expect(await screen.findByText('OP 20 fason; önceki adımda (OP 10) sayılmış sağlam parça yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fasona gönder' })).toBeNull();
  });
  it('4657: engel null iken form çıkar', async () => {
    sunucuKur(FASONCU, siradaki({ ...FASON, engel: null }));
    ac(ekran, '/');
    expect(await screen.findByLabelText(/Gönderilen adet/)).toBeTruthy();
  });

  it('sıradaki adım fason değilse gönderim formu çıkmaz', async () => {
    sunucuKur(FASONCU, siradaki(null));
    ac(ekran, '/');
    expect(await screen.findByText('Bu emrin sıradaki adımı fason değil.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fasona gönder' })).toBeNull();
  });
});

describe('4668 D3: firma bekleyen adım', () => {
  it('engelin altında Müşteri ve Tedarikçi bağlantısı; başka engelde yok', async () => {
    const metin = "OP 20 fason. Bu adımın firması yok. SP-1 tedarikçisi 'ORN Tedarik' kayıtlı firma değil. Firmayı emrin adımından ya da siparişten seçin.";
    sunucuKur(FASONCU, siradaki({ ...FASON, firmaBekleniyor: true, engel: metin }));
    ac(ekran, '/');
    expect(await screen.findByText(metin)).toBeTruthy();
    expect(screen.getByRole('link', { name: "Firmayı Müşteri ve Tedarikçi'de açın" }).getAttribute('href')).toBe('/musteri-tedarikci?tur=tedarikci');
    cleanup();
    sunucuKur(FASONCU, siradaki({ ...FASON, engel: 'OP 20 fason; önceki adım (OP 10) henüz başlamadı.' }));
    ac(ekran, '/');
    expect(await screen.findByText('OP 20 fason; önceki adım (OP 10) henüz başlamadı.')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
