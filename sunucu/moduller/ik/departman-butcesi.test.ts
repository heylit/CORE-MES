import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { bugun, departmanButceKaynagi, departmanButceleri } from './servis.ts';

// Bu yılın onaylı bütçesi 2027'den önce kurulamaz; kaynak burada elle bağlanır. Departmanlar ve tutarlar uydurmadır.
let ortam: TestVeritabani | undefined;
const no: Record<string, number> = {};
before(async () => {
  ortam = await testVeritabaniKur('ik_departman_butcesi');
  const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
  for (const k of ['dept_a', 'dept_b']) no[k] = (await ortam.vt.tek<{ no: number }>('INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $1, $2, $2) RETURNING no', [k, kisi]))!.no;
});
after(async () => { departmanButceKaynagi(null); await ortam?.kaldir(); });

test('onaylı yılda departman tutarı kimliğiyle gelir, şirket geneli ve bilinmeyen birim listeye girmez; kaynak yoksa eski tutar geçerlidir', async () => {
  const oku = () => ortam!.vt.tx((db) => departmanButceleri(db));
  const yil = Number(bugun().slice(0, 4));
  const istenen: number[] = [];
  departmanButceKaynagi(() => ({
    oku: async (_db, y) => { istenen.push(y); return { onay: '2026-01-05T09:00:00.000Z', birimler: [{ birimNo: null, tutar: '9.00' }, { birimNo: no.dept_b!, tutar: '0.00' }, { birimNo: 999_999, tutar: '5.00' }] }; },
    yazim: async () => yil, kapaliYil: async () => yil, kapali: () => new Error('kapalı'),
  }));
  assert.deepEqual(await oku(), { yil, onay: '2026-01-05T09:00:00.000Z', kapaliYil: yil, tutarlar: [{ departman: 'dept_b', tutar: '0.00' }] });
  assert.deepEqual(istenen, [yil]);
  departmanButceKaynagi(null);
  assert.deepEqual(await oku(), { yil, onay: null, kapaliYil: null, tutarlar: [] });
});
