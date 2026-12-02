import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kapiliTur } from './isler.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import type { TxAcan } from './servis.ts';
import {
  ESKI_YARDIMCI_OKUMA_ILETISI, OKUMA_HATASI_BASLIGI, YARDIMCIDA_YOK_ILETISI, YONETIM_AKISLARI, gunlukSatiri, okumaHatasiIletisi, tanimsizOkumaIletisi, yonetimAkisi,
} from './kurallar.ts';

// 4154: okumada (GET) 5xx, zaman aşımı ve kopan bağlantı "okuma hatası"dır; yazmanın "sonucu bilinmiyor"u değişmez. Okuma ucunun 404'ü sürüm
// özeti paketle aynıysa "yardımcıda henüz yok" der. Köprü sahte fetch'le; Logo'ya ve ağa istek yok.

const YARDIMCI_500 = { success: false, logicalRef: 0, error: 'Yardımcıda beklenmeyen hata (SqlException); işlendiği bilinmiyor, yardımcı günlüğüne bakın.', validate: null };

function sahteFetch(cevap: (url: string, yontem: string) => Response | Error): { fetch: typeof fetch; istekler: { url: string; yontem: string }[] } {
  const istekler: { url: string; yontem: string }[] = [];
  const f = ((url: string | URL, init?: RequestInit) => {
    const yontem = init?.method ?? 'GET';
    istekler.push({ url: String(url), yontem });
    const c = cevap(String(url), yontem);
    return c instanceof Error ? Promise.reject(c) : Promise.resolve(c);
  }) as typeof fetch;
  return { fetch: f, istekler };
}
const iletisi = (r: object): string => ('ileti' in r && typeof r.ileti === 'string' ? r.ileti : '');
const json = (durum: number, govde: unknown): Response => new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });
const kopru = (f: typeof fetch, surum: string | null = 'ayni') =>
  kopruIstemcisiKur({ adres: 'http://127.0.0.1:1', anahtar: 'x' }, { fetch: f, yardimciSurumDurumu: () => surum });

describe('4154: okuma hatası iletisi', () => {
  test('okuma ucu 500: "okuma-hatasi", yardımcının hata türüyle; "işlenip işlenmediği bilinmiyor" denmez', async () => {
    const s = sahteFetch(() => json(500, YARDIMCI_500));
    const r = await kopru(s.fetch).belgeAra('salesOrder', 'ORN-SS-1', 30);
    assert.equal(r.tur, 'okuma-hatasi');
    assert.equal(iletisi(r), "Logo okuması başarısız: yardımcıda SqlException hatası. Logo'ya bir şey yazılmadı; ayrıntı yardımcı günlüğünde.");
    assert.deepEqual(s.istekler.map((i) => i.yontem), ['GET']);
  });

  test('hata türü yoksa durum kodu; 408 ve 429 da okuma hatasıdır', async () => {
    for (const durum of [500, 502, 408, 429]) {
      const r = await kopru(sahteFetch(() => json(durum, { success: false, error: 'x' })).fetch).cariListesiOku();
      assert.deepEqual(r, { tur: 'okuma-hatasi', ileti: okumaHatasiIletisi({ durum, govde: null }) }, String(durum));
      assert.match(iletisi(r), new RegExp(`yardımcıda ${durum} hatası`));
    }
  });

  test('zaman aşımı ve kopan bağlantı okumada okuma hatası; hiç bağlanılamadıysa bugünkü gibi "ulaşılamadı"', async () => {
    const zaman = Object.assign(new Error('zaman'), { name: 'TimeoutError' });
    const r1 = await kopru(sahteFetch(() => zaman).fetch).cariListesiOku();
    assert.equal(r1.tur, 'okuma-hatasi');
    assert.match(iletisi(r1), /^Logo okuması başarısız: yardımcıda zaman aşımı hatası\./);
    const kopan = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
    const r2 = await kopru(sahteFetch(() => kopan).fetch).cariListesiOku();
    assert.deepEqual(r2.tur, 'okuma-hatasi');
    assert.match(iletisi(r2), /ECONNRESET hatası/);
    const yok = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    assert.equal((await kopru(sahteFetch(() => yok).fetch).cariListesiOku()).tur, 'ulasilamadi');
  });

  test('yazmada (POST) 500 ve zaman aşımı bugünkü gibi "belirsiz": işlenip işlenmediği bilinmiyor', async () => {
    const r = await kopru(sahteFetch(() => json(500, YARDIMCI_500)).fetch).malzemeEkle({ code: 'ORN-MLZ-1', name: 'ORN' } as never);
    assert.deepEqual(r, { tur: 'belirsiz', ileti: 'Köprü hata verdi (500); işlenip işlenmediği bilinmiyor.' });
    const zaman = Object.assign(new Error('zaman'), { name: 'TimeoutError' });
    const r2 = await kopru(sahteFetch(() => zaman).fetch).malzemeEkle({ code: 'ORN-MLZ-1', name: 'ORN' } as never);
    assert.equal(r2.tur, 'belirsiz');
    assert.match(iletisi(r2), /işlenip işlenmediği bilinmiyor/);
  });

  test('günlük satırı okuma hatasını olduğu gibi yazar ("Sonuç belirsiz" başlığı eklenmez)', () => {
    const ileti = okumaHatasiIletisi({ durum: 500, govde: YARDIMCI_500 });
    const g = gunlukSatiri('logo-liste-okumasi', { tur: 'okuma', akis: 'cari', sonuc: 'okuma-hatasi', ileti });
    assert.deepEqual([g?.sonuc, g?.ileti], ['hata', ileti]);
    assert.ok(ileti.startsWith(OKUMA_HATASI_BASLIGI));
    assert.doesNotMatch(g?.ileti ?? '', /belirsiz|bilinmiyor/);
  });
});

