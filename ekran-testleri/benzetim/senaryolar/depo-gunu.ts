import { randomUUID } from 'node:crypto';
import { Atolye, DEPO, Durdu, KALITE, MUDUR, OPERATOR, PLANLAMA } from '../hata/atolye.ts';
import { Yarim, dizi, kayit, kollariKos, sayi } from '../ofis/kol.ts';
import { senaryo } from '../senaryo.ts';
import { gunEkle } from './finans.ts';
import type { Hesap } from '../../hesaplar.ts';
import type { Kayit, Kol } from '../ofis/kol.ts';

// Deponun günü: her iş kendi malzemesiyle 100 kg'dan başlar, beklenen sayı elle yazılır. Eşik ve ayar değişmez.
const YONETICI: Hesap = 'ornek.yonetici';
const GELEN_ADET = 40; // adedi 2,5 kg'dan 100 kg
export const SON_ADIM = 'depo günü: bütün işler kapandı';

type Is = (k: Kol, a: Atolye) => Promise<void>;
// Atölyenin düşen adımı (Durdu) kendi satırını yazmıştır, eksik cevabı yazmamıştır; ikisinde de iş yarım kalır, ötekiler sürer.
const atolyeli = (is: Is) => async (k: Kol): Promise<void> => {
  const a = new Atolye(k.b);
  try {
    await is(k, a);
    a.birak();
  } catch (h) {
    if (h instanceof Yarim) throw h;
    throw new Yarim(h instanceof Error ? h.message : String(h), h instanceof Durdu);
  }
};

interface Mal { id: number; partiId: number; konumId: number }
async function mal(a: Atolye): Promise<Mal> {
  const id = await a.kart('hammadde');
  return { id, ...await a.malzemeGelsin(id, GELEN_ADET) };
}

const topla = (l: readonly Kayit[]): number => Math.round(l.reduce((t, x) => t + Number(x['miktar']), 0) * 1000) / 1000;
async function stok(k: Kol, m: Mal) {
  const c = await k.oku(DEPO, `/stok/malzemeler/${String(m.id)}`);
  const satirlar = dizi(c, 'bakiyeler');
  return {
    depoda: topla(satirlar.filter((x) => x['konumId'] === m.konumId)), baska: topla(satirlar.filter((x) => x['konumId'] !== m.konumId)),
    gozde: (konumId: number): number => topla(satirlar.filter((x) => x['konumId'] === konumId)),
    toplam: topla(satirlar), eksi: satirlar.filter((x) => Number(x['miktar']) < 0).length, ayrilan: topla(dizi(c, 'rezerveler')),
  };
}
const hareketler = async (k: Kol, m: Mal): Promise<Kayit[]> => dizi(await k.oku(DEPO, `/stok/hareketler?malzemeId=${String(m.id)}&sayfaBoyu=200`), 'satirlar');
const cikis = (m: Mal, miktar: string, ek: Kayit = {}): Kayit => ({ malzemeId: m.id, konumId: m.konumId, partiId: m.partiId, miktar, cikisNedeni: 'diger', ...ek });

// Defter: giriş + sayım fazlası - çıkış - sayım eksiği. Taşıma ve geri alınan taşıma toplamı değiştirmez.
async function defter(k: Kol, m: Mal, toplam: number): Promise<void> {
  const h = await hareketler(k, m);
  const tur = (ad: string): number => topla(h.filter((x) => x['tur'] === ad));
  const s = await stok(k, m);
  const yolda = dizi(await k.oku(DEPO, '/stok/teslim-kutusu'), 'gonderdiklerim').filter((t) => t['malzemeId'] === m.id && t['durum'] === 'yolda').length;
  await k.denk(DEPO, 'stok hareketlerin toplamına eşit; eksi ve yolda kalan yok', { toplam, defter: toplam, eksi: 0, yolda: 0 },
    { toplam: s.toplam, defter: Math.round((tur('giris') + tur('sayim_fazla') - tur('cikis') - tur('sayim_eksik')) * 1000) / 1000, eksi: s.eksi, yolda });
}

