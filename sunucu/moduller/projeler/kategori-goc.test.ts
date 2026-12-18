import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOCLER = ['20261218123500_musteri_tedarikci_kisaltma.sql', '20261218123600_projeler_kategori_arsiv.sql'];

// 4612 a ve 4613 a göçleri dolu veride: var olan her firmaya kimlik sırasıyla kısaltma (çakışan ilk 2 + rakam, kategori kodu atlanır);
// var olan proje firmalıysa ya da siparişliyse Müşteri (PRJ), değilse Diğer (DIG); arşiv kapalı; proje kodu değişmez. Veri uydurmadır.
describe('firma kısaltması ve proje kategorisi göçleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let kisi = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const firma = async (ad: string) =>
    (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, kisi]))!.id;
  const proje = async (kod: string, firmaId: number | null) =>
    (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [kod, `Deneme ${kod}`, firmaId, kisi]))!.id;

  before(async () => {
    ortam = await testSemasiAc('prjkatgoc');
    klasor = await mkdtemp(join(tmpdir(), 'prj-kat-goc-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    for (const g of GOCLER) assert.ok(hepsi.includes(g), `göç bulunamadı: ${g}`);
    const ilk = GOCLER[0] ?? '';
    const onune = `${String(BigInt(ilk.slice(0, 14)) - 1n)}_`;
    for (const ad of hepsi.filter((a) => a < ilk)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    for (const ad of hepsi.filter((a) => a > ilk && !GOCLER.includes(a))) await copyFile(join(GOC_KLASORU, ad), join(klasor, `${onune}${ad}`));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'pkg-yon', parola: 'dogru-parola-1' }));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('kısaltma kimlik sırasıyla; çakışan ilk 2 + rakam; kategori kodu atlanır; kategori firmadan; kod değişmez', async () => {
    const a = await firma('Aksu Deneme');
    const b = await firma('Akşam Deneme');
    const c = await firma('argon deneme');
    const d = await firma('Ğ');
    const firmali = await proje('ORN.F1', a);
    const bos = await proje('ORN.B1', null);
    for (const g of GOCLER) await copyFile(join(GOC_KLASORU, g), join(klasor, g));
    await gocleriUygula(o().ayar, klasor, { sema: o().sema });
    const kis = new Map((await o().sahip.sorgu<{ id: number; kisaltma: string }>('SELECT id, kisaltma FROM musteri_tedarikci_firma')).map((r) => [r.id, r.kisaltma]));
    assert.deepEqual([kis.get(a), kis.get(b), kis.get(c), kis.get(d)], ['AKS', 'AK2', 'AR2', 'GX']);
    const p = new Map((await o().sahip.sorgu<{ id: number; kod: string; kategori: string; arsiv: boolean }>('SELECT id, kod, kategori, arsiv FROM projeler_proje'))
      .map((r) => [r.id, [r.kod, r.kategori, r.arsiv]]));
    assert.deepEqual([p.get(firmali), p.get(bos)], [['ORN.F1', 'PRJ', false], ['ORN.B1', 'DIG', false]]);
    const yeni = await firma('Aksaray Deneme');
    assert.equal((await o().sahip.tek<{ kisaltma: string }>('SELECT kisaltma FROM musteri_tedarikci_firma WHERE id = $1', [yeni]))?.kisaltma, 'AK3',
      'göçten sonra açılan firma da aynı kuralla');
  });
});
