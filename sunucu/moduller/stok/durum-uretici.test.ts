import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { gecisleriOku } from '../../../ekran-testleri/benzetim/denetci/kurallar/k23-parca-gecisi.ts';
import { aileleriKarsilastir } from './gece-karsilastirma.ts';
import { bulguMetni, durumUreticiOrtami, elleSenaryo, ISLEMLER, senaryoUret, type Senaryo } from './durum-uretici-ortak.test.ts';

// 5154: paketteki kısa koşu nöbetçidir. Uzun arama ortam değişkenleriyle elle koşulur (TMIV2_STOK_URETICI_ öneki):
// TOHUM ilk tohum, ADET tohum sayısı, KAPALI üretilmeyecek işlemler (virgüllü), KISALT=1 bulguyu en kısa sıraya indirir,
// CIKTI sonuçların yazıldığı dosya, SIRA yeniden koşulacak sıralar (satır başına bir JSON, CIKTI ile aynı biçim).
const ortamdan = (ad: string): string => process.env[`TMIV2_STOK_URETICI_${ad}`] ?? '';

// Tohumların sırası bu listeye bağlıdır; liste değişirse tohumlar yeniden seçilir. Dışarıda kalan yollar açık hatalara düşer: onların sırası
// durum-uretici-acik.test.ts'tedir ve hata düzelince buraya elle sıra olarak taşınır.
const NOBET_KAPALI = ['kesir', 'dalKolu', 'darFazla'];
const tohum = (t: number, ...yumusak: string[]): Nobet => ({ senaryo: senaryoUret(t, { kapali: NOBET_KAPALI }), yumusak });
interface Nobet { senaryo: Senaryo; yumusak: string[] }
// yumusak: bugün beklenen, stoku bozmayan bulgular. Eşitlik aranır: yenisi çıkarsa da eskisi düzelirse de test düşer.
const NOBET: Nobet[] = [
  tohum(5), tohum(10), tohum(27), tohum(51), tohum(67), tohum(68), tohum(69),
  { senaryo: elleSenaryo({ adet: 4 }, ['kol 0 1', 'kolIptal 0 0', 'say 0 0', 'kol 0 0', 'say 0 0']), yumusak: [] },
  { senaryo: elleSenaryo({ adet: 4 }, ['hatali 0 1', 'karar 0 2', 'say 1 0', 'bitir 0 0', 'hepsiHatali 1 0', 'karar 0 4']), yumusak: [] },
  // 5192: işe dönmüş parça (kabul, planlı kol) partilere dağıtımda ana işte kalır.
  { senaryo: elleSenaryo({ adet: 4 }, ['hatali 0 0', 'karar 0 0', 'dagit 0 1']), yumusak: [] },
  { senaryo: elleSenaryo({ adet: 5 }, ['kol 0 0', 'say 1 0', 'bitir 0 0', 'dagit 0 1']), yumusak: [] },
  { senaryo: elleSenaryo({ adet: 4, fason: true }, ['say 0 0', 'bitir 0 0', 'gidis 0 0', 'gidisDuzelt 0 0', 'donus 0 0']), yumusak: [] },
  { senaryo: elleSenaryo({}, ['hatali 0 0', 'hepsiHatali 0 0', 'karar 1 0', 'hepsiHatali 0 0', 'karar 1 0', 'say 0 0', 'bitir 0 0', 'karar 0 2']), yumusak: [] },
  { senaryo: elleSenaryo({ rota: 'dalli' }, ['hepsiHatali 0 0', 'hatali 0 0', 'karar 0 0', 'say 0 0', 'karar 0 2']), yumusak: [] },
  { senaryo: elleSenaryo({ rota: 'derin', aralik: 100, adet: 4, fason: true }, ['hepsiHatali 164 454', 'hatali 419 569', 'say 646 287'], 890_016), yumusak: [] },
  { senaryo: elleSenaryo({ kanal: 'terminal', bosta: 40 }, ['say 0 0', 'bitir 0 0', 'say 0 0', 'fazlaHurda 0 0', 'yasak 0 0']), yumusak: [] },
  { senaryo: elleSenaryo({ adet: 4, komsu: true }, ['say 0 0', 'bitir 0 0', 'kol 0 1', 'kolIptal 0 0'], 3), yumusak: [] },
  { senaryo: elleSenaryo({}, ['dagit 0 0', 'fazla 1 0', 'fazlaGeri 0 0']), yumusak: [] },
  { senaryo: elleSenaryo({ rota: 'dalli', elle: 'kismi' }, ['fazlaHurda 0 0', 'fazlaGeri 0 0']), yumusak: ['K5 fazlaHurda: fazla hurda stoktan düşmedi', 'K5 fazlaHurda: fazla hurda sağlam parçadan düştü'] },
  { senaryo: elleSenaryo({ adet: 3, elle: 'kismi' }, ['say 206 373', 'hurda 863 769', 'azalt 596 475', 'hurda 863 0'], 2208), yumusak: [] },
  { senaryo: elleSenaryo({ rota: 'dalli' }, ['kol 1 0', 'say 0 0']), yumusak: [] },
  { senaryo: elleSenaryo({}, ['hatali 0 0', 'karar 0 2', 'hurda 1 0']), yumusak: [] },
  { senaryo: elleSenaryo({ aralik: 100, adet: 4, bir: '1.6666' }, ['dagit 498 333'], 405_809), yumusak: [] },
  // 5197: partinin dalında bütün parça rework'ten döner, elle verilen pay fasona taşınır.
  { senaryo: elleSenaryo({ rota: 'derin', aralik: 100, adet: 4, elle: 'kismi', fason: true }, ['dagit 645 402', 'hatali 100 749', 'karar 145 48'], 623_883), yumusak: [] },
  { senaryo: elleSenaryo({ kanal: 'terminal', rota: 'derin', aralik: 100, adet: 5, elle: 'hepsi', fason: true }, ['dagit 645 402', 'hatali 100 749', 'karar 145 48'], 11), yumusak: [] },
];

