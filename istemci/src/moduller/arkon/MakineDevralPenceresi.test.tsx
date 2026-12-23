import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MakineDoluRedi } from './baglanti.ts';
import { MakineDevralPenceresi, devralMetni } from './MakineDevralPenceresi.tsx';

const RED: MakineDoluRedi = {
  cid: 'c1', ileti: 'Bu makinede başka biri iş başlatmış.', devralEmirId: 12,
  doluOlan: { kullanimId: 7, makine: { id: 3, ad: 'Torna 1' }, emir: { id: 9, emirNo: 'UE-000009' }, kisi: { id: 4, ad: 'Deneme Operatör' }, baslama: '2026-10-13T10:00:00+03:00' },
};

describe('makine devralma sorusu', () => {
  afterEach(cleanup);

  it('kimin hangi işi başlattığını söyler; onay devralır, vazgeç işi başlatmaz', () => {
    const onayla = vi.fn();
    const vazgec = vi.fn();
    render(<MakineDevralPenceresi red={RED} yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Deneme Operatör, Torna 1 makinesinde UE-000009 işini başlattı, önce durdurulmalı.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([0, 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Durdur ve başlat' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([1, 1]);
  });

  it('ARK-5 b: aynı işte başkası çalışıyorsa kimin çalıştığını söyler ve işi durdurmadan devralmayı sorar', () => {
    const onayla = vi.fn();
    render(<MakineDevralPenceresi red={{ tur: 'calisma', cid: 'c2', ileti: 'x', emirId: 9, isEmriId: 3, adlar: ['Deneme Ali'] }} yukleniyor={false} onayla={onayla} vazgec={vi.fn()} />);
    expect(screen.getByText('Bu iş makinede Deneme Ali adına çalışıyor.')).toBeTruthy();
    expect(screen.getByText(/iş durmaz/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Devral' }));
    expect(onayla).toHaveBeenCalledTimes(1);
  });

  it('red yokken hiçbir şey çizilmez; makinesiz işte yer istasyondur', () => {
    render(<MakineDevralPenceresi red={null} yukleniyor={false} onayla={vi.fn()} vazgec={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(devralMetni({ ...RED, doluOlan: { ...RED.doluOlan, makine: null } })).toBe('Deneme Operatör, bu istasyonda UE-000009 işini başlattı, önce durdurulmalı.');
  });

  it('4727: makineyi oturumdaki kişi tutuyorsa pencere başkasıymış gibi yazmaz', () => {
    render(<MakineDevralPenceresi red={RED} benim="4" yukleniyor={false} onayla={vi.fn()} vazgec={vi.fn()} />);
    expect(screen.getByText('Torna 1 makinesinde UE-000009 işini siz başlattınız, önce durdurulmalı.')).toBeTruthy();
    expect(screen.queryByText(/Deneme Operatör/)).toBeNull();
    expect(devralMetni({ ...RED, devralEmirId: 9, doluOlan: { ...RED.doluOlan, makine: null } }, 4)).toBe('Bu istasyonda UE-000009 emrinin öteki adımını siz başlattınız, önce durdurulmalı.');
    expect(devralMetni(RED, 5)).toContain('Deneme Operatör, ');
  });

  it('4851: tezgâhı SmartES işi tutuyorsa tek soru sorulur; durdurmaktan söz edilmez', () => {
    const onayla = vi.fn();
    const vazgec = vi.fn();
    const red: MakineDoluRedi = { ...RED, doluOlan: { ...RED.doluOlan, smartes: { opNo: 20 } } };
    render(<MakineDevralPenceresi red={red} benim="4" yukleniyor={false} onayla={onayla} vazgec={vazgec} />);
    expect(screen.getByText('SmartES bu tezgâhta UE-000009 OP 20 gösteriyor. Şimdi tezgâhta sizin işiniz mi çalışıyor?')).toBeTruthy();
    expect(screen.queryByText(/durdurul/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Durdur ve başlat' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([0, 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Evet, işimi başlat' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([1, 1]);
  });

  it('4727: makineyi aynı emrin öteki adımı tutuyorsa adımı söyler', () => {
    expect(devralMetni({ ...RED, devralEmirId: 9 })).toBe('Deneme Operatör, Torna 1 makinesinde UE-000009 emrinin öteki adımını başlattı, önce durdurulmalı.');
  });
});