const sayim: Is = async (k, a) => {
  const m = await mal(a);
  const ilk = (await hareketler(k, m)).length;
  const govde = (sayilanMiktar: string): Kayit => ({ konumId: m.konumId, satirlar: [{ malzemeId: m.id, partiId: m.partiId, sayilanMiktar }] });
  const say = async (ad: string, miktar: string): Promise<Kayit> => {
    // Fark onaya gitmezse ret ve onay adımları boşuna geçerdi.
    await k.denk(DEPO, 'sayım farkı stoğa yazılmaz, onaya gider', { onayaGiden: 1, farkSayisi: 0 }, await k.iste(DEPO, ad, 'POST', '/stok/sayim', govde(miktar)));
    const f = dizi(await k.oku(MUDUR, '/stok/sayim-farklari'), 'farklar').find((x) => x['malzemeId'] === m.id && x['durum'] === 'bekliyor');
    if (f === undefined) throw new Yarim('bekleyen sayım farkı listede yok');
    return f;
  };
  const adres = (f: Kayit, komut: string): string => `/stok/sayim-farklari/${String(sayi(f, 'id'))}/${komut}`;
  const BAGLANMIS = /karara bağlanmış/;

  const f1 = await say('100 kg\'lık gözü 92 say', '92');
  await k.red(DEPO, 'karar beklerken aynı gözü yeniden saymayı dene', '/stok/sayim', govde('92'), /onay bekleyen sayım farkı var/);
  await k.red(MUDUR, 'farkı nedensiz reddetmeyi dene', adres(f1, 'reddet'), { surum: sayi(f1, 'surum'), neden: '' }, /Red nedeni yazın/);
  await k.iste(MUDUR, 'farkı reddet', 'POST', adres(f1, 'reddet'), { surum: sayi(f1, 'surum'), neden: 'BNZ-YENIDEN' });
  await k.denk(DEPO, 'reddedilen fark stoğu değiştirmez', { depoda: 100, yeniHareket: 0 }, { depoda: (await stok(k, m)).depoda, yeniHareket: (await hareketler(k, m)).length - ilk });
  await k.red(MUDUR, 'reddedilen farkı onaylamayı dene', adres(f1, 'onayla'), { surum: sayi(f1, 'surum') + 1 }, BAGLANMIS);

  const f2 = await say('gözü yeniden 92 say', '92');
  await k.red(DEPO, 'sayan depocuyla onaylamayı dene', adres(f2, 'onayla'), { surum: sayi(f2, 'surum') }, /yetki/i);
  await k.biri(MUDUR, 'farkı iki yetkili aynı anda onaylar: biri yazılır', [MUDUR, YONETICI], adres(f2, 'onayla'), { surum: sayi(f2, 'surum') }, BAGLANMIS);
  const eksik = (await hareketler(k, m)).filter((x) => x['tur'] === 'sayim_eksik');
  await k.denk(DEPO, 'onaylanan fark bir kez düşer', { depoda: 92, hareket: 1, miktar: 8 }, { depoda: (await stok(k, m)).depoda, hareket: eksik.length, miktar: topla(eksik) });

  // 92 - 10 çıkış - 2 sayım farkı = 80; onay sayılan 90'ı yazmaz.
  const f3 = await say('gözü 90 say', '90');
  await k.iste(DEPO, 'karar beklerken 10 kg çıkar', 'POST', '/stok/cikis', cikis(m, '10'));
  await k.iste(MUDUR, 'bekleyen farkı onayla', 'POST', adres(f3, 'onayla'), { surum: sayi(f3, 'surum') });
  await k.denk(DEPO, 'onay aradaki çıkışı silmez', { depoda: 80 }, await stok(k, m));

  const f4 = await say('gözü 75 say', '75');
  let onaylandi = false;
  const bir = await k.b.adim(MUDUR, 'aynı farkı biri onaylar, öteki reddeder: biri yazılır', async () => {
    const c = await Promise.all([
      k.b.rol(MUDUR).istek('POST', `/api${adres(f4, 'onayla')}`, { surum: sayi(f4, 'surum') }),
      k.b.rol(YONETICI).istek('POST', `/api${adres(f4, 'reddet')}`, { surum: sayi(f4, 'surum'), neden: 'BNZ-RET' }),
    ]);
    onaylandi = c[0]?.durum === 200;
    const oteki = c.filter((x) => x.durum !== 200);
    const dogru = oteki.length === 1 && oteki[0]?.durum === 409 && BAGLANMIS.test(JSON.stringify(oteki[0].govde));
    return { yontem: 'POST', yol: `/api${adres(f4, 'onayla')}`, beklenen: `bir 200, bir 409 ${BAGLANMIS.source}`, gelen: `${c.map((x) => String(x.durum)).join(', ')} ${JSON.stringify(oteki[0]?.govde ?? null).slice(0, 200)}`, ...(dogru ? {} : { sonuc: 'dustu' as const }) };
  });
  if (!bir) throw new Yarim('onay ve ret aynı anda', true);
  const son = onaylandi ? 75 : 80;
  await k.denk(DEPO, 'stok yazılan karara uyar', { depoda: son }, await stok(k, m));
  await defter(k, m, son);
};

