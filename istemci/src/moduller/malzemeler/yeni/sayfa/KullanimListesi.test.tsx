import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, test } from 'vitest';
import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { kullanimHatasi } from '../veri.ts';
import { KullanimListesi } from './KullanimListesi.tsx';

// 4359: silinemeyen kartın kullanıldığı yerler penceredeki listede.
const AYRINTI: KartKullanimAyrintisi = {
  kullanim: [
    { tur: 'rota', adet: 4, yetkisiz: false, ornekler: [{ etiket: 'ORN-R-1', yol: '/rota/ORN-R-1' }, { etiket: 'ORN-R-2', yol: null }] },
    { tur: 'üretim emri', adet: 2, yetkisiz: true, ornekler: [] },
  ],
  diger: { adet: 3, moduller: ['Finans', 'Kalite merkezi'] },
};

describe('4359 KullanimListesi', () => {
  test('tür, sayı, örnek; yolu olan örnek bağlantı, fazlası +N; yetkisiz yalnız sayı; diğer kayıtlar modülleriyle', () => {
    render(<MemoryRouter><KullanimListesi kullanim={AYRINTI} /></MemoryRouter>);
    const liste = screen.getByRole('list', { name: 'Kullanıldığı yerler' });
    const [rota, emir, diger] = within(liste).getAllByRole('listitem');
    expect(rota!.textContent).toContain('4 rota');
    expect(within(rota!).getByRole('link', { name: 'ORN-R-1' }).getAttribute('href')).toBe('/rota/ORN-R-1');
    expect(within(rota!).queryByRole('link', { name: 'ORN-R-2' })).toBeNull();
    expect(rota!.textContent).toContain('ORN-R-2');
    expect(rota!.textContent).toContain('+2');
    expect(emir!.textContent).toBe('2 üretim emri (yetkiniz dışında)');
    expect(within(emir!).queryByRole('link')).toBeNull();
    expect(diger!.textContent).toBe('3 diğer kayıt (Finans, Kalite merkezi)');
  });

  test('sayısı bilinmeyen diğer kayıtlar', () => {
    render(<MemoryRouter><KullanimListesi kullanim={{ kullanim: [], diger: { adet: null, moduller: [] } }} /></MemoryRouter>);
    expect(screen.getByRole('listitem').textContent).toBe('Diğer kayıtlar');
  });

  test('ret ayrıntısı yalnız BAGIMLI_KAYIT ve doğru biçimde okunur', () => {
    expect(kullanimHatasi(new ApiHatasi(409, { kod: 'BAGIMLI_KAYIT', mesaj: 'x', ayrinti: AYRINTI }))).toEqual(AYRINTI);
    expect(kullanimHatasi(new ApiHatasi(409, { kod: 'BAGIMLI_KAYIT', mesaj: 'x' }))).toBeNull();
    expect(kullanimHatasi(new ApiHatasi(409, { kod: 'BAGIMLI_KAYIT', mesaj: 'x', ayrinti: { kullanim: [{ tur: 'rota' }], diger: null } }))).toBeNull();
    expect(kullanimHatasi(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x', ayrinti: AYRINTI }))).toBeNull();
    expect(kullanimHatasi(new Error('x'))).toBeNull();
  });
});
