import type { Hesap } from '../../hesaplar.ts';
import type { FinansDurumu } from './finans-durumu.ts';
import type { Baglam, Islem, Istek } from './islemler.ts';
import { eleman, kat, metin } from './secim.ts';
import type { Secim } from './secim.ts';

// Muhasebecinin parayla yaptıkları: tahsilat ve ödeme, çek, virman, ay kilidi, eşiği aşan ödemenin onayı. Yalnız finans dizilerinde
// çekilir (`finans-dunyasi.ts`).
const MUHASEBE: Hesap = 'ornek.muhasebe';
const MUDUR: Hesap = 'ornek.mudur';
const YONETICI: Hesap = 'ornek.yonetici';
const NEDEN = 'ORN zorlama koşusu';
const YONLER = ['gelir', 'gider'] as const;

const istek = (yol: string, govde: unknown, hesap: Hesap = MUHASEBE): Istek => ({ hesap, yontem: 'POST', yol: `/api/finans/${yol}`, govde });
export const oncekiAy = (bugun: string): string => { const d = new Date(`${bugun.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
// Üçte biri geçen aya yazılır ki ay kilidiyle karşılaşsın.
const gun = (bugun: string, n: number): string => (n % 3 === 0 ? `${oncekiAy(bugun)}-20` : bugun);
const kurus = (x: number): number => Math.round(x * 100) / 100;
// Kalanın tamamı, yarısı, bir kuruş fazlası; sonra onay eşiğinin (10.000) altı ve üstü.
const TUTARLAR: readonly ((kalan: number) => number)[] = [(k) => k, (k) => k / 2, (k) => k + 0.01, () => 6000, () => 12_000, () => 0.01, (k) => k / 3];
const tutar = (kalan: number, n: number): number => Math.max(0.01, kurus((TUTARLAR[n % TUTARLAR.length] ?? ((k) => k))(kalan)));

type Kur = (f: FinansDurumu, s: Secim, b: Baglam) => Istek | null;
const para = (ad: string, uc: string, agirlik: number, kur: Kur): Islem => ({ ad, uc: `POST /finans/${uc}`, agirlik, istek: (b, s) => (b.d.finans === null ? null : kur(b.d.finans, s, b)) });
const acikBelge = (f: FinansDurumu, yon: string, n: number) => kat(f.belgeler.filter((x) => x.yon === yon && x.kalan > 0), n);
const hesabi = (f: FinansDurumu, tur: string) => f.hesaplar.find((h) => h.tur === tur) ?? null;
const cekKomutu = (ad: string, komut: string, agirlik: number, durumlar: readonly string[], yon: string | null, ek: (f: FinansDurumu, s: Secim, b: Baglam) => Record<string, unknown> = () => ({})): Islem =>
  para(ad, `cekler/:id/${komut}`, agirlik, (f, s, b) => {
    // Onda birinde durumu uymayan çek de denenir: reddi de sınanır.
    const c = kat(f.cekler.filter((x) => eleman(s, 3) % 10 === 0 || ((yon === null || x.yon === yon) && durumlar.includes(x.durum))), eleman(s, 0));
    return c === null ? null : istek(`cekler/${metin(c.id)}/${komut}`, { surum: c.surum, ...ek(f, s, b) });
  });
const bankaya = (f: FinansDurumu, s: Secim, b: Baglam): Record<string, unknown> => ({ hesapId: hesabi(f, 'banka')?.id, tarih: gun(b.bugun, eleman(s, 1)) });
const odemeGovdesi: (f: FinansDurumu, s: Secim, b: Baglam) => Record<string, unknown> | null = (f, s, b) => {
  const n = eleman(s, 0);
  const yon = YONLER[n % 2] ?? 'gelir';
  const h = hesabi(f, n % 4 < 2 ? 'kasa' : 'banka');
  if (h === null) return null;
  const belge = eleman(s, 1) % 4 === 0 ? null : acikBelge(f, yon, eleman(s, 1));
  const t = tutar(belge?.kalan ?? 1000, eleman(s, 2));
  return {
    yon, firmaId: f.firmaId, tarih: gun(b.bugun, eleman(s, 3)), yontem: h.tur === 'kasa' ? 'nakit' : 'banka', hesapId: h.id, tutar: t, aciklama: NEDEN,
    dagitimlar: belge === null ? [] : [{ belgeId: belge.id, belgeTutari: Math.min(t, eleman(s, 1) % 7 === 0 ? t : belge.kalan) }],
  };
};
const iptal = (ad: string, yol: string, liste: (f: FinansDurumu) => readonly { id: number; surum?: number }[], ek: Record<string, unknown> = {}, agirlik = 3): Islem =>
  para(ad, `${yol}/:id/iptal`, agirlik, (f, s) => {
    const x = kat(liste(f), eleman(s, 0));
    return x === null ? null : istek(`${yol}/${metin(x.id)}/iptal`, { ...(x.surum === undefined ? {} : { surum: x.surum }), ...ek });
  });
const onayKomutu = (ad: string, komut: string, agirlik: number, durum: string, hesap: Hesap, ek: Record<string, unknown> = {}): Islem =>
  para(ad, `onay-talepleri/:id/${komut}`, agirlik, (f, s) => {
    const t = kat(f.onaylar.filter((x) => x.durum === durum), eleman(s, 0));
    return t === null ? null : istek(`onay-talepleri/${metin(t.id)}/${komut}`, { surum: t.surum, ...ek }, hesap);
  });

export const FINANS_ISLEMLERI: readonly Islem[] = [
  para('belge-kes', 'belgeler/ekle', 4, (f, s, b) => {
    const yon = YONLER[eleman(s, 0) % 2] ?? 'gelir';
    const t = gun(b.bugun, eleman(s, 1));
    return istek('belgeler/ekle', { yon, tur: 'fatura', kategori: yon === 'gelir' ? 'urun_satisi' : 'mal_alimi', firmaId: f.firmaId, belgeTarihi: t, vade: t, tutar: tutar(3000.33, eleman(s, 2)), kdvOrani: [20, 10, 0][eleman(s, 3) % 3], aciklama: NEDEN });
  }),
  iptal('belge-iptal', 'belgeler', (f) => f.belgeler, { neden: NEDEN }, 2),
  para('odeme-yaz', 'odemeler/ekle', 14, (f, s, b) => { const g = odemeGovdesi(f, s, b); return g === null ? null : istek('odemeler/ekle', g); }),
  para('odeme-dagit', 'odemeler/:id/dagit', 5, (f, s, b) => {
    const o = kat(f.odemeler.filter((x) => x.kalan > 0), eleman(s, 0));
    const belge = o === null ? null : acikBelge(f, o.yon, eleman(s, 1));
    return o === null || belge === null ? null : istek(`odemeler/${metin(o.id)}/dagit`, { tarih: gun(b.bugun, eleman(s, 3)), dagitimlar: [{ belgeId: belge.id, belgeTutari: tutar(Math.min(o.kalan, belge.kalan), eleman(s, 2)) }] });
  }),
  iptal('odeme-iptal', 'odemeler', (f) => f.odemeler, { neden: NEDEN }, 5),
  iptal('dagitim-iptal', 'dagitimlar', (f) => f.dagitimlar),
  para('mahsup-yaz', 'mahsuplar/ekle', 3, (f, s, b) => {
    const satis = acikBelge(f, 'gelir', eleman(s, 0));
    const alis = acikBelge(f, 'gider', eleman(s, 1));
    return satis === null || alis === null ? null : istek('mahsuplar/ekle', { firmaId: f.firmaId, satisBelgeId: satis.id, alisBelgeId: alis.id, satisTutari: tutar(Math.min(satis.kalan, alis.kalan), eleman(s, 2)), tarih: gun(b.bugun, eleman(s, 3)) });
  }),
  iptal('mahsup-iptal', 'mahsuplar', (f) => f.mahsuplar, {}, 2),
  para('cek-yaz', 'cekler/ekle', 7, (f, s, b) => {
    const yon = (['alinan', 'verilen'] as const)[eleman(s, 0) % 2] ?? 'alinan';
    const belge = eleman(s, 1) % 3 === 0 ? null : acikBelge(f, yon === 'alinan' ? 'gelir' : 'gider', eleman(s, 1));
    const t = tutar(belge?.kalan ?? 2500, eleman(s, 2));
    const d = gun(b.bugun, eleman(s, 3));
    return istek('cekler/ekle', { yon, tur: eleman(s, 0) % 5 === 0 ? 'senet' : 'cek', firmaId: f.firmaId, banka: 'BNZ Bank', seriNo: b.kimlik('cek').slice(-40), duzenlemeTarihi: d, vade: b.bugun, tutar: t,
      dagitimlar: belge === null ? [] : [{ belgeId: belge.id, belgeTutari: Math.min(t, belge.kalan) }] });
  }),
  cekKomutu('cek-tahsile-ver', 'tahsile-ver', 2, ['portfoy'], 'alinan'),
  cekKomutu('cek-tahsil', 'tahsil', 4, ['portfoy', 'tahsilde'], 'alinan', bankaya),
  cekKomutu('cek-odendi', 'odendi', 3, ['bekliyor'], 'verilen', bankaya),
  cekKomutu('cek-ciro', 'ciro', 4, ['portfoy'], 'alinan', (f, s, b) => {
    const belge = acikBelge(f, 'gider', eleman(s, 1));
    return { firmaId: f.firmaId, tarih: gun(b.bugun, eleman(s, 2)), dagitimlar: belge === null || eleman(s, 1) % 2 === 0 ? [] : [{ belgeId: belge.id, belgeTutari: tutar(belge.kalan, eleman(s, 2)) }] };
  }),
  cekKomutu('cek-karsiliksiz', 'karsiliksiz', 3, ['portfoy', 'tahsilde', 'ciro'], 'alinan', (_f, s, b) => ({ tarih: gun(b.bugun, eleman(s, 1)) })),
  cekKomutu('cek-geri-al', 'geri-al', 4, ['tahsilde', 'tahsil', 'ciro', 'odendi', 'karsiliksiz'], null),
  cekKomutu('cek-iptal', 'iptal', 3, ['portfoy', 'bekliyor'], null, () => ({ neden: NEDEN })),
  para('virman-yaz', 'virmanlar/ekle', 5, (f, s, b) => {
    const [kaynak, hedef] = eleman(s, 0) % 2 === 0 ? [hesabi(f, 'kasa'), hesabi(f, 'banka')] : [hesabi(f, 'banka'), hesabi(f, 'kasa')];
    return kaynak === null || hedef === null ? null : istek('virmanlar/ekle', { kaynakHesapId: kaynak.id, hedefHesapId: hedef.id, tarih: gun(b.bugun, eleman(s, 1)), tutar: tutar(Math.max(kaynak.bakiye, 1), eleman(s, 2)), aciklama: NEDEN });
  }),
  iptal('virman-iptal', 'virmanlar', (f) => f.virmanlar),
  para('hesap-esitle', 'hesaplar/:id/esitle', 2, (f, s, b) => {
    const h = kat(f.hesaplar, eleman(s, 0));
    return h === null ? null : istek(`hesaplar/${metin(h.id)}/esitle`, { tarih: gun(b.bugun, eleman(s, 1)), gercekBakiye: kurus(h.bakiye + ([-10, 25.5, -h.bakiye, -h.bakiye - 1][eleman(s, 2) % 4] ?? 0)), neden: NEDEN });
  }),
  // Dörtte biri gerekçesiz gider: eksik kapanış maddesi varken reddi de sınanır.
  para('ay-kilitle', 'donem-kilitle', 3, (f, s, b) => (f.kilitliAylar.includes(oncekiAy(b.bugun)) ? null : istek('donem-kilitle', { donem: oncekiAy(b.bugun), ...(eleman(s, 0) % 4 === 3 ? {} : { neden: NEDEN }) }))),
  para('ay-ac', 'donem-ac', 2, (f, s) => { const ay = kat(f.kilitliAylar, eleman(s, 0)); return ay === null ? null : istek('donem-ac', { donem: ay, neden: NEDEN }, YONETICI); }),
  // Eşiği aşan ödeme önce talep olur; talebi açan uygular, müdür karar verir.
  para('odeme-onayi-iste', 'onay-talepleri/ac', 6, (f, s, b) => {
    const g = odemeGovdesi(f, s, b);
    return g === null ? null : istek('onay-talepleri/ac', { tur: 'odeme', hedef: 'odeme:ekle', gerekce: NEDEN, govde: { ...g, yon: 'gider', dagitimlar: [], tutar: tutar(15_000, eleman(s, 2)) } });
  }),
  onayKomutu('onay-ver', 'onayla', 6, 'bekliyor', MUDUR),
  onayKomutu('onay-reddet', 'reddet', 1, 'bekliyor', MUDUR, { not: NEDEN }),
  onayKomutu('onayi-uygula', 'uygula', 6, 'onaylandi', MUHASEBE),
  onayKomutu('onaydan-vazgec', 'vazgec', 1, 'onaylandi', MUHASEBE),
];