const tasima: Is = async (k, a) => {
  const m = await mal(a);
  const goz = async (): Promise<number> => sayi(kayit(await k.iste(MUDUR, 'depo gözü aç', 'POST', '/stok/konumlar', { tur: 'depo_zemini', kod: a.kod('gz'), ad: null }))['konum'], 'id');
  const [b, c, d] = [await goz(), await goz(), await goz()] as const;
  const tasi = async (ad: string, kaynakKonumId: number, hedefKonumId: number, miktar: string): Promise<number> => {
    const no = (kayit(await k.iste(DEPO, ad, 'POST', '/stok/tasima', { malzemeId: m.id, partiId: m.partiId, kaynakKonumId, hedefKonumId, miktar }))['hareketIdler'] as unknown[] | undefined)?.[0];
    if (typeof no !== 'number') throw new Yarim('taşıma cevabında hareket yok');
    return no;
  };
  const dagilim = async (): Promise<Kayit> => { const s = await stok(k, m); return { a: s.depoda, b: s.gozde(b), c: s.gozde(c), d: s.gozde(d), toplam: s.toplam, eksi: s.eksi }; };
  const geriAl = (h: number): string => `/stok/hareketler/${String(h)}/geri-al`;
  const otuz = await tasi('30 kg\'ı B\'ye taşı', m.konumId, b, '30');
  const on = await tasi('10 kg\'ı yanlışlıkla C\'ye taşı', m.konumId, c, '10');
  await k.denk(DEPO, 'taşınan yer değiştirir, toplam aynı', { a: 60, b: 30, c: 10, d: 0, toplam: 100 }, await dagilim());
  await k.red(MUDUR, 'elle taşımayı "başka yere" almayı dene', `/stok/hareketler/${String(on)}/baska-yere`, { hedef: { konumId: d }, gerekce: 'BNZ-YER', kaynakKimligi: randomUUID() }, /Yalnız Kayıtlar sayfasından/);
  await k.red(DEPO, 'depocuyla geri almayı dene', geriAl(on), {}, /yetki/i);
  await k.iste(MUDUR, 'yanlış taşımayı geri al', 'POST', geriAl(on), {});
  await tasi('10 kg\'ı doğru yere, D\'ye taşı', m.konumId, d, '10');
  await k.iste(MUDUR, '30 kg\'lık taşımayı geri al', 'POST', geriAl(otuz), {});
  await k.red(MUDUR, 'aynı taşımayı ikinci kez geri almayı dene', geriAl(otuz), {}, /zaten geri alındı/);
  await k.denk(DEPO, 'geri alınan yerine döner', { a: 90, b: 0, c: 0, d: 10, toplam: 100, eksi: 0 }, await dagilim());

  const yirmi = await tasi('20 kg\'ı B\'ye taşı', m.konumId, b, '20');
  await tasi('15\'ini C\'ye ilerlet', b, c, '15');
  await k.red(MUDUR, 'ilerlemiş malın ilk taşımasını geri almayı dene', geriAl(yirmi), {}, /Yetersiz stok\. Mevcut: 5/);
  await k.denk(DEPO, 'reddedilen geri alma bir şey yazmaz', { a: 70, b: 5, c: 15, d: 10, toplam: 100, eksi: 0 }, await dagilim());
  await defter(k, m, 100);
};

