import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { denetciAc, kuralSec, kurallariKesfet } from './denetci.ts';
import { kural, kuraliKos } from './kural.ts';
import { ornekVeri } from './ornek-veri.ts';
import { DURUMLAR } from './sinav-durumlari.ts';
import { DENETCI_CIKIS, denetimTablosu } from './tablo.ts';
import { robotSonucu } from './robot-adimi.ts';
import type { DenetciVt, KuralCiktisi, KuralSonucu } from './kural.ts';

const vt: DenetciVt = { sorgu: () => Promise.resolve([]) };
const sahte = (no: `K${number}`, an: 'her-adim' | 'durulunca', kos: () => Promise<KuralCiktisi>) => kural({ no, ad: `kural ${no}`, an, dayanak: 'test', kos });
const bos = (): Promise<KuralCiktisi> => Promise.resolve({ denetlenen: 0, birim: 'satır', bulgular: [] });

test('boş veri geçti sayılmaz; sorgu hatası ne ihlal ne geçti', async () => {
  const b = await kuraliKos(sahte('K1', 'her-adim', bos), vt);
  assert.equal(b.sonuc, 'denenmedi');
  const h = await kuraliKos(sahte('K2', 'her-adim', () => Promise.reject(new Error('sütun yok'))), vt);
  assert.deepEqual([h.sonuc, h.ileti], ['kosmadi', 'sütun yok']);
  const i = await kuraliKos(sahte('K3', 'her-adim', () => Promise.resolve({ denetlenen: 2, birim: 'satır', bulgular: [{ yer: 'BNZ-1', beklenen: '0', gelen: '-3' }] })), vt);
  assert.equal(i.sonuc, 'ihlal');
  assert.deepEqual([b, h, i].map(robotSonucu), ['denenmedi', 'denenmedi', 'dustu']);
  assert.match(denetimTablosu([b, h, i]), /BNZ-1: beklenen 0, gelen -3/);
});

test('çıkış kodu: ihlal 1, eksik denetim 2, yalnız hepsi geçince 0', () => {
  const s = (sonuc: KuralSonucu['sonuc']): KuralSonucu => ({ no: 'K1', ad: 'a', sonuc, denetlenen: 1, birim: 'satır', bulgular: [], ileti: null });
  assert.deepEqual([[s('gecti')], [s('gecti'), s('kosmadi')], [s('denenmedi')], [], [s('kosmadi'), s('ihlal')]].map(DENETCI_CIKIS), [0, 2, 2, 2, 1]);
});

test('işin ortasında yalnız her-adım kuralları koşar; durulunca hepsi; bilinmeyen numara hata', () => {
  const l = [sahte('K1', 'durulunca', bos), sahte('K2', 'her-adim', bos)];
  assert.deepEqual(kuralSec(l, { an: 'her-adim' }).map((k) => k.no), ['K2']);
  assert.deepEqual(kuralSec(l, { an: 'durulunca' }).map((k) => k.no), ['K1', 'K2']);
  assert.deepEqual(kuralSec(l, { an: 'durulunca', kurallar: ['K1'] }).map((k) => k.no), ['K1']);
  assert.throws(() => kuralSec(l, { an: 'durulunca', kurallar: ['K99'] }), /Bilinmeyen kural: K99/);
});

test('kural dosyaları bulunur, dosya adı numarayla başlar, aynı numara iki kez olamaz', async () => {
  const l = await kurallariKesfet();
  assert.ok(l.length >= 2 && l.every((k) => k.dayanak !== ''));
  const klasor = mkdtempSync(join(tmpdir(), 'kural-'));
  for (const ad of ['a.ts', 'b.ts']) writeFileSync(join(klasor, ad), "export default { no: 'K1' };");
  await assert.rejects(kurallariKesfet(pathToFileURL(`${klasor}/`)), /K1 iki dosyada var/);
});

test('canlı ortamda ya da parolasız bağlanmaz; kullanıcı yalnız okuma hakkı alır', async () => {
  await assert.rejects(denetciAc({ TMIV2_ORTAM: 'canli', TMIV2_ROBOT_DENETCI_PAROLASI: 'x' }), /canlı olmayan/);
  await assert.rejects(denetciAc({ TMIV2_ORTAM: 'test', TMIV2_PG_DATABASE: 'tmiv2_robot' }), /TMIV2_ROBOT_DENETCI_PAROLASI yok/);
  const sql = readFileSync(new URL('./kullanici.sql', import.meta.url), 'utf8');
  assert.match(sql, /GRANT pg_read_all_data TO tmiv2_denetci/);
  assert.doesNotMatch(sql, /GRANT[^;]*(INSERT|UPDATE|DELETE|pg_write_all_data)/i);
});

test('her kuralın sınavda onu yakan bir bozması vardır; sağlam veri de sınavdadır', async () => {
  const yanan = new Set(DURUMLAR.flatMap((d) => Object.keys(d.yanan)));
  assert.deepEqual((await kurallariKesfet()).map((k) => k.no).filter((no) => !yanan.has(no)), []);
  assert.ok(DURUMLAR.some((d) => Object.keys(d.yanan).length === 0));
  for (const d of DURUMLAR) assert.doesNotThrow(() => { d.boz(ornekVeri()); }, d.ad);
});
