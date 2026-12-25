import assert from 'node:assert/strict';
import { test } from 'node:test';
import { yazilamayanAdedi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { yazilamayanOzetleri } from './kurallar.ts';
import { AKTARIM_KAPALI, SIRADA, takiliSayimOzetleri } from './takili-sayim-kurallar.ts';

type Satir = Parameters<typeof takiliSayimOzetleri>[0][number];
const RET = 'Parça (ORN-1) bu istasyonda yetmiyor; 281 eksik. Teslim ettirin.';
const satir = (ek: Partial<Satir> = {}): Satir => ({ isEmriId: 1, tur: 'saglam', adet: 5, bekleme: null, hata: null, kullaniciKodu: null, dogrudan: true, yazilamayan: false, karar: false, ...ek });
const DOGRUDAN = { kip: 'dogrudan', aktarimAcik: true } as const;
const ozet = (l: Satir[], ayar: Parameters<typeof takiliSayimOzetleri>[1] = DOGRUDAN, gecmis = new Map<number, { metin: string; kendiliginden: boolean }>()) => takiliSayimOzetleri(l, ayar, gecmis).get(1)!;

test('T55: yazılamayanın adedi ve nedenleri Açık emirler sütunundakiyle aynıdır; ayrıntı nedenlerin tamamıdır', () => {
  const l = [
    satir({ adet: 270, hata: RET, yazilamayan: true }), satir({ adet: 11, hata: RET.replace('281', '7'), yazilamayan: true }),
    satir({ tur: 'hurda', adet: 2, bekleme: 'kisi-eslenmedi', kullaniciKodu: 'ORN-OP9', yazilamayan: true }),
  ];
  const sutun = yazilamayanOzetleri(l).get(1)!;
  const o = ozet(l);
  assert.equal(o.metin, `${yazilamayanAdedi(sutun)} · ${sutun.nedenler.map((n) => n.kisa).join(', ')}`);
  assert.equal(o.metin, '281 sağlam, 2 hatalı · Parça bu istasyonda yetmiyor, SmartES kullanıcısı eşlenmemiş: ORN-OP9');
  assert.equal(o.ayrinti, `${yazilamayanAdedi(sutun)} · ${sutun.nedenler.map((n) => n.metin).join(' ')}`);
  assert.deepEqual([o.tur, o.saglam, o.kendiliginden], ['yazilamadi', 281, false], 'hatalı adet sağlama katılmaz');
});

test('T51: onay, fire eşlemesi ve sayaç düşüşü bekleyen satır görünür; sıradaki satır kendiliğinden düzelir', () => {
  assert.deepEqual(ozet([satir({ adet: 30, dogrudan: false })]), { tur: 'bekliyor', saglam: 30, metin: '30 adet · Onay bekliyor', ayrinti: '30 adet · Onay bekliyor', kendiliginden: false });
  assert.match(ozet([satir({ tur: 'hurda', bekleme: 'fire-eslenmedi' })]).metin, /^5 hatalı · Fire adı eşlenmedi$/);
  const dusus = ozet([satir({ adet: -11, bekleme: 'eksi-fark' })]);
  assert.deepEqual([dusus.saglam, dusus.metin], [-11, '-11 adet · SmartES sayacı düştü']);
  assert.match(dusus.ayrinti, /onaylanırsa sağlamdan düşer/);
  const terminalli = ozet([satir({ bekleme: 'terminal-isi' })]);
  assert.deepEqual([terminalli.metin, terminalli.kendiliginden], ['5 adet · Aynı parçalar terminalde de sayılmış olabilir', false], 'kişinin kararını bekleyen sayım kendiliğinden yazılmaz');
  assert.deepEqual([ozet([satir()]).metin, ozet([satir()]).kendiliginden], [`5 adet · ${SIRADA}`, true]);
  assert.equal(ozet([satir()], { kip: 'onayla', aktarimAcik: true }).metin, '5 adet · Onay bekliyor');
  const kapali = ozet([satir()], { kip: 'dogrudan', aktarimAcik: false });
  assert.deepEqual([kapali.metin, kapali.kendiliginden], [`5 adet · ${AKTARIM_KAPALI}`, false]);
  assert.equal(ozet([satir(), satir({ dogrudan: false })]).kendiliginden, false, 'biri onay bekliyorsa kendiliğinden bitmez');
});

test('T51: yazılamayan ile bekleyen birlikteyse ikisi de yazar ve net sağlam ikisinin toplamıdır; geçmiş okuması tek başına da yeter', () => {
  const o = ozet([satir({ adet: 30, hata: RET, yazilamayan: true }), satir({ tur: 'sayim-duzeltme', adet: 5, hata: RET, yazilamayan: true }), satir({ adet: 4, dogrudan: false })]);
  assert.deepEqual([o.tur, o.saglam], ['yazilamadi', 29]);
  assert.match(o.metin, /^30 sağlam, 5 düzeltme · .*; bekleyen 4 adet · Onay bekliyor$/);
  const gecmis = (kendiliginden: boolean) => ozet([], DOGRUDAN, new Map([[1, { metin: 'Geçmiş sayım okunuyor', kendiliginden }]]));
  assert.deepEqual(gecmis(true), { tur: 'gecmis', saglam: 0, metin: 'Geçmiş sayım okunuyor', ayrinti: 'Geçmiş sayım okunuyor', kendiliginden: true });
  assert.equal(gecmis(false).kendiliginden, false);
});