const ayirma: Is = async (k, a) => {
  const ist = await a.istasyonlar(['ayir']);
  const parca = await a.parca(ist);
  const m: Mal = { id: parca.hammaddeNo, ...await a.malzemeGelsin(parca.hammaddeNo, GELEN_ADET) };
  // 16 adet, adedi 2,5 kg: 40 kg ister. "Stoktan ayır" işaretiyle açılan emir hemen ayırır.
  const emirId = sayi(await k.iste(PLANLAMA, 'stoktan ayırarak emir aç', 'POST', `/rota/revizyonlar/${String(parca.revId)}/emre-kopyala`,
    { adet: 16, teslim: gunEkle(a.bugun, 20), stoktanRezerve: true, projeId: null, emirTuru: 'stok' }), 'uretimEmriId');
  // Açık kalan emir sonraki girişi de kendine ayırırdı.
  try {
    await k.denk(DEPO, 'emrin 40 kg\'ı ayrıldı, stok yerinde', { depoda: 100, ayrilan: 40 }, await stok(k, m));
    await k.red(DEPO, 'ayrılmamıştan fazlasını çıkarmayı dene', '/stok/cikis', cikis(m, '70'), /ayrılmamış 60 var/);
    await k.red(MUDUR, 'eksi onayıyla da çıkarmayı dene', '/stok/cikis', cikis(m, '70', { eksiOnay: true }), /ayrılmamış 60 var/);
    await k.denk(DEPO, 'reddedilen çıkış stoğu değiştirmez', { depoda: 100, ayrilan: 40 }, await stok(k, m));
    await k.iste(DEPO, 'ayırmayı kaldır', 'POST', '/stok/rezerve-kaldir', { malzemeId: m.id, statuId: null, uretimEmriId: emirId, neden: 'BNZ-BASKA-IS' });
    await k.red(MUDUR, 'kaldırılmış ayırmayı yeniden kaldırmayı dene', '/stok/rezerve-kaldir', { malzemeId: m.id, statuId: null, uretimEmriId: emirId, neden: 'BNZ' }, /ayrılmış malzeme yok/);
    await k.iste(DEPO, 'ayırma kalkınca 70 kg çıkar', 'POST', '/stok/cikis', cikis(m, '70'));
    await k.denk(DEPO, 'kalan 30, ayrılan yok', { depoda: 30, ayrilan: 0, eksi: 0 }, await stok(k, m));
  } finally {
    const surum = sayi(kayit(await k.oku(PLANLAMA, `/adimli-emirler/${String(emirId)}`))['emir'], 'surum');
    await k.iste(MUDUR, 'emri iptal et', 'POST', `/adimli-emirler/${String(emirId)}/iptal`, { surum });
  }
  await defter(k, m, 30);
};

const sepet: Is = async (k, a) => {
  const [ist] = await a.istasyonlar(['sepet']);
  const m = await mal(a);
  const n = await mal(a);
  const ekle = async (x: Mal, miktar: string): Promise<Kayit> => {
    const satir = dizi(await k.iste(DEPO, 'sepete ekle', 'POST', '/stok/sepet/satir-ekle', { malzemeId: x.id, miktar, kaynakKonumId: x.konumId, partiId: x.partiId, hedef: { istasyonId: ist?.id } }), 'satirlar')
      .find((s) => s['malzemeId'] === x.id);
    if (satir === undefined) throw new Yarim('eklenen satır sepette yok');
    return satir;
  };
  const satir = (s: Kayit, komut: string): string => `/stok/sepet/satirlar/${String(sayi(s, 'id'))}/${komut}`;
  const sm = await ekle(m, '25');
  const sn = await ekle(n, '5');
  await k.red(MUDUR, 'başkasının sepetini değiştirmeyi dene', satir(sm, 'degistir'), { miktar: '1' }, /Sepet satırı bulunamadı/);
  await k.iste(DEPO, '25\'i 20\'ye indir', 'POST', satir(sm, 'degistir'), { miktar: '20' });
  await k.iste(DEPO, 'öteki satırı sil', 'POST', satir(sn, 'sil'));
  await k.denk(DEPO, 'sepet stoğu değiştirmez', { m: 100, n: 100 }, { m: (await stok(k, m)).depoda, n: (await stok(k, n)).depoda });
  const giden = dizi(await k.iste(DEPO, 'sepeti gönder', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: sayi(sm, 'id') }], kaynakKimligi: randomUUID() }), 'teslimler');
  await k.denk(DEPO, 'gönderilen alınana kadar yerinde durur', { teslim: 1, depoda: 100, baska: 0 }, { teslim: giden.length, ...await stok(k, m) });
  await k.red(MUDUR, 'yoldakini de çıkarmayı dene', '/stok/cikis', cikis(m, '81', { eksiOnay: true }), /80 serbest var \(20 yolda\)/);
  const t = dizi(await k.oku(DEPO, '/stok/teslim-kutusu'), 'gonderdiklerim').find((x) => x['malzemeId'] === m.id);
  const al = `/stok/teslimler/${String(sayi(t, 'id'))}/teslim-al`;
  await k.iste(OPERATOR, 'istasyonda teslim al', 'POST', al, { surum: sayi(t, 'surum'), alinan: '20' });
  await k.denk(DEPO, 'alınan istasyona geçer', { depoda: 80, baska: 20, toplam: 100 }, await stok(k, m));
  await k.red(OPERATOR, 'aynı teslimi ikinci kez almayı dene', al, { surum: sayi(t, 'surum') + 1, alinan: '20' }, /Teslim alındı/);
  await defter(k, m, 100);
  await defter(k, n, 100);
};

