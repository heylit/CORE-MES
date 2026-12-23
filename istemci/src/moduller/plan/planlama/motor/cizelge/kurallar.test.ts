import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aralik } from '../harita/kurallar.ts';
import { derle, girdiKur, nedenMetni, planOku, plandanBitenler, simdiSaati } from '../kurallar.ts';
import { ornekCalisma } from '../ornek.ts';
import { nedenKisa } from '../atolye/kurallar.ts';
import { adaylar, adaySureleri, gunAcilimlari, gunBaslayanlar, gunCizelgesi, gunDondurmasiniKaldir, gunDonuk, gunNumarasi, gunuDondur, isIpucu, gunlukDagilim, ikincilAyrintisi, kapasitesizEnErken, kuyruk, kuyrukZamani, matris, matrisSutunlari, olcekCizelgesi, riskte, sabitleriKaldir, tezgahKuyrugu, tezgahSirasi, zamanCizelgesi } from './kurallar.ts';
import { ufukKur } from '../../ufuk-olcegi.ts';

import { planAni, saatiSabitle } from '../../test-saati.ts';

saatiSabitle(() => ornekCalisma());

// Beklenen değerler eski sayfanın (cerceve/planlama) aynı örnek kayıtla Çizelge'de çizdiği konumlardır (yüzde, üç basamak).
function kur() {
  const c = ornekCalisma(); const p = planOku(c); if (!p) throw new Error('plan yok');
  const cx = derle(girdiKur(c, plandanBitenler(c, p))); return { c, p, cx, now: simdiSaati(c) };
}
const yz = (v: number) => Number((v * 100).toFixed(3));

// Bu dosyanın beklenen değerleri 63 günlük ufukla kuruldu; testin konusu varsayılan ufuk değil (1681 b ile varsayılan 120 gün).
beforeEach(() => { ufukKur({ ufukGun: 63 }); });
afterEach(() => { ufukKur(null); });

