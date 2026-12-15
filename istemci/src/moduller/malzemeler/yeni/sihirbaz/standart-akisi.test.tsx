import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { YAZAN, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const adim = (ad: RegExp) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: ad })); };
const dugme = (bas: string) => screen.getAllByRole('button').find((b) => b.textContent?.trim().startsWith(bas))!;
const secili = (ad: string) => within(screen.getByRole('radiogroup', { name: ad })).queryAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true')?.textContent ?? null;
// 4356: kartın standardı (ASTM / EN) kendiliğinden seçilen kimyasal ve mekanik standardı belirler; yeni kart ASTM ile açılır.
const standartSec = (x: 'ASTM' | 'EN') => { fireEvent.click(within(screen.getByRole('group', { name: 'Bu kartta durum ve işlem adlarının standardı' })).getByRole('button', { name: x })); };
const ozet = async () => {
  adim(/Kondisyon, üretim, yüzey/);
  await screen.findByRole('heading', { name: 'Standartlar', level: 4 });
  return { kim: secili('Kimyasal kompozisyon'), mek: secili('Mekanik dayanım') };
};

describe('3436 boş yeni kartta standartlar', () => {
  test('sınıf, kalite ve form seçilince iki standart dolar; form değişince kendiliğinden seçilen mekanik standart değişir', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('EN');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Alüminyum \(dövme \/ hadde\)/ }));
    fireEvent.click(dugme('EN AW-6082'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Yuvarlak çubuk'));
    expect(await ozet()).toEqual({ kim: 'EN 573-3', mek: 'EN 755-2' });
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Levha / sac'));
    expect(await ozet()).toEqual({ kim: 'EN 573-3', mek: 'EN 485-2' });
  });

  test('kalite değişince kendiliğinden seçilen standart kalitenin kendi standardına geçer (listenin ilki olmasa da)', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('EN');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Islah, otomat/ }));
    fireEvent.click(dugme('C45'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Yuvarlak çubuk'));
    expect((await ozet()).kim).toBe('EN ISO 683-1');
    adim(/Kalite ve standart/);
    fireEvent.click(dugme('42CrMo4'));
    expect(await ozet()).toEqual({ kim: 'EN ISO 683-2', mek: 'EN ISO 683-2' });
  });

  test('4356: ASTM seçili kartta standartlar ASTM tarafından gelir; seçim kaldırılınca boş kalır, EN\'e geçince EN gelir', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('ASTM');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Islah, otomat/ }));
    fireEvent.click(dugme('42CrMo4'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Yuvarlak çubuk'));
    const once = await ozet();
    expect(once.kim).toBe('ASTM A29/A29M');
    expect(once.mek?.startsWith('ASTM') || once.mek?.startsWith('AMS')).toBe(true);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Kimyasal kompozisyon' })).getByRole('radio', { name: 'ASTM A29/A29M' }));
    expect(secili('Kimyasal kompozisyon')).toBeNull();
    adim(/Form, ölçü, tolerans/);
    expect((await ozet()).kim).toBeNull();
    standartSec('EN');
    expect(await ozet()).toEqual({ kim: null, mek: 'EN ISO 683-2' });
  });

  test('4355: 17-4PH kartında çözeltiye alınmış hâl ASTM seçiliyken Condition A, EN seçiliyken +AT adıyla görünür', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('ASTM');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Paslanmaz çelik/ }));
    fireEvent.click(dugme('1.4542 (17-4PH)'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Yuvarlak çubuk'));
    await ozet();
    const durum = () => within(screen.getByRole('radiogroup', { name: 'Isıl işlem / temper durumu' }));
    expect(durum().getByRole('radio', { name: 'Condition A' })).toBeTruthy();
    expect(durum().queryByRole('radio', { name: 'Solution annealed' })).toBeNull();
    standartSec('EN');
    expect(await durum().findByRole('radio', { name: '+AT' })).toBeTruthy();
  });

  test('4355-2: dökme demirde gerilim giderilmiş hâl EN seçiliyken çelik simgesi +SR ile değil Stress relieved adıyla görünür', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('EN');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Dökme demir/ }));
    fireEvent.click(dugme('EN-GJS-500-7 (GGG50)'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Yuvarlak çubuk'));
    await ozet();
    const durum = within(screen.getByRole('radiogroup', { name: 'Isıl işlem / temper durumu' }));
    expect(durum.getByRole('radio', { name: 'Stress relieved' })).toBeTruthy();
    expect(durum.queryByRole('radio', { name: '+SR' })).toBeNull();
  });

  test('"Uyumsuz seçimleri kaldır" forma uymayan elle seçilmiş mekanik standardı formun standardıyla değiştirir', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
    await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
    adim(/Kondisyon, üretim, yüzey/);
    await screen.findByRole('heading', { name: 'Standartlar', level: 4 });
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: 'Mekanik dayanım' })).getByRole('radio', { name: 'EN 10277' }));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Levha / sac'));
    adim(/Kondisyon, üretim, yüzey/);
    fireEvent.click(await screen.findByRole('button', { name: 'Uyumsuz seçimleri kaldır' }));
    expect((await ozet()).mek).toBe('EN ISO 683-1');
  });

  test('açıklama 3 seçilen kimyasal ve mekanik standardı yazar (kalitenin eski adını değil); kaplama standardı sona eklenir', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('EN');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Islah, otomat/ }));
    fireEvent.click(dugme('C45'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Yuvarlak çubuk'));
    const ac3 = async () => { adim(/Özet ve kayıt/); return (await screen.findByLabelText('Açıklama 3') as HTMLInputElement).value; };
    expect(await ac3()).toBe('EN ISO 683-1');
    adim(/Kalite ve standart/);
    fireEvent.click(dugme('42CrMo4'));
    expect(await ac3()).toBe('EN ISO 683-2');
    adim(/Kondisyon, üretim, yüzey/);
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: 'Mekanik dayanım' })).getByRole('radio', { name: 'EN 10277' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Kaplama standardı' })).getByRole('radio', { name: 'ISO 2081' }));
    expect(await ac3()).toBe('EN ISO 683-2 / EN 10277; ISO 2081');
  });

  test('alüminyumda iki ayrı belge açıklamada ikisi birden görünür', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('EN');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Alüminyum \(dövme \/ hadde\)/ }));
    fireEvent.click(dugme('EN AW-6082'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Levha / sac'));
    adim(/Özet ve kayıt/);
    expect((await screen.findByLabelText('Açıklama 3') as HTMLInputElement).value).toBe('EN 573-3 / EN 485-2');
  });

  test('alüminyumda Jominy gizlenir; "uyumsuz seçenekleri göster" ile uyumsuz işaretli görünür', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Alüminyum \(dövme \/ hadde\)/ }));
    fireEvent.click(dugme('EN AW-6082'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Levha / sac'));
    adim(/Kondisyon, üretim, yüzey/);
    const testler = () => screen.getByRole('group', { name: 'Diğer muayene ve testler' });
    const jominy = () => within(testler()).queryByRole('button', { name: /Jominy/ });
    await screen.findByRole('group', { name: 'Diğer muayene ve testler' });
    expect(jominy()).toBeNull();
    const ara = screen.getByRole('searchbox', { name: 'Durum ve işlemde ara' });
    fireEvent.change(ara, { target: { value: 'Tane boyutu' } });
    expect(within(testler()).getByRole('button', { name: /Tane boyutu ASTM E112/ })).toBeTruthy();
    fireEvent.change(ara, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Uyumsuz seçenekleri göster/ }));
    expect(jominy()?.className).toContain('tc-my-cip-uyumsuz');
  });
  test('uyumsuz seçenekleri göster standartlarda da çalışır: başka formun mekanik standardı üstü çizili görünür', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    standartSec('EN');
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Alüminyum \(dövme \/ hadde\)/ }));
    fireEvent.click(dugme('EN AW-6082'));
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Levha / sac'));
    expect((await ozet()).mek).toBe('EN 485-2');
    const mek = () => screen.getByRole('radiogroup', { name: 'Mekanik dayanım' });
    expect(within(mek()).queryByRole('radio', { name: 'EN 755-2' })).toBeNull();
    // Gizli sayısı açınca görünen, seçilmemiş uyumsuz çiplerin sayısıdır (bütün adım).
    const cubuk = () => document.querySelector('.tc-my-uyumsuz-cubuk');
    const metin = cubuk()!.textContent ?? '';
    const ac = screen.getByRole('button', { name: 'Uyumsuz seçenekleri göster', pressed: false });
    // Düğme standartların üstünde durur; aşağı kaydırmadan bulunur.
    expect(ac.compareDocumentPosition(screen.getByRole('heading', { name: 'Standartlar', level: 4 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(ac);
    const acilan = [...document.querySelectorAll('.tc-my-cip-uyumsuz')].filter((e) => e.getAttribute('aria-checked') !== 'true' && e.getAttribute('aria-pressed') !== 'true');
    expect(acilan.length).toBeGreaterThan(0);
    expect(metin).toContain(`${String(acilan.length)} seçenek bu kalite veya formla uyumsuz olduğu için gizli.`);
    expect(screen.getByRole('button', { name: 'Uyumsuz seçenekleri gizle', pressed: true })).toBeTruthy();
    expect(within(mek()).getByRole('radio', { name: 'EN 755-2' }).className).toContain('tc-my-cip-uyumsuz');
    expect(secili('Mekanik dayanım')).toBe('EN 485-2');
    fireEvent.click(screen.getByRole('button', { name: 'Uyumsuz seçenekleri gizle' }));
    expect(within(mek()).queryByRole('radio', { name: 'EN 755-2' })).toBeNull();
  });
  // "Diğer" ailesinde uyum kuralı yoktur: seçenekler çizilir ama hiçbiri gizlenmez.
  test('uyumsuz seçenek yokken çubuk ve düğme çizilmez', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('button.tc-my-kart[data-aile="diger"]')!);
    adim(/Kalite ve standart/);
    fireEvent.change(await screen.findByLabelText('Kalite adı'), { target: { value: 'ORN-KALITE' } });
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(dugme('Levha / sac'));
    adim(/Kondisyon, üretim, yüzey/);
    await screen.findByRole('searchbox', { name: 'Durum ve işlemde ara' });
    expect(document.querySelectorAll('.tc-my-cip').length).toBeGreaterThan(0);
    expect(document.querySelector('.tc-my-uyumsuz-cubuk')).toBeNull();
    expect(screen.queryByRole('button', { name: /Uyumsuz seçenekleri (göster|gizle)/ })).toBeNull();
  });
});