const istek: Is = async (k, a) => {
  const [ist] = await a.istasyonlar(['istek']);
  const m = await mal(a);
  const istekler = async (): Promise<Kayit[]> => dizi(await k.oku(DEPO, '/stok/malzeme-istekleri?sayfaBoyu=200'), 'satirlar').filter((x) => x['malzemeId'] === m.id);
  const ac = async (): Promise<Kayit> => kayit(kayit(await k.iste(OPERATOR, 'istasyona 25 kg iste', 'POST', '/stok/malzeme-istekleri/ac',
    { malzemeId: m.id, miktar: '25', istasyonId: ist?.id, not: null, kaynakKimligi: randomUUID() }))['istek']);
  const hali = async (i: Kayit): Promise<Kayit> => {
    const g = kayit(kayit(await k.oku(DEPO, `/stok/malzeme-istekleri/${String(sayi(i, 'id'))}`))['istek']);
    return { durum: g['durum'], karsilanan: g['karsilanan'] === null ? null : Number(g['karsilanan']), surum: g['surum'] };
  };
  const govde = (i: Kayit): Kayit => ({ malzemeId: m.id, miktar: '25', partiId: m.partiId, statuId: null, kaynak: { konumId: m.konumId }, hedef: { istasyonId: ist?.id }, istekId: sayi(i, 'id'), not: null, kaynakKimligi: randomUUID() });
  const ver = async (i: Kayit): Promise<Kayit> => kayit(kayit(await k.iste(DEPO, 'isteği gönder', 'POST', '/stok/teslimler/gonder', govde(i)))['teslim']);
  const al = (t: Kayit, komut: string): string => `/stok/teslimler/${String(sayi(t, 'id'))}/${komut}`;

  const i1 = await ac();
  await k.iste(DEPO, 'isteği hazırla', 'POST', `/stok/malzeme-istekleri/${String(sayi(i1, 'id'))}/hazirla`, { surum: sayi(i1, 'surum') });
  const t1 = await ver(i1);
  await k.red(DEPO, 'tamamı yoldaki isteğe yeniden göndermeyi dene', '/stok/teslimler/gonder', govde(i1), /tamamı yolda ya da alındı/);
  await k.iste(OPERATOR, 'geleni reddet', 'POST', al(t1, 'reddet'), { surum: sayi(t1, 'surum'), neden: 'BNZ-YANLIS' });
  await k.denk(DEPO, 'reddedilen depoda kalır, istek açık durur', { depoda: 100, baska: 0, durum: 'hazirlaniyor', karsilanan: null }, { ...await stok(k, m), ...await hali(i1) });
  const t2 = await ver(i1);
  await k.iste(OPERATOR, 'yeniden geleni al', 'POST', al(t2, 'teslim-al'), { surum: sayi(t2, 'surum'), alinan: '25' });
  await k.denk(DEPO, 'alınan istek kapanır', { depoda: 75, baska: 25, durum: 'teslim', karsilanan: 25 }, { ...await stok(k, m), ...await hali(i1) });

  const i2 = await ac();
  const t3 = await ver(i2);
  await k.iste(OPERATOR, '25 yerine 10 al', 'POST', al(t3, 'teslim-al'), { surum: sayi(t3, 'surum'), alinan: '10' });
  await k.denk(DEPO, 'eksik alınan kadar düşer', { depoda: 65, baska: 35, durum: 'teslim', karsilanan: 10 }, { ...await stok(k, m), ...await hali(i2) });
  const acik = async (): Promise<Kayit[]> => (await istekler()).filter((x) => x['durum'] === 'acik' || x['durum'] === 'hazirlaniyor');
  const kalan = await acik();
  await k.denk(DEPO, 'eksik kalan 15 için yeni istek açılır', { adet: 1, miktar: 15 }, { adet: kalan.length, miktar: topla(kalan) });
  await k.iste(DEPO, 'kalan isteği iptal et', 'POST', `/stok/malzeme-istekleri/${String(sayi(kalan[0], 'id'))}/iptal-et`, { surum: sayi(kalan[0], 'surum') });
  await k.denk(DEPO, 'açık istek kalmaz', { adet: 0 }, { adet: (await acik()).length });
  await defter(k, m, 100);
};

