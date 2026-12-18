import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { HaritaOzetiCevabi, LogoAmbarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, MUDUR, acEkran, json, sunucuKur } from './test-ortak.tsx';
import { Ayarlar } from './Ayarlar.tsx';
import { LogoAmbarlari } from './LogoAmbarlari.tsx';

// 4604 (S1 A): bölümün deposu arkada kendiliğinden açılır; "Depo yap / Depodan çıkar / Bütün bölümleri depo yap" yoktur. Bölümün Logo
// ambarı Bağlantılar > Logo'daki tabloda yazılır; boş ambar ANA ambarını kullanır, stoklu bölümde sunucunun uyarısı bildirilir.
const ozet = (depoKod: string | null, deposuzYer: number): HaritaOzetiCevabi => ({
  bolum: 1, goz: 6, alan: 1, eslenmemis: 0, deposuzYer, bagsizKonumlar: [],
  bolumler: [{ salonId: 1, kod: 'ANA', gozSayisi: 6, depoKod: 'ANA' }, { salonId: 2, kod: 'DENEME-AT1', gozSayisi: 4, depoKod }],
});
const depolar = [{ id: 1, kod: 'ANA', ad: 'Ana depo', logoAmbarNo: 0 }, { id: 2, kod: 'DENEMEAT1', ad: 'DENEME-AT1', logoAmbarNo: null }];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('stok Ayarlar: harita eşlemesi (4604)', () => {
  it('bölüm listesinde depo yapma düğmeleri yok; deposu henüz açılmamış bölüm "Açılıyor" görünür, yeri eksik sayılır', async () => {
    sunucuKur(MUDUR, { 'GET /stok/harita-ozeti': () => json(200, ozet(null, 4)), 'GET /stok/raf-kodlama': () => json(200, { kodlama: 'bolme-kat-goz', gecis: null }) });
    acEkran(<Ayarlar />);
    expect(await screen.findByText('Açılıyor')).toBeTruthy();
    expect(screen.getByText(/Haritada stok konumu olmayan 4 yer var/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Depo yap|Depodan çıkar|Bütün bölümleri depo yap/ })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Depolar' })).toBeNull();
  });
});

describe('Bölüm Logo ambarları (4604)', () => {
  it('ambar yazılır; boş bırakılan ANA ambarına döner; kayıtlı değerle aynıyken Kaydet kapalı', async () => {
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/depolar': () => json(200, { depolar }),
      'POST /stok/depolar/2/logo-ambar': () => json(200, { depolar: [depolar[0]!, { ...depolar[1]!, logoAmbarNo: 4 }], uyari: null } satisfies LogoAmbarCevabi),
    });
    acEkran(<LogoAmbarlari />);
    expect(await screen.findByText(/Ambar atanmamış bölüm ANA ambarını kullanır/)).toBeTruthy();
    const girdi = await screen.findByRole('textbox', { name: 'DENEMEAT1 Logo ambar no' });
    const kaydet = () => screen.getAllByRole('button', { name: 'Kaydet' })[1]!;
    expect((kaydet() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(girdi, { target: { value: '4' } });
    fireEvent.click(kaydet());
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/depolar/2/logo-ambar')?.govde).toEqual({ ambarNo: 4 }));
    expect(await screen.findByText('Logo ambarı kaydedildi.')).toBeTruthy();
  });

  it('stoklu bölümde sunucunun uyarısı bildirilir; geçersiz sayıda (eksi, ondalık) Kaydet kapalı; boş bırakılan null gider', async () => {
    const uyari = "DENEMEAT1 bölümünde 3 stok satırı var; Logo'da eski ambardan yeni ambara transfer fişini elle yapın.";
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/depolar': () => json(200, { depolar }),
      'POST /stok/depolar/1/logo-ambar': () => json(200, { depolar, uyari } satisfies LogoAmbarCevabi),
    });
    acEkran(<LogoAmbarlari />);
    const girdi = await screen.findByRole('textbox', { name: 'ANA Logo ambar no' });
    const kaydet = () => screen.getAllByRole('button', { name: 'Kaydet' })[0]! as HTMLButtonElement;
    fireEvent.change(girdi, { target: { value: '-1' } });
    expect(kaydet().disabled).toBe(true);
    fireEvent.change(girdi, { target: { value: '1.5' } });
    expect(kaydet().disabled).toBe(true);
    fireEvent.change(girdi, { target: { value: '' } });
    fireEvent.click(kaydet());
    expect(await screen.findByText(uyari)).toBeTruthy();
    // Boş bırakılan ambar 0 değil null gider: bölüm ANA ambarına döner.
    expect(istekler.find((i) => i.yol === '/stok/depolar/1/logo-ambar')?.govde).toEqual({ ambarNo: null });
  });

  it('stok.harita-yaz olmayan ambarı yalnız okur', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/depolar': () => json(200, { depolar }) });
    acEkran(<LogoAmbarlari />);
    expect(await screen.findByText('ANA ambarı')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /Logo ambar no/ })).toBeNull();
  });
});