test('aynı tohum aynı sırayı verir, kapalı işlem üretilmez', () => {
  assert.deepEqual(senaryoUret(51), senaryoUret(51));
  assert.notDeepEqual(senaryoUret(51), senaryoUret(52));
  for (let t = 1; t <= 50; t += 1) assert.ok(senaryoUret(t, { kapali: ['fazla', 'kesir'] }).islemler.every((i) => i.is !== 'fazla'));
});
describe('5154 stok durum üreteci (gerçek PostgreSQL)', () => {
  // 5202: stok doğruyken gece karşılaştırması hiçbir ara durumda fark vermez, hesaplanamadı da demez. Fazla sayım geri alınana dek gerçekten farktır.
  const alarmlar: string[] = [];
  let bakilan = 0;
  // ADR 0036 madde 4: hiçbir sıra parçayı izinsiz hâle geçirmez; hesap gece denetiminin (K23) hesabıdır.
  const izinsiz = new Map<number, string>();
  let gecisSayisi = 0;
  const u = durumUreticiOrtami(`stok_durum_uretici_${ortamdan('TOHUM') || '0'}`, async ({ kokler, islem, fazla }) => {
    const gecisler = await gecisleriOku(u.ortam.o().vt);
    gecisSayisi = gecisler.length;
    for (const g of gecisler) if (g.fazla > 0n && !izinsiz.has(g.hareket.id)) izinsiz.set(g.hareket.id, `${islem}: hareket ${String(g.hareket.id)}, ${g.islem}, ${g.kalite.join(' iken ')}, ${g.yer.join(' iken ')}${g.ters ? ', geri dönüş' : ''}`);
    if (fazla) return;
    for (const x of await u.ortam.o().vt.okumaTx((db) => aileleriKarsilastir(db, kokler))) {
      bakilan += 1;
      if (x.neden !== null || x.farklar.length > 0) alarmlar.push(`${islem}: ${x.neden ?? x.farklar.map((f) => `${String(f.malzemeId)}/${String(f.statuId)} ${String(f.fark)}`).join(', ')}`);
    }
  });
  const elleKosu = ortamdan('SIRA') !== '' || ortamdan('TOHUM') !== '';
  const kapali = ortamdan('KAPALI').split(',').filter(Boolean);
  const siralar: { senaryo: Senaryo; yumusak?: string[] }[] = ortamdan('SIRA') !== ''
    ? ortamdan('SIRA').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { senaryo: Senaryo }).map(({ senaryo }) => ({ senaryo }))
    : elleKosu ? Array.from({ length: Number(ortamdan('ADET') || '10') }, (_, i) => ({ senaryo: senaryoUret(Number(ortamdan('TOHUM')) + i, { kapali, ...(ortamdan('ROTA') === '' ? {} : { rota: ortamdan('ROTA') as Senaryo['kurulum']['rota'] }) }) })) : NOBET;
  const denenen = new Set<string>();
  for (const [i, { senaryo, yumusak }] of siralar.entries()) test(`sıra ${i + 1}, tohum ${senaryo.tohum}`, async (c) => {
    let s = senaryo;
    alarmlar.splice(0);
    const onceki = new Set(izinsiz.keys());
    let r = await u.kos(s);
    const tam = r;
    for (const [ad, y] of Object.entries(tam.sayac)) if (y.denendi > 0) denenen.add(ad);
    if (r.bulgu && ortamdan('KISALT') === '1') ({ senaryo: s, sonuc: r } = await u.kisalt(s, r.bulgu));
    if (ortamdan('CIKTI') !== '') appendFileSync(ortamdan('CIKTI'), `${JSON.stringify({ tohum: s.tohum, bulgu: r.bulgu, yumusak: tam.yumusak, tamIz: tam.iz, yuvarlama: tam.yuvarlama, senaryo: s, iz: r.iz, sayac: tam.sayac })}\n`);
    const ek = `tohum ${s.tohum} ${JSON.stringify(s.kurulum)}\n${r.iz.join('\n')}`;
    assert.equal(r.bulgu, null, ek);
    if (!elleKosu) assert.deepEqual(alarmlar, [], `gece karşılaştırması boş alarm verdi\n${ek}`);
    const yeniIzinsiz = [...izinsiz].filter(([id]) => !onceki.has(id)).map(([, x]) => x);
    if (!elleKosu) assert.deepEqual(yeniIzinsiz, [], `parça izinsiz hâle geçti; geçiş doğruysa stok/parca-gecisi-kurallar.ts tablosuna kutusu, parca-gecisi.test.ts'e denemesi eklenir\n${ek}`);
    else for (const x of yeniIzinsiz) c.diagnostic(`izinsiz geçiş: ${x}`);
    if (yumusak) assert.deepEqual(tam.yumusak.map(bulguMetni), yumusak, ek);
    else for (const y of tam.yumusak) c.diagnostic(`yumuşak: ${bulguMetni(y)}`);
  });
  if (!elleKosu) test('nöbet her işlem türünü en az bir kez uygular', () => {
    assert.deepEqual([...new Set<string>(ISLEMLER)].filter((ad) => !denenen.has(ad)), []);
    assert.ok(bakilan > 0 && gecisSayisi > 0);
  });
});