describe('4154: ara dönem, "yardımcıda henüz yok"', () => {
  const NOT_FOUND = { success: false, logicalRef: 0, error: 'Not found', validate: null };

  test('okuma ucunun 404 "Not found"u: sürüm özeti aynıysa ya da bilinmiyorsa "henüz yok", farklıysa ya da sürüm yoksa "eski sürüm"', async () => {
    for (const [surum, ileti] of [['ayni', YARDIMCIDA_YOK_ILETISI], [null, YARDIMCIDA_YOK_ILETISI], ['bilinmiyor', YARDIMCIDA_YOK_ILETISI], ['farkli', ESKI_YARDIMCI_OKUMA_ILETISI], ['eski', ESKI_YARDIMCI_OKUMA_ILETISI]] as const) {
      const r = await kopru(sahteFetch(() => json(404, NOT_FOUND)).fetch, surum).faturaListesiOku('satis', 0, '2026-01-01');
      assert.deepEqual(r, { tur: 'reddedildi', ileti }, String(surum));
      assert.equal(tanimsizOkumaIletisi(surum), ileti);
    }
    const g = gunlukSatiri('logo-fatura-listesi-okumasi', { tur: 'okuma', akis: 'fatura-listesi', sonuc: 'reddedildi', ileti: YARDIMCIDA_YOK_ILETISI });
    assert.equal(g?.ileti, YARDIMCIDA_YOK_ILETISI, '"Logo reddetti" eklenmez: reddeden Logo değil');
  });

  test('4154-2: fatura listesi ve cari hareketlerin ucu yardımcıda var; hiçbir akış "yardımcıda yok" işaretli değil', () => {
    assert.deepEqual(YONETIM_AKISLARI.filter((a) => a.yardimcidaYok === true).map((a) => a.anahtar), []);
  });

  test('işaretli akışın turu koşmaz ve veritabanına dokunmaz; iş "bekliyor" döner', async () => {
    const vt = { tx: () => { throw new Error('veritabanına gidilmemeli'); } } as unknown as TxAcan;
    let tur = 0;
    const kapi = { ...yonetimAkisi('cari-hareket')!, yardimcidaYok: true as const };
    const r = await kapiliTur(vt, 'logo-cari-hareket-okumasi', async () => { tur++; return { tur: 'bos' }; }, kapi);
    assert.equal(tur, 0);
    assert.match(JSON.stringify(r), /yardımcıda henüz yok/);
  });
});