const malKabulTaslagi: Is = async (k, a) => {
  const oku = async (): Promise<Kayit | null> => {
    const t = kayit(await k.oku(DEPO, '/stok/mal-kabul-taslagi'))['taslak'];
    if (t === undefined) throw new Yarim('cevapta taslak yok');
    return t === null ? null : kayit(t);
  };
  // Taslak kişi başına tektir; başkasından kalan silinmez.
  if ((await oku()) !== null) { k.b.denenmedi(DEPO, 'mal kabul taslağı', 'Depocunun açık taslağı var; başkasının taslağı silinmez.'); return; }
  const id = await a.kart('hammadde');
  const etiket = a.kod('tp').slice(0, 30);
  const satir = { malzemeId: id, miktar: '100', parti: { tedarikciPartiNo: etiket, dokumNo: null, sertifikaNo: null } };
  const govde = { tur: 'diger', irsaliye: 'BNZ-TASLAK', satirlar: [satir] };
  const kaydet = async (ad: string, surum: number | null): Promise<number> => sayi(await k.iste(DEPO, ad, 'POST', '/stok/mal-kabul-taslagi/kaydet', { govde, surum }), 'surum');
  const toplam = async (): Promise<Kayit> => ({ toplam: topla(dizi(await k.oku(DEPO, `/stok/malzemeler/${String(id)}`), 'bakiyeler')) });
  try {
    const s1 = await kaydet('mal kabul taslağı kaydet', null);
    const s2 = await kaydet('taslağı güncelle', s1);
    await k.red(DEPO, 'eski sayfadan taslağın üstüne yazmayı dene', '/stok/mal-kabul-taslagi/kaydet', { govde, surum: s1 }, /değiş/);
    await k.denk(DEPO, 'taslak stoğa yazmaz', { toplam: 0 }, await toplam());
    await k.iste(DEPO, 'taslağı sil', 'POST', '/stok/mal-kabul-taslagi/sil', { surum: s2 });
    await k.denk(DEPO, 'silinen taslak kalmaz', { var: false }, { var: (await oku()) !== null });
    await kaydet('yeni taslak kaydet', null);
    await k.iste(DEPO, 'taslaktan mal kabul et', 'POST', '/stok/mal-kabul', { tur: 'diger', irsaliyeNo: a.kod('irs').slice(0, 30), satirlar: [satir], taslakSil: true });
    await k.denk(DEPO, 'stok kabulde bir kez artar, taslak kapanır', { toplam: 100, var: false }, { ...await toplam(), var: (await oku()) !== null });
  } finally {
    const kalan = await oku();
    if (kalan !== null) await k.iste(DEPO, 'kalan taslağı sil', 'POST', '/stok/mal-kabul-taslagi/sil', { surum: sayi(kalan, 'surum') });
  }
};

export default senaryo({
  ad: 'depo-gunu',
  roller: [DEPO, MUDUR, YONETICI, OPERATOR, PLANLAMA, KALITE],
  sonAdim: () => SON_ADIM,
  async kos(b) {
    await kollariKos(b, DEPO, SON_ADIM, [
      ['sayim', atolyeli(sayim)], ['tasima', atolyeli(tasima)], ['ayirma', atolyeli(ayirma)], ['sepet', atolyeli(sepet)],
      ['istek', atolyeli(istek)], ['taslak', atolyeli(malKabulTaslagi)],
    ]);
  },
});