describe('çizelge hesapları', () => {
  it('hafta: satır sırası, gün başlıkları, işler ve şimdi çizgisi eski çizelgeyle aynı', () => {
    const { c, p, cx, now } = kur();
    expect(tezgahSirasi(c.D, p, cx)).toEqual(['1', '2', '3', '4', '5', '@5']);
    const o = olcekCizelgesi(c, p, cx, 'hafta', aralik(now, 'hafta', 0), now);
    expect(o.basliklar.map((b) => [b.ad, yz(b.x), b.bugun])).toEqual([
      ['19.10 Pzt', 0, true], ['20.10 Sal', 14.286, false], ['21.10 Çar', 28.571, false], ['22.10 Per', 42.857, false],
      ['23.10 Cum', 57.143, false], ['24.10 Cmt', 71.429, false], ['25.10 Paz', 85.714, false],
    ]);
    expect(o.satirlar.map((s) => [s.etiket, s.isler.map((i) => [i.id, yz(i.x), yz(i.w), i.etiket])])).toEqual([
      ['1', [['3.10', 76.19, 1.188, null]]], ['2', []], ['3', [['2.20', 82.51, 17.49, '2']]], ['4', [['3.20', 77.378, 0.982, null]]], ['5', []], ['fason Ornek Fason Isil Islem', []],
    ]);
    expect(yz(o.simdi ?? -1)).toBe(4.762); expect(o.ufuk).toBeNull();
  });

  it('gün dondurma: o gün başlayan işler gün numarasıyla kilitlenir, elle sabite dokunulmaz; kaldırma yalnız o günün kilitlerini siler', () => {
    const { c, p, cx } = kur();
    const gNo = gunNumarasi(cx.now, 5);
    const ids = gunBaslayanlar(p, gNo).map((r) => r.id);
    expect(ids).toContain('3.10');
    expect(gunBaslayanlar(p, gNo).every((r) => r.S >= gNo * 24 && r.S < gNo * 24 + 24)).toBe(true);
    const x = structuredClone(c); x.locks = { '3.10': { m: '1', S: 1 } };
    gunuDondur(x, p, gNo);
    expect(x.locks['3.10']).toEqual({ m: '1', S: 1 });
    for (const id of ids.filter((i) => i !== '3.10')) expect(x.locks[id]).toEqual({ m: p.ops[id]?.m, S: p.ops[id]?.S, gun: gNo });
    const y = structuredClone(c); y.locks = {};
    gunuDondur(y, p, gNo);
    expect(gunDonuk(y, gNo)).toBe(true); expect(gunDonuk(y, gNo + 1)).toBe(false);
    const g = gunCizelgesi(y, p, cx, 5, null, null);
    expect(g.gunler[5]?.dondu).toBe(true); expect(g.kilit.donukBu).toBe(ids.length);
    y.locks['x.1'] = { m: 'T', S: 1 };
    gunDondurmasiniKaldir(y, gNo);
    expect(y.locks).toEqual({ 'x.1': { m: 'T', S: 1 } });
  });

  it('sabitleri kaldır elle sabitleri siler, dondurulmuş günlerin kilitlerini korur', () => {
    const { c } = kur();
    const x = structuredClone(c); x.locks = { a: { m: '1', S: 1 }, b: { m: '1', S: 2, gun: 7 }, c: null };
    sabitleriKaldir(x);
    expect(x.locks).toEqual({ b: { m: '1', S: 2, gun: 7 } });
  });

  it('saatlik gün: ilk vardiyadan başlar (boş gece çizilmez); kapalı saatler, bloklar ve doluluk (3042)', () => {
    const { c, p, cx } = kur();
    const g = gunCizelgesi(c, p, cx, 5, '3.10', null);
    const s1 = g.satirlar[0]; const s3 = g.satirlar[2]; const s4 = g.satirlar[3];
    // Pencere 08:00-24:00: ilk vardiya 08:00'de açılır, son iş gece yarısına uzanır.
    expect([g.a % 24, g.saatler.map((x) => x.ad)]).toEqual([8, ['08', '10', '12', '14', '16', '18', '20', '22']]);
    expect(s1?.kapali.map((k) => [yz(k.x), yz(k.w)])).toEqual([[25, 3.125], [50, 50]]);
    expect(s1?.bloklar.map((b) => [b.id, yz(b.x), yz(b.w), b.secili])).toEqual([['3.10', 0, 12.473, true]]);
    expect([s1?.oran != null ? Math.round(s1.oran * 100) : null, s1?.isi, s1?.uygun]).toEqual([27, 1, true]);
    // En erken başlama (08:00) pencerenin başıdır; önünde boş şerit çizilmez.
    expect(s1?.erken).toBeNull();
    expect(s3?.bloklar.map((b) => [b.id, yz(b.x), yz(b.w), b.sag, b.gec, b.soluk])).toEqual([['2.20', 66.354, 33.646, true, true, true]]);
    expect([s4?.bloklar[0]?.id, yz(s4?.bloklar[0]?.x ?? 0), yz(s4?.bloklar[0]?.w ?? 0), Math.round((s4?.oran ?? 0) * 100), s4?.uygun]).toEqual(['3.20', 12.473, 10.307, 22, false]);
    expect(g.satirlar.map((s) => s.etiket)).toEqual(['1', '2', '3', '4', '5', 'Ornek Fason Isil Islem']);
    expect(g.gunler[5]?.ad).toBe('24.10 Cmt');
    expect(g.kilit).toMatchObject({ donukBu: 0, donukTum: 0, elle: 0 });
  });

  it('Siparişler merceği: gruplar, fason, işlerin saat konumu, ayar payı ve yıl başlıkları eski çizelgeyle aynı', () => {
    const { c, p, cx } = kur();
    const z = zamanCizelgesi(c, p, cx, 'hafta', '3');
    expect(z.px).toBe(10);
    expect(z.saat).toBe(240);
    expect(z.basliklar.map((b) => b.ad)).toEqual(['19.10 Pzt', '20.10 Sal', '21.10 Çar', '22.10 Per', '23.10 Cum', '24.10 Cmt', '25.10 Paz', '26.10 Pzt', '27.10 Sal', '28.10 Çar']);
    expect(z.gruplar.map((g) => [g.g, g.n, g.satirlar.map((s) => s.m)])).toEqual([['1', 1, ['1']], ['2', 1, ['2']], ['3', 1, ['3']], ['4', 1, ['4']], ['5', 1, ['5']]]);
    expect(z.fason.map((s) => [s.m, s.kod])).toEqual([['@5', 'Ornek Fason Isil Islem']]);
    const is = Object.fromEntries([...z.gruplar.flatMap((g) => g.satirlar), ...z.fason].flatMap((s) => s.isler).map((i) => [i.id, i]));
    // Eski sayfada 3.10 left 1280px, width 19.956px, --a 20.879%; 2.30 fasonda left 1840px, width 240px.
    expect([is['3.10']?.x, Number(((is['3.10']?.w ?? 0) * 10).toFixed(3)), Number(((is['3.10']?.ayar ?? 0) * 100).toFixed(3))]).toEqual([128, 19.956, 20.879]);
    expect([is['2.30']?.x, is['2.30']?.w, is['2.30']?.gec, is['2.30']?.soluk]).toEqual([184, 24, true, true]);
    expect(is['3.10']?.soluk).toBe(false);
    // Eski kapalı şerit: 0-8, 12-12,5, 20-20,5 saatleri (left 0/80px, 120/5px, 200/5px).
    expect(z.gruplar[0]?.satirlar[0]?.kapali.slice(0, 3)).toEqual([{ x: 0, w: 8 }, { x: 12, w: 0.5 }, { x: 20, w: 0.5 }]);
    const y = zamanCizelgesi(c, p, cx, 'yil', null);
    expect(y.basliklar.map((b) => b.ad)).toEqual(['Eki']);
    expect(y.cizgiler).toEqual([0, 168]);
    expect(y.termin).toBeNull();
  });
  it('ayrıntı: uygun tezgâh süresi, tezgâh kuyruğu ve neden eski panelle aynı', () => {
    const { c, p, cx } = kur();
    expect(adaylar(c, cx, '3.10').map((a) => [a.m, Number(a.sure?.toFixed(4))])).toEqual([['1', 1.9956]]);
    expect(adaylar(c, cx, '2.30')).toEqual([{ m: '@5', sure: null }]);
    expect(tezgahKuyrugu(p, '1').map((r) => r.id)).toEqual(['3.10']);
    const r = p.ops['3.10']; if (!r) throw new Error('iş yok');
    expect(nedenMetni(r)).toBe('Siparişin serbest bırakılma anını bekledi.');
    expect(nedenMetni({ ...r, why: { t: 'rota', o: 1, r: '2.10' } })).toBe('Önceki adım 2.10 ilk partisini bitirince örtüşmeli başladı.');
    expect(nedenMetni({ ...r, why: { t: 'kilit-oncul', r: '3.20' } })).toBe('Sonraki adım 3.20 kilitli; ona yetişecek en geç saate kondu.');
    expect(nedenMetni({ ...r, why: { t: 'kilit-oncul' } })).toBe('Sonraki adım kilitli; ona yetişecek en geç saate kondu.');
    expect(nedenMetni({ ...r, why: { t: 'kilit-oncul', r: '3.20', o: 1 } })).toBe('Sonraki adım 3.20 kilitli; bu adımı başka bir iş de beklediği için en erken saate kondu.');
    expect(nedenMetni({ ...r, why: null })).toBe('Bilinmiyor.');
    // 3335-3c: adıma bildirilen bekleme (malzeme yok, kişi yok) motorun nedenidir; iki yazısı da vardır.
    expect(nedenMetni({ ...r, why: { t: 'bekleme' } })).toBe('Adıma bildirilen beklemenin (malzeme yok, kişi yok) bitmesini bekledi.');
    expect(nedenKisa({ ...r, why: { t: 'bekleme' } })).toBe('bildirilen bekleme');
    expect(nedenMetni({ ...r, why: { t: 'kisi', r: '3.20' } })).toBe('Kişi başka istasyondaki 3.20 işini bitirince başladı.');
    expect(nedenMetni({ ...r, why: { t: 'kisi' } })).toBe('Kişi başka istasyondaki işini bitirince başladı.');
    expect(nedenKisa({ ...r, why: { t: 'kisi', r: '3.20' } })).toBe('kişi başka işte (3.20 bitişini bekliyor)');
    // 3538 b: süren işin arkasına kayan elle kilit.
    expect(nedenMetni({ ...r, why: { t: 'kilit-kaydi', r: '2.10', o: 14 } })).toBe('Kilitli: tezgâhta süren iş 2.10 uzadığı için kilidi onun bitişine taşındı.');
    expect(nedenMetni({ ...r, why: { t: 'kilit-kaydi' } })).toBe('Kilitli: tezgâhta süren iş uzadığı için kilidi onun bitişine taşındı.');
    expect(nedenKisa({ ...r, why: { t: 'kilit-kaydi', r: '2.10', o: 14 } })).toBe('kilit kaydırıldı');
  });

  it('kapasitesiz en erken: kayıttaki lbC; yoksa ya da sonlu değilse null', () => {
    const c = ornekCalisma();
    expect(kapasitesizEnErken(c, '2')).toBeNull();
    c.plan = { ...c.plan, dataVer: c.plan?.dataVer ?? 0, lbC: { 2: 201.5, 3: null, 4: 'x' } };
    expect([kapasitesizEnErken(c, '2'), kapasitesizEnErken(c, '3'), kapasitesizEnErken(c, '4'), kapasitesizEnErken(c, '5')]).toEqual([201.5, null, null, null]);
  });

  // Beklenenler eski sayfanın aynı veriyle çizdiği Kuyruk ve Matris'tir (sKanban, sMatris; hafta kırılımı zz5-olcek-her-yer). Bilinçli iki fark
  // SORU-P1c3'tedir: aynı gün bitişte saat (eski ":38") ve kişi kapasitesi kırılımın açık günleri kadar (eski haftada %36, %52).
  it('Kuyruk: sütun sırası, iş sayısı, doluluk, kartlar ve aralık dışı eski kanbanla aynı', () => {
    const { c, p, cx } = kur();
    const k = kuyruk(c, p, cx, 7);
    expect(k.map((s) => [s.m, s.n, Math.round(s.dolu * 100), s.sonra])).toEqual([['5', 0, 0, 1], ['3', 1, 0, 0], ['4', 1, 2, 0], ['1', 1, 2, 0], ['2', 0, 0, 0]]);
    expect(k.flatMap((s) => s.kartlar.map((x) => [x.id, x.k, x.ad, x.adet, x.durum, x.zaman, x.gec != null]))).toEqual([
      ['2.20', '20', 'Freze (CNC)', 50, 'sirada', 'Cmt 18:37 → Pzt 13:15', true],
      ['3.20', '20', 'Freze (CNC)', 30, 'sirada', 'Cmt 09:59 → 11:38', false],
      ['3.10', '10', 'Torna (CNC)', 30, 'sirada', 'Cmt 08:00 → 09:59', false],
    ]);
    expect(kuyruk(c, p, cx, 1).map((s) => s.n)).toEqual([0, 0, 0, 0, 0]);
    expect(kuyrukZamani(c.D, 10, 34)).toBe('Pzt 10:00 → Sal 10:00');
  });

  it('Matris: gün ve hafta kırılımında tezgâh, kişi ve sipariş hücreleri eski matrisle aynı', () => {
    const { c, p, cx } = kur();
    const v = gunlukDagilim(c, p, cx);
    const yaz = (m: ReturnType<typeof matris>) => [
      m.gruplar.flatMap((g) => g.satirlar.filter((s) => s.toplam !== '—').map((s) => [g.ad, s.ad, s.hucreler.map((h) => (h ? `${h.adet}${h.oran == null ? '' : `%${Math.round(h.oran * 100)}`}` : '')).join('|'), s.toplam])),
      m.toplamlar.join('|'), m.toplam,
    ];
    const gt = matris(c, p, cx, v, 'tezgah', 'gun', 7);
    expect(gt.sutunlar.map((s) => `${s.gun} ${s.tarih}${s.kapali ? '*' : ''}`)).toEqual(['Pzt 19.10', 'Sal 20.10', 'Çar 21.10', 'Per 22.10', 'Cum 23.10', 'Cmt 24.10', 'Paz 25.10*']);
    expect(gt.gruplar.map((g) => g.ad)).toEqual(['1', '2', '3', '4', '5']);
    expect(yaz(gt)).toEqual([[['1', '1', '|||||30%27|', '30'], ['4', '4', '|||||30%22|', '30']], '|||||60|', '60']);
    const gk = matris(c, p, cx, v, 'kisi', 'gun', 7);
    expect(yaz(gk)).toEqual([[[null, 'Örnek Operatör Bir', '|||||60%36|', '60']], '|||||60|', '60']);
    expect(gk.gruplar[0]?.satirlar.map((s) => s.ad).slice(0, 3)).toEqual(['Örnek Operatör Bir', 'Örnek Ayarcı Bir', 'Örnek Ayarcı İki']);
    expect([gk.bos?.ad, gk.bos?.toplam, gk.bos?.uyari]).toEqual(['Kişi atanamadı', '0', true]);
    const ht = matris(c, p, cx, v, 'tezgah', 'hafta', 7);
    expect(ht.sutunlar.map((s) => s.tarih)).toEqual(['19.10', '26.10', '02.11', '09.11', '16.11', '23.11', '30.11', '07.12', '14.12']);
    expect(yaz(ht)).toEqual([[['1', '1', '30%2||||||||', '30'], ['3', '3', '|50%6|||||||', '50'], ['4', '4', '30%2||||||||', '30'], ['5', '5', '|50%2|||||||', '50']], '60|100|||||||', '160']);
    expect(yaz(matris(c, p, cx, v, 'kisi', 'hafta', 7))[0]).toEqual([[null, 'Örnek Operatör Bir', '60%6|50%9|||||||', '110']]);
    const hs = matris(c, p, cx, v, 'siparis', 'hafta', 7);
    expect(yaz(hs)).toEqual([[[null, '3', '30||||||||', '30'], [null, '2', '|50|||||||', '50']], '30|50|||||||', '80']);
    expect(hs.gruplar[0]?.satirlar.map((s) => [s.alt, s.uyari])).toEqual([['ORNEK Burç · 30 adet', false], ['ORNEK Flanş · 50 adet · 72,9 sa gecikme', true], ['ORNEK Mil · 20 adet', false]]);
    expect(matrisSutunlari(c.D, cx, 'ay', v.d0, 7).map((s) => s.tarih)).toEqual(['Eki', 'Kas', 'Ara']);
    expect(matrisSutunlari(c.D, cx, 'yil', v.d0, 7).map((s) => [s.tarih, s.a, s.b])).toEqual([['2026', 0, 63]]);
    expect(matris(c, p, cx, v, 'tezgah', 'gun', 14).sutunlar).toHaveLength(14);
  });

  it('süre olayı adımın işleme süresini çarpar (sureOp; sure başlamış adım dahil), ayar değişmez', () => {
    const { c, p } = kur();
    const taban = derle(girdiKur(c, plandanBitenler(c, p)));
    const t0 = adaySureleri(c, taban, '3.10')[0];
    const urun = c.D.siparisler.find((s) => s.id === '2')?.urun;
    c.olaylar = [{ tip: 'sureOp', id: '3.10', oran: 2 }, { tip: 'sure', urun, k: '20', oran: 3 }];
    const cx = derle(girdiKur(c, plandanBitenler(c, p)));
    expect([cx.g.sapma['3.10'], cx.g.sapma['2.20']]).toEqual([2, 3]);
    // Başlamış adıma da uygulanır (485/5 a).
    const S = p.ops['2.20']?.S ?? 0;
    expect(derle(girdiKur({ ...c, simdi: S + 1 }, plandanBitenler(c, p))).g.sapma['2.20']).toBe(3);
    const t1 = adaySureleri(c, cx, '3.10')[0];
    expect([t1?.su, Number(((t1?.run ?? 0) / (t0?.run ?? 1)).toFixed(6))]).toEqual([t0?.su, 2]);
  });

  it('risk: gecikmeyen ama tamponlu termini aşan sipariş', () => {
    expect(riskte({ C: 10, T: 0, dueB: 9 })).toBe(true);
    expect(riskte({ C: 10, T: 1, dueB: 9 })).toBe(false);
    expect(riskte({ C: 8, T: 0, dueB: 9 })).toBe(false);
    expect(riskte({ C: 10, T: 0, dueB: null })).toBe(false);
  });

  it('zaman çizelgesinde termin çizgisinin ipucu kayıttaki termin', () => {
    const { c, p, cx } = kur();
    const z = zamanCizelgesi(c, p, cx, 'hafta', '2');
    expect(z.terminYazi).toBe(c.D.siparisler.find((s) => s.id === '2')?.termin);
  });
  it('iş bloğu ipucu: iş, tezgâh ve saat, neden burada ve siparişin durumu (492/4 a)', () => {
    const { c, p, cx } = kur();
    expect(isIpucu(c, p, cx, '3.20')).toEqual({ baslik: '3 · Freze (CNC)', satir: '4 · 24.10 Cmt 09:59 → 24.10 Cmt 11:38',
      neden: 'Önceki adım 3.10 bitince başladı (taşıma payı dahil).', kilit: null, durum: { ton: 'tamam', metin: 'Sipariş termine yetişiyor' } });
    expect(isIpucu(c, p, cx, '2.30')?.satir).toBe('Ornek Fason Isil Islem (fason) · 26.10 Pzt 16:00 → 27.10 Sal 16:00');
    expect(isIpucu(c, p, cx, '2.20')?.durum).toEqual({ ton: 'hata', metin: 'Sipariş 3 gün geç' });
    expect(isIpucu(c, p, cx, 'yok')).toBeNull();
  });

  it('gün açılımları: başlamamış adımda erken ya da geç bitme, başlamışta pasif Gerçekleşen (492/3 a)', () => {
    const { c, p, cx } = kur(); const r = p.ops['2.20']; if (!r) throw new Error('2.20 yok');
    expect(gunAcilimlari(c, cx, r).map((x) => x[1])).toEqual(['Erken ya da geç biterse', 'Hedefe yetiştir']);
    const c2 = { ...c, simdi: r.S + 1 }; vi.setSystemTime(planAni(c2)); const cx2 = derle(girdiKur(c2, plandanBitenler(c2, p)));
    expect(gunAcilimlari(c2, cx2, r)).toEqual([['clock', 'Gerçekleşen', false], ['target', 'Hedefe yetiştir', false]]);
  });
});

