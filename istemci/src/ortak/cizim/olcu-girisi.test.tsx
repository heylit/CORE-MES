import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OLCU_OKUTMASI_GERI, OlcuGirisi, type OlcuGirisiOzellikleri } from './OlcuGirisi.tsx';

const CAP = { min: 19.95, max: 20.05 };
const kur = (ek: Partial<OlcuGirisiOzellikleri> = {}) => {
  const p: OlcuGirisiOzellikleri = { olcu: CAP, engel: () => null, kaydet: vi.fn(), ...ek };
  render(<OlcuGirisi {...p} />);
  return p;
};
const yaz = (v: string) => { fireEvent.change(screen.getByLabelText('Ölçülen değer'), { target: { value: v } }); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); };
// Parmak sorudan sonra yeniden iner: aralık geçmiştir. Çift dokunuş testleri `hemenBas` kullanır.
const bas = (ad: string) => { saat += 500; hemenBas(ad); };
const hemenBas = (ad: string) => fireEvent.click(screen.getByRole('button', { name: ad }));
const dugmeler = () => screen.getAllByRole('button').map((d) => d.textContent);

// Çift basış aralığı ekranda ortaktır; her test bir öncekinin kaydından uzakta başlar.
let saat = 1_000_000;
beforeEach(() => { saat += 10_000; vi.spyOn(performance, 'now').mockImplementation(() => saat); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('OlcuGirisi', () => {
  it('sınır içindeki değer sorulmadan yazılır', () => {
    const p = kur();
    yaz('20,02');
    expect(p.kaydet).toHaveBeenCalledWith({ v: 20.02, ok: true });
  });

  it('yarım değer çağırandan gelir ve ona yazılır; kaydedince boşalır (4870)', () => {
    let durus = '20,0';
    const taslak = { oku: () => durus, yaz: (v: string) => { durus = v; } };
    kur({ taslak });
    const kutu = screen.getByLabelText('Ölçülen değer') as HTMLInputElement;
    expect(kutu.value).toBe('20,0');
    fireEvent.change(kutu, { target: { value: '20,01' } });
    expect(durus).toBe('20,01');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(durus).toBe('');
  });

  it('kutuya düşen okutma geri alınır, önündeki yarım değer durur; kutuda olmayan yazı silinmez (4870)', () => {
    kur();
    const kutu = screen.getByLabelText('Ölçülen değer') as HTMLInputElement;
    const geri = (ham: string) => { fireEvent(kutu, new CustomEvent(OLCU_OKUTMASI_GERI, { detail: ham, bubbles: true })); };
    fireEvent.change(kutu, { target: { value: '20,0RP:4' } });
    geri('RP:4');
    expect(kutu.value).toBe('20,0');
    geri('RP:4');
    expect(kutu.value).toBe('20,0');
  });

  it('virgül kaymışsa üç seçenek çıkar; önerilen değer yazılır', () => {
    const p = kur();
    yaz('2002');
    expect(p.kaydet).not.toHaveBeenCalled();
    expect(dugmeler()).toEqual(['20,02 yaz', 'Yanlış yazdım', 'Doğru, kaydet']);
    bas('20,02 yaz');
    expect(p.kaydet).toHaveBeenCalledExactlyOnceWith({ v: 20.02, ok: true });
  });

  it('öneri yoksa iki seçenek çıkar; doğrulanan değer sınır dışı yazılır', () => {
    const p = kur();
    yaz('20,3');
    expect(p.kaydet).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('20,3 sınır dışında (19,95 – 20,05)');
    expect(dugmeler()).toEqual(['Yanlış yazdım', 'Doğru, kaydet']);
    bas('Doğru, kaydet');
    expect(p.kaydet).toHaveBeenCalledExactlyOnceWith({ v: 20.3, ok: false });
  });

  it('yanlış yazılan kaydedilmez, alan boş ve odaklı döner', () => {
    const p = kur();
    yaz('20,3');
    bas('Yanlış yazdım');
    expect(p.kaydet).not.toHaveBeenCalled();
    const alan = screen.getByLabelText<HTMLInputElement>('Ölçülen değer');
    expect(alan.value).toBe('');
    expect(document.activeElement).toBe(alan);
  });

  it('mastarda Geçmez doğrulanır, yanlış basış kaydedilmez; Geçer sorulmaz', () => {
    const p = kur({ olcu: { min: null, max: null, gauge: true } });
    bas('Geçmez');
    bas('Yanlış bastım');
    expect(p.kaydet).not.toHaveBeenCalled();
    bas('Geçmez');
    bas('Doğru, kaydet');
    expect(p.kaydet).toHaveBeenLastCalledWith({ v: 'Geçmez', ok: false });
    saat += 1000;
    bas('Geçer');
    expect(p.kaydet).toHaveBeenLastCalledWith({ v: 'Geçer', ok: true });
  });

  it('çift basış tek kayıttır', () => {
    const p = kur({ olcu: { min: null, max: null, gauge: true } });
    bas('Geçer');
    saat += 150;
    hemenBas('Geçer');
    expect(p.kaydet).toHaveBeenCalledTimes(1);
  });

  it('Kaydet ve Geçmez üstündeki çift dokunuş açılan soruyu cevaplamaz', () => {
    const p = kur();
    yaz('20,3');
    saat += 150;
    hemenBas('Doğru, kaydet');
    hemenBas('Yanlış yazdım');
    expect(p.kaydet).not.toHaveBeenCalled();
    expect(dugmeler()).toEqual(['Yanlış yazdım', 'Doğru, kaydet']);
    cleanup();
    const m = kur({ olcu: { min: null, max: null, gauge: true } });
    bas('Geçmez');
    saat += 150;
    hemenBas('Doğru, kaydet');
    expect(m.kaydet).not.toHaveBeenCalled();
    bas('Doğru, kaydet');
    expect(m.kaydet).toHaveBeenCalledTimes(1);
  });

  it('"Yanlış bastım" üstündeki çift dokunuş Geçer ya da Geçmez yazmaz', () => {
    const p = kur({ olcu: { min: null, max: null, gauge: true } });
    bas('Geçmez');
    bas('Yanlış bastım');
    saat += 150;
    hemenBas('Geçer');
    expect(p.kaydet).not.toHaveBeenCalled();
    bas('Geçer');
    expect(p.kaydet).toHaveBeenCalledTimes(1);
  });

  it('parça ayrılabiliyorsa düğme bunu söyler: önce ölçüm yazılır, sonra ölçünün metniyle ayırma açılır; öteki yollar ayırmaz', () => {
    const sira: unknown[] = [];
    const parcayiAyir = vi.fn((m: string) => { sira.push(m); });
    kur({ olcu: { ...CAP, nom: 'Ø20' }, parcayiAyir, kaydet: (k) => { sira.push(k); } });
    yaz('2002');
    expect(dugmeler()).toEqual(['20,02 yaz', 'Yanlış yazdım', 'Doğru, parçayı ayır']);
    bas('20,02 yaz');
    saat += 500;
    yaz('20,3');
    bas('Yanlış yazdım');
    expect(parcayiAyir).not.toHaveBeenCalled();
    saat += 500;
    yaz('20,3');
    hemenBas('Doğru, parçayı ayır');
    expect(parcayiAyir).not.toHaveBeenCalled();
    bas('Doğru, parçayı ayır');
    expect(sira).toEqual([{ v: 20.02, ok: true }, { v: 20.3, ok: false }, 'Ø20: 20,3 (19,95 – 20,05)']);
  });

  it('soru ölçünün adını yazar', () => {
    kur({ olcu: { ...CAP, nom: 'Ø20' } });
    yaz('20,3');
    expect(screen.getByRole('alert').textContent).toContain('Ø20: 20,3 sınır dışında');
  });

  it('cihaz saati geri alınınca kayıt sürer', () => {
    const p = kur();
    yaz('20,02');
    vi.spyOn(Date, 'now').mockReturnValue(0);
    saat += 1000;
    yaz('20,01');
    expect(p.kaydet).toHaveBeenCalledTimes(2);
  });

  it('okunmayan yazı nedeniyle söylenir, yazılan silinmez', () => {
    const p = kur();
    yaz('1.234,5');
    expect(screen.getByText(/Binlik ayırıcı/)).toBeTruthy();
    yaz('20abc');
    expect(screen.getByText('Değer sayı olmalı')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Ölçülen değer').value).toBe('20abc');
    expect(p.kaydet).not.toHaveBeenCalled();
  });

  it('ölçü aleti soru açıkken düşerse önerilen değer de yazılmaz', () => {
    let engel: string | null = null;
    const p = kur({ engel: () => engel });
    yaz('2002');
    engel = 'Ölçü aleti seçilmeden ölçüm kaydedilmez.';
    bas('20,02 yaz');
    expect(p.kaydet).not.toHaveBeenCalled();
    expect(screen.getByText(engel)).toBeTruthy();
  });

  it('yanlış yazılan ilk değer çağırana verilir; öneri seçilince önce iz, sonra ölçüm; doğrulanan değer iz bırakmaz (4870)', () => {
    const sira: unknown[] = [];
    const duzeltildi = vi.fn((v: number | string) => { sira.push(['iz', v]); });
    kur({ duzeltildi, kaydet: (k) => { sira.push(['ölçüm', k.v]); } });
    yaz('20,3'); bas('Yanlış yazdım');
    saat += 1000;
    yaz('2002'); bas('20,02 yaz');
    saat += 1000;
    yaz('20,3'); bas('Doğru, kaydet');
    expect(sira).toEqual([['iz', 20.3], ['iz', 2002], ['ölçüm', 20.02], ['ölçüm', 20.3]]);
  });

  it('mastarda yanlış basış da iz bırakır; ölçü aleti yoksa öneri ne iz ne ölçüm yazar (4870)', () => {
    let engel: string | null = null;
    const duzeltildi = vi.fn();
    kur({ olcu: { min: null, max: null, gauge: true }, duzeltildi });
    hemenBas('Geçmez'); bas('Yanlış bastım');
    expect(duzeltildi).toHaveBeenCalledTimes(1);
    cleanup();
    saat += 1000;
    const p = kur({ duzeltildi, engel: () => engel });
    yaz('2002'); engel = 'Ölçü aleti yok'; bas('20,02 yaz');
    expect(duzeltildi).toHaveBeenCalledTimes(1);
    expect(p.kaydet).not.toHaveBeenCalled();
  });

  it('yarım: değer yazılınca ve soru açıkken true, kayıttan ve kaldırılınca false', () => {
    const yarim = vi.fn();
    const { unmount } = render(<OlcuGirisi olcu={CAP} engel={() => null} kaydet={vi.fn()} yarim={yarim} />);
    expect(yarim).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Ölçülen değer'), { target: { value: '99' } });
    expect(yarim).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(yarim).toHaveBeenLastCalledWith(true);
    saat += 10_000;
    fireEvent.click(screen.getByRole('button', { name: 'Yanlış yazdım' }));
    expect(yarim).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText('Ölçülen değer'), { target: { value: '1' } });
    unmount();
    expect(yarim).toHaveBeenLastCalledWith(false);
  });
});
