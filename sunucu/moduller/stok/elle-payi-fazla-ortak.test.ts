import assert from 'node:assert/strict';
import { before } from 'node:test';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5106: bölünmüş işte payından fazla sayan üye eksiği kendi üstünde taşır; haklı üyeler payını tam ve uyarısız sayar.
// Üst iş 9 parça, 5 kg/parça: üst 4, kol 3, kardeş 2. L numaraları kabul maddeleridir.
export const PAY = { ust: 4, kol: 3, kardes: 2 } as const;
export type Ad = keyof typeof PAY;
export type Aile = Record<Ad, number> & { k: Dizi; op: 10 | 20 };
export type Kanal = 'ret' | 'terminal';
export const EKSIK = /5 eksik/;
// describe içinde bir kez çağrılır; her çağrı kendi veritabanıyla koşar.
export function fazlaSayimOrtami(kanal: Kanal, ad: string) {
  const ortam = ellePayiOrtami(`${ad}_${kanal}`);
  const { kanalSec, o, kur, verildi, kolAyir, uyarilar, sayimYaz, basla, say } = ortam;
  before(() => { kanalSec(kanal); });

  // op 10: iş ilk adımda bölünür, sayım hammaddeden düşer; op 20: OP 10'da `yapilan` parça sayılmıştır.
  const aileKur = async (elle: string | null, op: 10 | 20 = 20, yapilan = 9, g: Parameters<typeof kur>[0] = {}): Promise<Aile> => {
    const k = await kur({ stok: String(yapilan * 5), ...g });
    if (elle !== null) await verildi(k, elle);
    if (op === 20) await say(k.id, yapilan);
    uyarilar.splice(0);
    const sira = op / 10;
    return { k, op, ust: k.id, kol: await kolAyir(k.id, sira, PAY.kol), kardes: await kolAyir(k.id, sira, PAY.kardes) };
  };
  const payiSay = async (a: Aile, ad: Ad): Promise<void> => {
    await basla(a[ad], a.op);
    if (PAY[ad] > 1) await sayimYaz(a[ad], PAY[ad] - 1);
    assert.deepEqual(uyarilar.splice(0), [], `${ad} payını uyarısız sayar`);
  };
  // Fazla sayım: ret kanalında yazılmaz, terminalde uyarıyla yazılır.
  const fazlaSay = async (emir: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    if (kanal === 'ret') { await assert.rejects(sayimYaz(emir, 1, tur), EKSIK); return; }
    await sayimYaz(emir, 1, tur);
    const u = uyarilar.splice(0);
    assert.equal(u.length, 1);
    assert.match(u[0]!, EKSIK);
  };
  const eksi = async (a: Aile): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [a.k.ham]))!.m;
  return { ...ortam, aileKur, payiSay, fazlaSay, eksi };
}