// 3199 (A + D): ikincil kaynak satırları ve işin ayrıntısı. Kaynak ve istek örnek çalışmaya elle eklenir (uydurma ORN- kodlar).
describe('ikincil kaynak satırları (3199)', () => {
  const ikincilKur = () => {
    const { c, p, cx } = kur();
    const ops = Object.values(p.ops).filter((r) => !r.fas && Number.isFinite(r.S) && Number.isFinite(r.C) && r.C > r.S).sort((a, b) => a.S - b.S);
    const a = ops[0]!, b = ops.find((y) => y.m !== a.m) ?? ops[1]!;
    const x = structuredClone(c);
    Object.assign(x.D, {
      ikincilKaynaklar: [{ id: '1', kart: '900', kod: 'AP-ORN-12', ad: 'Flans fiksturu', istasyon: null, adet: 1, tur: 'aparat', kisit: 'izle',
        kesintiler: [{ neden: 'bakim', bas: a.S, bit: a.C, adet: 1 }], omur: null, omurBirimi: null, degisimDk: null, kalanPay: null },
        { id: '2', kart: '901', kod: 'TK-ORN-03', ad: 'Form freze', istasyon: null, adet: 1, tur: 'ozel_takim', kisit: 'sert', kesintiler: [], omur: 600, omurBirimi: 'dk', degisimDk: 20, kalanPay: null }],
      opKaynak: { [a.id]: [{ kart: '900', adet: 1, asama: 'ayar_isleme' }, { kart: '901', adet: 1, asama: 'isleme' }], [b.id]: [{ kart: '900', adet: 1, asama: 'ayar_isleme' }] },
    });
    const at = (a.S + a.C) / 2;
    const q = { ...p, ops: { ...p.ops, [a.id]: { ...a, takim: [{ id: '2', n: 1, dk: 20, at, kalan: 120, ihtiyac: 170, bilinmiyor: true }] }, [b.id]: { ...b, why: { t: 'ikincil', r: '1' }, ikBas: b.S - 1.5 } } };
    return { c: x, p: q, cx, a, b, at };
  };

  it('kaynak başına satır: kullanım çubukları alt alta, doluluk profili aşımı işaretler, takım değişimi satırda ve iş çubuğunun içinde', () => {
    const { c, p, cx, a, b, at } = ikincilKur();
    const z = zamanCizelgesi(c, p, cx, 'hafta', null);
    expect(z.ikincil.map((s) => [s.kod, s.adet, s.izle, s.takim])).toEqual([['AP-ORN-12', 1, true, false], ['TK-ORN-03', 1, false, true]]);
    const ap = z.ikincil[0]!;
    expect(ap.kullanim.map((k) => k.id).sort()).toEqual([a.id, b.id].sort());
    expect(ap.serit).toBe(b.S < a.C && a.S < b.C ? 2 : 1);
    expect(ap.profil.some((x) => x.asim), 'bakımdaki tek aparatı kullanan iş aşım').toBe(true);
    expect(ap.kesinti.map((x) => x.ad)).toEqual(['Bakım']);
    const tk = z.ikincil[1]!;
    expect(tk.kullanim[0]?.x).toBe(Math.max(a.S, a.Su ?? a.S));
    expect(tk.degisim).toEqual([{ x: at, w: 20 / 60, baslik: expect.stringMatching(/^TK-ORN-03 değişimi .*, 20 dk/) as string }]);
    const is = z.gruplar.flatMap((g) => g.satirlar).flatMap((s) => s.isler).find((i) => i.id === a.id)!;
    expect(is.degisim).toHaveLength(1);
    expect(is.degisim[0]!.a).toBeCloseTo(0.5, 6);
    expect(is.bek).toBeNull();
    // Kayan işin önündeki bekleme: ilk aday başlangıçtan başlangıca; "Oynat" işi oradan kaydırır.
    const kayan = z.gruplar.flatMap((g) => g.satirlar).flatMap((s) => s.isler).find((i) => i.id === b.id)!;
    expect(kayan.bek).toEqual({ x: b.S - 1.5, w: 1.5, baslik: expect.stringMatching(/^İkincil kaynak bekledi: .* → /) as string });
  });

  it('ayrıntı: isteği, bekleme nedeni, doluluk, kimde; takım ömrü bilinmiyorsa söyler', () => {
    const { c, p, cx, a, b } = ikincilKur();
    const bek = ikincilAyrintisi(c, p, cx, b.id)!;
    expect(bek.ister).toBe('AP-ORN-12 · İzle');
    expect(bek.neden).toMatch(/^(İkincil kaynak bekledi|Kaynak bakımda): AP-ORN-12 Flans fiksturu$/);
    expect(bek.doluluk).toMatch(/^1 adetten [01] tanesi kullanımda/);
    expect(bek.kimde === null || bek.kimde.includes('bitiş') || bek.kimde.startsWith('Bakım')).toBe(true);
    expect(bek.bekleme).toMatch(/ → .* \(1 sa 30 dk\)$/);
    const tak = ikincilAyrintisi(c, p, cx, a.id)!;
    expect(tak.ister).toBe('AP-ORN-12 · İzle, TK-ORN-03 (yalnız işleme)');
    expect(tak.takim[0]).toMatch(/TK-ORN-03 kalan ömür 120 dk \(başlangıç ömrü bilinmiyor; tam ömür varsayıldı\), iş 170 dk ister: .* 20 dk takım değişimi eklendi, hazırlıkta "Takım hazırla"/);
    expect(ikincilAyrintisi(c, p, cx, Object.keys(p.ops).find((id) => id !== a.id && id !== b.id)!)).toBeNull();
  });

  it('tutan iş başlangıçtan önce bitmişse de bulunur (dilim yuvarlaması); bir dakikadan kısa kayma bekleme sayılmaz', () => {
    const { c, p, cx, a, b } = ikincilKur();
    const D = c.D as unknown as { ikincilKaynaklar: { kesintiler: unknown[] }[] };
    D.ikincilKaynaklar[0]!.kesintiler = [];
    // Bekleyen iş, tutanın bitişinden altı dakika sonra (dilim başında) başlar; beklemeye tutan çalışırken girmiştir.
    const S = a.C + 0.1; const sure = b.C - b.S;
    const kur2 = (ikBas: number | undefined) => ({ ...p, ops: { ...p.ops, [b.id]: { ...b, S, Su: S, C: S + sure, why: { t: 'ikincil', r: '1' }, ...(ikBas === undefined ? {} : { ikBas }) } } });
    const uzun = ikincilAyrintisi(c, kur2(a.S + 0.05), cx, b.id)!;
    expect(uzun.doluluk).toBe('1 adetten 1 tanesi kullanımda');
    expect(uzun.kimde).toContain(a.id);
    expect(uzun.bekleme).toMatch(/ → /);
    const kisa = kur2(S - 16 / 3600);
    expect(ikincilAyrintisi(c, kisa, cx, b.id)!.bekleme).toBeNull();
    expect(ikincilAyrintisi(c, kisa, cx, b.id)!.kimde).toContain(a.id);
    const is = zamanCizelgesi(c, kisa, cx, 'hafta', null).gruplar.flatMap((g) => g.satirlar).flatMap((s) => s.isler).find((i) => i.id === b.id)!;
    expect(is.bek).toBeNull();
    expect(ikincilAyrintisi(c, kur2(undefined), cx, b.id)!.kimde).toContain(a.id);
  });

  it('kaynak yoksa satır çizilmez', () => {
    const { c, p, cx } = kur();
    expect(zamanCizelgesi(c, p, cx, 'hafta', null).ikincil).toEqual([]);
  });
});
