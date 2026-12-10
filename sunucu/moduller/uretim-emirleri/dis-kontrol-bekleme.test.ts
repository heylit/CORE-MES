import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FASON_VARSAYILAN_GUN, disKontrolGecenGun, fasonBeklemesi, muayeneBeklemesi } from './kurallar.ts';

// 4298 D3: rotadan gelen dış kontrol adımı plana girmez; günü fasonun ardında beklenir (gün boşsa fason varsayılanı). 4362: motor onu
// fason gibi bilir: motora giden muayene payına girmez. Saat sabit (simdi parametre).
describe('uretim-emirleri dış kontrolün plan beklemesi (4298 D3; saf)', () => {
  const simdi = Date.parse('2026-12-09T12:00:00Z');
  const once = (gun: number) => new Date(simdi - gun * 86_400_000).toISOString();
  const ic = (sira: number) => ({ id: sira, sira, fasonFirmaId: null, terminGun: null, durum: 'bekliyor', tur: 'rota' });
  const fason = (durum = 'bekliyor', ek: { baslama?: string | null; bitis?: string | null } = {}) =>
    ({ id: 2, sira: 2, fasonFirmaId: 7, terminGun: 3, durum, tur: 'rota', ...ek });
  const dis = (terminGun: number | null, durum = 'bekliyor', baslama: string | null = null) =>
    ({ id: 3, sira: 3, fasonFirmaId: null, terminGun, durum, tur: 'rota', kontrolDisi: true, baslama });

  test('ardıl fason termini + dış kontrol günü bekler; dış kontrolün kendisi fasonun terminini; gün boşsa fason varsayılanı', () => {
    assert.equal(fasonBeklemesi([ic(1), fason(), dis(2), ic(4)], 4, undefined, simdi), 3 + 2);
    assert.equal(fasonBeklemesi([ic(1), fason(), dis(2), ic(4)], 3, undefined, simdi), 3);
    assert.equal(fasonBeklemesi([ic(1), fason(), dis(null), ic(4)], 4, undefined, simdi), 3 + FASON_VARSAYILAN_GUN);
    assert.equal(fasonBeklemesi([ic(1), fason(), dis(null), ic(4)], 4, undefined, simdi, undefined, 5), 3 + 5, 'motor ayarının fason süresi');
  });

  test('motora giden pay: rotadaki fasonun ve dış kontrolün süresi motorda; payda dış kontrol yok (4362, çift sayım yok)', () => {
    assert.equal(muayeneBeklemesi([ic(1), fason(), dis(2), ic(4)], 4, simdi), 0);
    assert.equal(muayeneBeklemesi([ic(1), fason(), dis(null), ic(4)], 4, simdi, 5), 0);
    assert.equal(muayeneBeklemesi([ic(1), fason(), ic(4)], 4, simdi), 0, 'dış kontrolsüz fasonda pay yok');
  });

  test('fason döndükten sonra geçen gün düşülür; süresi geçen dış kontrol eksi vermez; biten dış kontrol beklemez', () => {
    assert.equal(fasonBeklemesi([ic(1), fason('tamam', { bitis: once(1) }), dis(2), ic(4)], 4, undefined, simdi), 1);
    assert.equal(fasonBeklemesi([ic(1), fason('tamam', { bitis: once(5) }), dis(2), ic(4)], 4, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1), fason('tamam', { bitis: once(1) }), dis(2, 'tamam'), ic(4)], 4, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1), fason('tamam', { bitis: once(1) }), dis(2), ic(4)], 4), 2, 'şimdi verilmezse düşülmez');
    assert.equal(fasonBeklemesi([ic(1), fason('calisiyor', { baslama: once(1) }), dis(2), ic(4)], 4, undefined, simdi), 2 + 2, 'fason dönmeden dış kontrol tam');
  });

  // 4362: plan motoruna giden emir dilimi (opYer gecenGun) bekleme hesabıyla aynı başlangıcı kullanır.
  test('disKontrolGecenGun: öncül bittiyse son bitişten, adım başladıysa başlamasından; bitmemiş öncülde null', () => {
    assert.equal(disKontrolGecenGun([ic(1), fason('tamam', { bitis: once(1.5) }), dis(2), ic(4)], dis(2), simdi), 1.5);
    assert.equal(disKontrolGecenGun([ic(1), fason('tamam', { bitis: once(3) }), dis(2, 'bekliyor', once(0.5)), ic(4)], dis(2, 'bekliyor', once(0.5)), simdi), 0.5);
    assert.equal(disKontrolGecenGun([ic(1), fason('calisiyor', { baslama: once(1) }), dis(2), ic(4)], dis(2), simdi), null);
    const icOncul = [{ ...ic(1), durum: 'tamam', bitis: once(1) }, { ...dis(2), id: 2, sira: 2 }, ic(3)];
    assert.equal(disKontrolGecenGun(icOncul, icOncul[1]!, simdi), 1, 'iç öncül de olur');
  });
});
