import assert from 'node:assert/strict';
import { before } from 'node:test';
import { PAY, type Ad } from './elle-payi-fazla-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5106 testlerinin (elle-payi-fazla-aile, elle-payi-fazla-dalli) ortak kurulumu; her dosya kendi veritabanını açar. Üst iş 9 parça, 5 kg/parça:
// üst 4, kol 3, kardeş 2; terminal kanalı.
export function fazlaAileOrtami(ad: string) {
  const ortam = hataliElleOrtami(ad);
  const { kanalSec, o, kur, verildi, kolAyir, uyarilar, sayimYaz, basla, say } = ortam;
  before(() => { kanalSec('terminal'); });
  const aileKur = async (elle: string | null, stok = '45', once?: (k: { id: number; ham: number }) => Promise<void>, pay: { kol: number; kardes: number } = PAY): Promise<Record<Ad, number> & { ham: number }> => {
    const k = await kur({ stok });
    if (elle !== null) await verildi(k, elle);
    await say(k.id, 9);
    await once?.(k);
    uyarilar.splice(0);
    return { ham: k.ham, ust: k.id, kol: await kolAyir(k.id, 2, pay.kol), kardes: await kolAyir(k.id, 2, pay.kardes) };
  };
  const payiSay = async (emir: number, adet: number, ad: string): Promise<void> => {
    await basla(emir, 20);
    if (adet > 1) await sayimYaz(emir, adet - 1);
    assert.deepEqual(uyarilar.splice(0), [], `${ad} payını uyarısız sayar`);
  };
  const fazlaSay = async (emir: number): Promise<void> => {
    await sayimYaz(emir, 1);
    assert.match(uyarilar.splice(0).join(), /5 eksik/, 'fazla sayan uyarı alır');
  };
  const eksi = async (ham: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [ham]))!.m;

  return { ...ortam, aileKur, payiSay, fazlaSay, eksi };
}
