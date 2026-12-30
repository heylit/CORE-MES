// 5573: reddedilen lottan hatalı parça ayrılınca lot numarası değişir; ret yeni numarada da kalkar. Sonuç, lot numarasının değişmediği ayardakiyle aynıdır:
// kabul edilen sağlam parça kırmızı kalmaz, hurdaya ya da başka nedenle ayrılan serbest kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer, isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, yenidenKabulDurumu, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kullanilabilirRezervler } from './servis/rezerv-emri.ts';
import { rezerveler } from './sorgular.ts';
import { BIRAK, type SoyIsi, soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

const KARARLAR = { K: 'kabul', S: 'sartli_kabul', W: 'rework', R: 'red' } as const;
interface Adim { o: string; oldu: boolean; once: number; sonra: number; acik: number }
type Izleyici = (a: Adim) => void;
interface Sonuc { serbest: number; sartli: number; red: number; uyarilar: string[]; kabuller: (number | string)[]; lotlar: string; urun: string; ayrilan: string; stoksuz: boolean }

describe('ayıklanan lotun reddi (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const t = soyOrtami('stok_ayiklanan_lot_reddi');
  let no = 0;
  const kirmizidan = (adet: number, hal = 'kirmizi') => (s: EtkilenenSoru): EtkilenenSecim => {
    let kalan = adet;
    const secim = s.satirlar.filter((y) => y.hal === hal).flatMap((x) => {
      const m = Math.min(kalan, Number(x.enCok));
      kalan -= m;
      return m > 0 ? [{ anahtar: x.anahtar, miktar: String(m) }] : [];
    });
    assert.equal(kalan, 0, JSON.stringify(s));
    return secim;
  };
  // İşin OP 10'da sayılmış 8 parçası. Adımlar: R4 ret; K4 kabul, K4:1 yalnız ikinci reddin kabulü; Y4 kabul edilmiş lotun yeniden
  // kabulü (5572: önce kalkacak sayılır; açık uygunsuzluk tutuyorsa "tutuyor", kalkacak yoksa "yok" yazılır, kabul yapılmaz); H3 hatalı ayır, dK3 sıradaki hatalının kararı (K kabul,
  // S şartlı, W rework, R red, I kaydın iptali); N2 ayır ve "Hurda" ile kapat, S2 reddedilenden say ve "Hurda" ile kapat, A2 açık kayıt (AR2 reddedilenden, AP2 bekleyenden), aK "Kullan" (aK0 hiç bırakmadan), aH "Hurda" ile
  // kapat; T4 lotun bu adımda sağlam sayılanı; X2 son sayımın sarf ettiği kırmızı yan malzeme; J8 işin adedi (OP 10 bitmiş; J20'de sürüyor), O12 OP 10'dan böl, mW kol rework'e verilen parçanın koludur, M3 işi böl, mH3 koldan hatalı ayır, mT3 kolda say, mR3, mK3, mY3 kolun lotunun kararı, D5 sekizi 5 ve 3 olarak partilere dağıt (kol ilk partidir), mM1 onu böl (sonraki kararlar yeni kolundur), MI kolun iptali, MB kolun ana işe katılması; B2 başka nedenle kırmızı, P2 kararını bekler; C2 kırmızıdan stok çıkışı, E3 hatalı lotundan; L3 lottan elle lot ayır, Z son ayrılanı başka işin yap; U3 son adımda say (U-1 azalt).
  const kos = async (lotlu: boolean, dizi: string, izle?: Izleyici, sonAdim = false): Promise<Sonuc> => {
    const x: SoyIsi = await t.kur(lotlu, { a: 8, sayilan: 8, b: 0 }), y = await t.kisi('yonetici'), isEmriId = await t.isEmriNo(x.a.id, 20), redler: string[] = [], kolRed: string[] = [], hatalilar: number[] = [];
    if (sonAdim) await t.o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [x.a.id]);
    const lotun = { uretimEmriId: x.a.id, isEmriId, istasyonId: x.a.ist.id, kisiId: y.id }, statuId = t.statu.get(10)!;
    const aciklar: { k: string; g: { lot: string; miktar: number }; surum: number }[] = [], uyarilar: string[] = [], kabuller: (number | string)[] = [];
    const satirlar = () => t.o().vt.sorgu<{ parti: number; lot: string; k: string; m: number }>(
      `SELECT b.parti_id::int AS parti, p.lot_no AS lot, b.kalite_durumu AS k, b.miktar::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE (b.malzeme_id = $1 AND b.statu_id IS NOT NULL OR $3 AND b.malzeme_id <> $1 AND p.uretim_emri_id = $2) AND b.miktar > 0 ORDER BY 1, 3, b.statu_id`, [x.hm, x.a.id, sonAdim]);
    const buyuk = async (kalite: string, hatalinin?: boolean): Promise<number> => (await satirlar()).filter((s) => s.k === kalite && (hatalinin === undefined || /-H\d*$/.test(s.lot) === hatalinin)).sort((a, b) => b.m - a.m)[0]!.parti;
    let basladi = false;
    // Ürüne dönmüş parçanın kaydı ürünün lotuna açılır.
    const kayit = async (n: number, sec: (s: EtkilenenSoru) => EtkilenenSecim, mrb: string | null): Promise<void> => {
      const k = `ay-${String(no += 1)}`, g = { lot: sonAdim && basladi ? (await satirlar()).find((r) => r.k === 'red')!.lot : x.lt.no, miktar: n }, { surum } = await t.ac(k, g, { sec });
      if (mrb === null) aciklar.push({ k, g, surum }); else await t.kapandi(k, g, surum, mrb);
    };
    // Payı tek satıra sığmayan hatalı parça stoksuz doğar; kararı stoğa dokunmaz.
    let sonda = false, stoksuz = false, kol: typeof lotun | null = null, kolBasladi: number | null = null;
    const opBitti = () => t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 8 WHERE uretim_emri_id = $1 AND op_no = 10", [x.a.id]);
    const surumu = (id: number) => t.ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [id]);
    const adet = async (k: string): Promise<number> => (await satirlar()).filter((s) => s.k === k).reduce((a, s) => a + s.m, 0);
    const bosta = async (): Promise<number> => await adet('serbest') + await adet('sartli');
    const adim = async (o: string): Promise<void> => {
      const n = Number(/^[a-zA-Z]+(-?\d*)/.exec(o)![1]), kolun = /^m[RKY]/.test(o), is = kolun ? kol! : lotun, kararlar = kolun ? kolRed : redler, ne = kolun ? o.slice(1) : o;
      if (/^a[KH]0?$/.test(o)) { const a = aciklar.shift()!; await t.kapandi(a.k, a.g, a.surum, o === 'aH' ? 'Hurda' : BIRAK, o === 'aK0' ? '0' : undefined); }
      else if (o.startsWith('T')) { if (!basladi) await t.adimaBasla(x.a, 20); basladi = true; await t.adimaSay(x.a, 20, n); }
      else if (/^J\d/.test(o)) { await t.o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [x.a.id, n]); if (n <= 8) await opBitti(); }
      else if (o.startsWith('X')) {
        await t.o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
        await t.o().sahip.sorgu(`INSERT INTO stok_hareketi OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(h, jsonb_build_object('id', nextval(pg_get_serial_sequence('stok_hareketi', 'id')),
          'malzeme_id', (SELECT max(no) FROM malzeme_katalog_karti WHERE no NOT IN (SELECT malzeme_id FROM stok_hareketi WHERE uretim_emri_id = $1)), 'parti_id', null, 'parti_secimi', null, 'kaynak_statu_id', null, 'miktar', $2::numeric))).*
          FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.cikis_nedeni = 'uretime_sarf' AND h.kaynak_kalite_durumu = 'red' ORDER BY h.id DESC LIMIT 1`, [x.a.id, n]);
        await t.o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
      }
      else if (o === 'mW') {
        const id = await t.ekle('SELECT max(id)::int AS id FROM uretim_emri WHERE ust_emir_id = $1', [x.a.id]);
        kol = { ...lotun, uretimEmriId: id, isEmriId: await t.isEmriNo(id, 20) };
      } else if (/^(m?M|O)\d/.test(o)) {
        const id = o.startsWith('m') ? kol!.uretimEmriId : x.a.id;
        const c = await t.olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/bol`, { adimSira: await t.ekle('SELECT sira AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, o.startsWith('O') ? 10 : 20]), adet: n, surum: await surumu(id), birlesmeOpNo: 30 }));
        kol = { ...lotun, uretimEmriId: c.altEmirId, isEmriId: await t.isEmriNo(c.altEmirId, 20) };
      } else if (o === 'MI') await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol!.uretimEmriId)}/iptal`, { surum: await surumu(kol!.uretimEmriId) }));
      else if (o.startsWith('D')) {
        const c = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(x.a.id)}/partilere-dagit`, { surum: await surumu(x.a.id), partiler: [{ adet: n }, { adet: 8 - n }] }));
        kol = { ...lotun, uretimEmriId: c.altEmirIdleri[0]!, isEmriId: await t.isEmriNo(c.altEmirIdleri[0]!, 20) };
      }
      else if (o === 'MB') await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.a.id)}/birlestir`, { kaynakEmirId: kol!.uretimEmriId, surum: await surumu(x.a.id), kaynakSurum: await surumu(kol!.uretimEmriId) }));
      else if (/^m[HT]/.test(o)) {
        const { uretimEmriId: id, isEmriId: kolAdimi } = kol!;
        if (kolBasladi !== id) {
          await opBitti();
          const makine = await t.makineEkle(x.a.ist.id);
          await t.tx((db) => isEmriKaynagiYaz(db, y, kolAdimi, { tur: 'makine', id: makine }));
          await t.adimaBasla({ ...x.a, id }, 20);
          kolBasladi = id;
        }
        if (o.startsWith('mT')) { await t.adimaSay({ ...x.a, id }, 20, n); return; }
        hatalilar.push((await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: Number(o.slice(2)), isEmriId: kolAdimi }))).kayitId);
      } else if (o === 'dI') await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(x.a.id)}/hatali-kayitlari/${String(hatalilar.shift()!)}/iptal`));
      else if (o.startsWith('d')) {
        const s = await t.tx((db) => hataliKarariVer(db, y, hatalilar.shift()!, { karar: KARARLAR[o[1] as keyof typeof KARARLAR], not: 'ORN not', ncrKimlik: null }));
        if (s.uyari !== null) uyarilar.push(s.uyari);
      } else if (/^A[RP]/.test(o)) await kayit(n, kirmizidan(n, o[1] === 'P' ? 'karar_bekliyor' : 'kirmizi'), null);
      else if (o.startsWith('A')) await kayit(n, t.isli(n), null);
      else if (o.startsWith('N')) await kayit(n, t.isli(n), 'Hurda');
      else if (o.startsWith('S')) await kayit(n, kirmizidan(n), 'Hurda');
      else if (ne.startsWith('R')) { kararlar.push(`ORN-${o}-${String(kararlar.length)}`); await t.tx((db) => istasyonLotKarari(db, { ...is, adet: String(n), karar: 'ret', lotNo: kararlar.at(-1)!, redler: [...kararlar.slice(0, -1), `ORN-YENI${kolun ? '-kol' : ''}`] })); }
      else if (ne.startsWith('K')) {
        const sira = o.split(':')[1], c = await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...is, adet: String(n), lotNo: `ORN-YENI${kolun ? '-kol' : ''}`, redler: sira === undefined ? kararlar : [redler[Number(sira)]!] }));
        kabuller.push(Number(c.serbest));
        if (c.uyari !== null) uyarilar.push(c.uyari);
      } else if (ne.startsWith('Y')) {
        const yeni = `ORN-YENI${kolun ? '-kol' : ''}`, g = { ...is, adet: String(n), redler: [...kararlar, yeni], sunulan: n }, once = JSON.stringify(await satirlar());
        const { kalkacak, engel } = await t.tx((db) => yenidenKabulDurumu(db, g));
        assert.equal(JSON.stringify(await satirlar()), once, 'yalnız okur');
        if (kalkacak === 0) { kabuller.push(engel === null ? 'yok' : 'tutuyor'); return; }
        assert.equal(engel, null);
        const c = await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...g, lotNo: yeni, kabulden: true }));
        assert.equal(Number(c.serbest), kalkacak, 'söylenen kadar kalkar');
        kabuller.push(kalkacak);
        if (c.uyari !== null) uyarilar.push(`Y: ${c.uyari}`);
      } else if (o.startsWith('H')) {
        if (!basladi) await t.adimaBasla(x.a, 20);
        basladi = true;
        const once = await adet('karar_bekliyor');
        hatalilar.push((await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.a.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: n, isEmriId }))).kayitId);
        stoksuz ||= lotlu && await adet('karar_bekliyor') - once !== n;
      } else if (/^[BP]/.test(o)) {
        const partiId = await buyuk('serbest');
        await t.tx((db) => kaliteDegistir(db, y.id, { malzemeId: x.hm, konumId: x.a.ist.konum, partiId, statuId, kaynak: 'serbest', hedef: o.startsWith('P') ? 'karar_bekliyor' : 'red', miktar: BigInt(n) * 1000n, uretimEmriId: null, aciklama: 'ORN' }));
      } else if (o.startsWith('C') || o.startsWith('E')) {
        await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { cikisNedeni: 'fire', aciklama: 'ORN', malzemeId: x.hm, konumId: x.a.ist.konum, partiId: await buyuk('red', o.startsWith('E') && lotlu ? true : undefined), statuId, kaliteDurumu: 'red', miktar: String(n) }));
      } else if (o.startsWith('U')) {
        if (!sonda) {
          await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [x.a.id, await t.makineEkle(t.yer.freze.id)]);
          await t.adimaBasla(x.a, 30);
        }
        sonda = true;
        await t.adimaSay(x.a, 30, Number(o.slice(1)));
      } else if (o.startsWith('L')) await t.lotuBol(await t.lot((await satirlar()).sort((a, b) => b.m - a.m)[0]!.parti), n);
      else if (o === 'Z') {
        const oteki = await t.kur(lotlu, { a: 8, sayilan: 0, b: 0 });
        await t.o().sahip.sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
        await t.o().sahip.sorgu('UPDATE stok_parti SET uretim_emri_id = $1 WHERE id = $2', [oteki.a.id, (await satirlar()).at(-1)!.parti]);
        await t.o().sahip.sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER');
      }
      else assert.fail(o);
    };
    for (const o of dizi.split(' ')) {
      if (izle === undefined) { await Promise.all(o.split('|').map(adim)); continue; }
      const once = await bosta(), acik = aciklar.length, karar = hatalilar[0];
      if (o.startsWith('d') && karar === undefined) continue;
      const oldu = await adim(o).then(() => true, (e: unknown) => { if (e instanceof assert.AssertionError || e instanceof TypeError || (e as { durum?: number }).durum !== undefined) return false; throw e; });
      izle({ o, oldu, once, sonra: await bosta(), acik });
    }
    if (izle !== undefined) while (hatalilar.length > 0) { await adim('dK'); }
    if (izle !== undefined) await adim('K8');
    const son = await satirlar(), topla = (k: string): number => son.filter((s) => s.k === k).reduce((a, s) => a + s.m, 0);
    const u = await t.o().vt.tek<{ s: string }>(
      `SELECT concat_ws('/', ${['serbest', 'sartli', 'red'].map((k) => `coalesce(sum(b.miktar) FILTER (WHERE b.kalite_durumu = '${k}'), 0)::float`).join(', ')}) AS s
         FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)`, [x.a.id]);
    const paylar = await kullanilabilirRezervler(t.o().vt, (await rezerveler(t.o().vt, [x.hm])).filter((r) => r.statuId !== null && Number(r.miktar) > 0));
    const ayrilan = paylar.sort((a, b) => a.uretimEmriId - b.uretimEmriId).map((r) => `${r.uretimEmriId === x.a.id ? 'ana' : 'kol'} ${String(Number(r.miktar))}`).join(', ');
    return { ayrilan, urun: u!.s, serbest: topla('serbest'), sartli: topla('sartli'), red: topla('red') + topla('karar_bekliyor'), uyarilar, kabuller, stoksuz, lotlar: son.map((s) => `${s.lot} ${s.k} ${String(s.m)}`).join(', ') };
  };
  const rastgele = async (adimlar: readonly string[], yalin: boolean, tohum: number): Promise<void> => {
    const iz: Adim[] = [], hatalilar: number[] = [], sayi = new Map<string, number>();
    const r = await kos(true, adimlar.join(' '), (a) => {
      iz.push(a);
      if (!a.oldu) return;
      const ad = /^[a-zA-Z]+/.exec(a.o)![0], n = Number(/\d*$/.exec(a.o)![0]);
      if (ad === 'H') hatalilar.push(n);
      const kac = ad.startsWith('d') ? hatalilar.shift()! : n;
      sayi.set(ad, (sayi.get(ad) ?? 0) + kac);
      if (ad.startsWith('d') || ad === 'K') assert.ok(a.sonra - a.once <= (ad === 'K' && a.acik > 0 ? 0 : ad === 'dR' ? 0 : kac), `tohum ${String(tohum)}: ${JSON.stringify(iz)}`);
    });
    const say = (ad: string): number => sayi.get(ad) ?? 0, bosta = r.serbest + r.sartli, ad = `tohum ${String(tohum)} ${iz.filter((a) => a.oldu).map((a) => a.o).join(' ')}: ${r.lotlar}`;
    if (r.stoksuz) return;
    if (yalin) assert.equal(bosta, 8 - say('dR'), ad);
    else assert.ok(bosta <= 8 - say('N') - say('B') - (say('N') + say('B') === 0 ? say('S') : 0), ad);
  };
  // Beklenen: serbest/şartlı/kırmızı, kabullerin bıraktığı; uyarı varsa parçası. Kapalı ayarın eski kusuru olan dizide yalnız açık ayar denenir.
  const olcul = async (lotlu: boolean, [dizi, beklenen, uyari]: readonly [string, string, RegExp?], { sonAdim, urun }: { sonAdim?: boolean; urun?: string } = {}): Promise<void> => {
    const r = await kos(lotlu, dizi, undefined, sonAdim), ad = `${lotlu ? 'açık' : 'kapalı'} ${dizi}: ${r.lotlar} ${r.uyarilar.join(' ')}`;
    assert.equal(`${[r.serbest, r.sartli, r.red].join('/')} ${r.kabuller.join(',')}`.trim(), beklenen, ad);
    if (urun !== undefined) assert.equal(r.urun, urun, ad);
    assert.ok(!r.uyarilar.some((u) => /eksiye düştü/.test(u)), ad);
    const kirmizili = r.uyarilar.filter((u) => /red/.test(u)).join(' ');
    if (uyari === undefined) assert.equal(kirmizili, '', ad); else assert.match(kirmizili, uyari, ad);
    if (uyari === ACIK) assert.doesNotMatch(r.uyarilar.join(' '), /ayırt edilemedi/, `nedeni yazılan parça için ikinci uyarı yazılmaz: ${ad}`);
  };
  const HURDA = /serbest bırakmayan bir kararla kapanmış/, ACIK = /açık uygunsuzluk/, BASKA = /başka nedenle red/;
  const IKISINDE: Record<string, readonly (readonly [string, string, RegExp?])[]> = {
    'ayıklanan lotun sağlamı kabulle, hatalısı kararıyla kalkar': [
      ['R8 H3 dK3 K5', '8/0/0 5'], ['R8 H3 K5 dK3', '8/0/0 5'], ['R8 H3 dW3 K5', '8/0/0 5'], ['R8 H3 K5 dW3', '8/0/0 5'], ['R8 H3 dR3 K5', '5/0/3 5'], ['R8 H3 K5 dR3', '5/0/3 5'],
      ['R8 H3 H2 dK3 dK2 K3', '8/0/0 3'], ['R8 H8 dK8', '8/0/0'], ['R8 H3 dS3 K5', '5/3/0 5'], ['R8 H3 K8', '5/0/3 5'], ['R8 H3 K3 dK3 K5', '8/0/0 3,2'], ['R8 H3 dK3 K5 K8', '8/0/0 5,0'],
    ],
    'ret ayıklamadan önce, sonra ya da ikisinde de': [
      ['H3 R5 dK3 K5', '8/0/0 5'], ['H3 dK3 R5 K5', '8/0/0 5'], ['R8 H3 dS3 R5 K8', '5/3/0 5'], ['R4 H2 R6 dK2 K6', '8/0/0 6'],
    ],
    'hurdaya ayrılan ve sayılan kırmızı kalır, çıkışı bir kez düşer': [
      ['R8 S3 H2 K6 dK2', '5/0/3 3', HURDA], ['R8 S3 H2 C3 K6 dK2', '5/0/0 3'], ['N2 R6 H2 K4 dK2', '6/0/2 4'], ['R8 H3 dR3 E3 K5', '5/0/0 5'],
    ],
    'açık uygunsuzluğun tuttuğu ve başka nedenle kırmızı parça kalkmaz': [
      ['A2 R8 H2 K6 dK2', '0/0/8 0', ACIK], ['R8 AR2 H2 K6 dK2 aK', '0/0/8 0', ACIK], ['R8 AR2 H2 K6 aK dK2', '2/0/6 0', ACIK], ['A2 R8 H2 aK dK2 K6', '8/0/0 6'],
      ['B2 R6 H2 K6 dK2', '6/0/2 4', BASKA], ['B2 R6 H2 dK2 K6', '6/0/2 4', BASKA],
    ],
  };
  for (const [ad, diziler] of Object.entries(IKISINDE)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // 5572: kabul edildiğinde uygunsuzluğun ya da eski kodun kırmızı bıraktığı parça.
  const YENIDEN: Record<string, readonly (readonly [string, string, RegExp?])[]> = {
    'uygunsuzluk kapanınca kabul edilmiş lot yeniden kabul edilir': [
      ['A3 R8 K8 Y8 aK Y8 Y8', '8/0/0 0,tutuyor,5,yok', ACIK], ['R8 AR3 K8 Y8 aK Y8 Y8', '8/0/0 0,tutuyor,8,yok', ACIK], ['R8 AR8 K8 aK Y8', '8/0/0 0,8', ACIK],
      ['R8 H2 AR3 K6 aK Y6 dK2', '8/0/0 0,6', ACIK], ['R8 AR2 H2 K6 dK2 aK Y6 Y6', '6/0/2 0,6,yok', ACIK], ['A2 R8 K8 aK R8 K8 Y8', '8/0/0 0,8,yok', ACIK],
    ],
    'kalkacak parça yoksa yeniden kabul açılmaz': [
      ['R8 K8 Y8', '8/0/0 8,yok'], ['R8 H3 dK3 K5 Y5', '8/0/0 5,yok'], ['R8 S3 K8 Y8', '5/0/3 5,yok', HURDA], ['B2 R6 K8 Y8', '6/0/2 6,yok', BASKA], ['R8 H3 K5 Y5', '5/0/3 5,yok'],
    ],
    'reddine karar verilen hatalı parça yeniden kabulle kalkmaz': [
      ['R8 H3 dR3 K5 Y5', '5/0/3 5,yok'], ['R8 H3 K5 dR3 Y5', '5/0/3 5,yok'], ['A3 R8 H2 dR2 K6 aK Y6', '6/0/2 0,3', ACIK], ['A3 R8 H2 dR2 K6 Y6 aK Y6 Y6', '6/0/2 0,tutuyor,3,yok', ACIK],
      ['R8 H3 dR3 K5 A2 Y5', '3/0/5 5,yok'],
    ],
  };
  for (const [ad, diziler] of Object.entries(YENIDEN)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // 5572: terminal kabulle birlikte adedi sağlam yazar; önceki operasyonun kırmızı parçası çıktıya, son adımda ürüne kırmızı geçer.
  const SAYILAN: readonly (readonly [string, string, RegExp?])[] = [
    ['R8 AR3 K8 T8 Y8 aK Y8 Y8', '8/0/0 0,tutuyor,8,yok', ACIK], ['A3 R8 K8 T8 Y8 aK Y8', '8/0/0 0,tutuyor,5', ACIK], ['R8 AR3 K8 T5 Y8 aK Y8', '8/0/0 0,tutuyor,8', ACIK],
    ['A3 R8 AR2 K8 T8 aK Y8 aK Y8', '8/0/0 0,tutuyor,5', ACIK], ['R8 AR3 H2 dR2 K6 T6 aK Y6', '6/0/2 0,6', ACIK], ['B2 R8 AR3 K8 T8 aK Y8', '6/0/2 0,6', BASKA],
    ['R8 AR3 S2 K8 T8 aK Y8', '6/0/2 0,6', HURDA], ['R8 S3 AR2 K8 T6 aK Y8', '5/0/3 0,5', HURDA], ['N2 R6 K6 T6 Y6', '6/0/2 6,yok'], ['R8 T5 Y2', '2/0/6 2'],
    ['R8 AR3 K8 T8 S2 aK Y8', '6/0/2 0,6', HURDA], ['R8 T8 AR3 Y8 aK Y8', '8/0/0 tutuyor,8'],
  ];
  for (const [ad, sonAdim] of [['sonraki operasyona', false], ['son adımda ürüne', true]] as const) for (const lotlu of [true, false]) test(`kabulden sonra sayılan parça ${ad} kırmızı geçse de yeniden kabul edilir (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of SAYILAN) await olcul(lotlu, d, { sonAdim });
  });
  // Yan malzemenin kırmızısı elle yazılır: ortamın son adımı yan malzeme sarf etmez.
  test('kırmızı yan malzemeyle yapılmış ürün kadarı yeniden kabulle kalkmaz (iki ayar)', async () => {
    await t.kur(true, { a: 8, sayilan: 8, b: 0 });
    for (const lotlu of [true, false]) await olcul(lotlu, ['R8 AR3 K8 T8 X2 aK Y8', '6/0/2 0,6', BASKA], { sonAdim: true });
  });
  test('bölünmüş işte yeniden kabul öteki lotun reddettiği parçayı bırakmaz (iki ayar)', async () => {
    for (const lotlu of [true, false]) for (const d of [
      ['M3 mR3 R5 mK3 mY3', '3/0/5 3,yok'], ['M3 mR3 R5 K5 Y5', '5/0/3 5,yok'], ['M3 mR3 R5 mK3 K5 mY3 Y5', '8/0/0 3,5,yok,yok'], ['M3 mR3 R5 AR8 mK3 mY3 aK mY3 mY3 K5', '8/0/0 0,tutuyor,3,yok,5', ACIK],
      ['M3 R5 mR3 K5 R5 K5 Y5', '5/0/3 5,5,yok'],
      ['M3 mR3 R5 mK3 mR3 AR8 mK3 aK mY3', '3/0/5 3,0,3', ACIK],
    ] as const) await olcul(lotlu, d);
  });
  // 5625: lot reddedildikten sonra iş bölündü; kolun parçası da ana lotun reddindedir. Kolun kararı olsun olmasın ana lot yalnız kendi adedini kaldırır.
  for (const lotlu of [true, false]) test(`reddedildikten sonra bölünen lotun yeniden kabulü kolun parçasını bırakmaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of [
      ['R8 M3 K5 Y5', '5/0/3 5,yok'], ['R8 M3 mR3 K5 Y5', '5/0/3 5,yok'], ['R8 M3 K5 T5 Y5', '5/0/3 5,yok'], ['R8 M3 K5 R5 K5 Y5', '5/0/3 5,5,yok'], ['R8 M3 mH1 dR1 K5 Y5', '5/0/3 5,yok'],
      ['R8 H2 M3 K3 Y3 dK2', '5/0/3 3,yok'], ['R8 M3 AR8 K5 Y5 aK Y5 Y5', '5/0/3 0,tutuyor,5,yok', ACIK], ['R8 M3 K5 MI Y8', '8/0/0 5,3'], ['R8 M3 K5 MI Y5', '8/0/0 5,3'],
      // Hatalı parçanın kolu işi bölmüş sayılmaz: ana lotun kalan kırmızısı kendi reddidir.
      ['R8 K5 H2 dW2 Y6', lotlu ? '8/0/0 5,3' : '8/0/0 5,1'],
    ] as const) await olcul(lotlu, d);
  });
  // 5641: sayım, bölünmüş işin öteki payının reddedilmiş parçasını sonraki operasyona geçirmez. Kırmızı tek satırda, bu operasyonda durur.
  for (const lotlu of [true, false]) test(`5641: bölünmüş işte sayım öteki payın reddedilmiş parçasını almaz${lotlu ? '' : ' (üretim lotu akışı kapalı)'}`, async () => {
    for (const [d, beklenen] of [
      ['J8 R8 M3 K5 T5', 'red 3, serbest 5'], ['J8 R8 M3 K5 T3', 'red 3, serbest 2, serbest 3'], ['J8 R8 M3 K5 T5 mK3', 'serbest 3, serbest 5'], ['J8 R8 M3 K5 T3 mK3', 'serbest 3, serbest 5'],
      ['J8 R8 M3 K5 T5 mK3 mT3', 'serbest 8'], ['J8 R8 M3 K5 T3 T2 mK3 mT3', 'serbest 8'],
      // Tersi: kol sayar, ana lotun kırmızısı durur.
      ['J8 R8 M3 mK3 mT3', 'red 5, serbest 3'], ['J8 R8 M3 mK3 mT2', 'red 5, serbest 1, serbest 2'], ['J8 R8 M3 mK3 mT3 K5 T5', 'serbest 8'],
      // Sayım geri alınır ya da azaltılır.
      ['J8 R8 M3 K5 T5 T-5', 'red 3, serbest 5'], ['J8 R8 M3 K5 T5 T-2', 'red 3, serbest 2, serbest 3'], ['J8 R8 M3 K5 T5 T-5 mK3', 'serbest 8'],
      // Üçe bölünen iş (3, 3, 2): ilk kol reddedilmiş kalır, iki kabulün sayım sırası fark etmez; partilere dağıtılan iş ve kolun kolu.
      ['J8 R8 M3 M2 K3 T3 mK2 mT2', 'red 3, serbest 5'], ['J8 R8 M3 M2 K3 mK2 mT2 T3', 'red 3, serbest 5'], ['J8 R8 M3 M2 mK2 mT2 K3 T3', 'red 3, serbest 5'],
      ['J8 R8 D5 mK5 mT5', 'red 3, serbest 5'], ['J8 R8 D5 mM2 mK2 mT2', 'red 6, serbest 2'],
      // Bölünmemiş iş ve bölmeden önce kabul edilmiş lot.
      ['J8 R8 K8 T5', 'serbest 3, serbest 5'], ['J8 R8 K8 M3 T5 mT3', 'serbest 8'],
    ] as const) assert.deepEqual((await kos(lotlu, d)).lotlar.split(', ').map((x) => x.slice(x.indexOf(' ') + 1)).sort().join(', '), beklenen, d);
  });
  // Ayrılan, başka işe "boşta" görünen parçayı da belirler: kırmızı, kimin payıysa onun ayrılanından düşer. Sayılanın ayrılanı sonraki operasyondadır.
  for (const lotlu of [true, false]) test(`5641: reddedilen lot bölününce ayrılan, kırmızı kimin payıysa ondan düşer${lotlu ? '' : ' (üretim lotu akışı kapalı)'}`, async () => {
    const olan: Record<string, string> = {}, beklenen: Record<string, string> = {
      'J8 R8 M3': '', 'J8 R8 M3 K5': 'ana 5', 'J8 R8 M3 mK3': 'kol 3', 'J8 R8 M3 K5 mK3': 'ana 5, kol 3', 'J8 R8 M3 K5 T2': 'ana 3, ana 2', 'J8 R8 M3 mK3 mT2': 'kol 1, kol 2',
      'J8 R8 M3 mK2 mT2 K5': 'ana 5, kol 2', 'J8 R8 M3 M2 K3': 'ana 3', 'J8 R8 M3 M2 K3 mK2': 'ana 3, kol 2',
      // Lotun yalnız 4'ü reddedilir: kollar (3 ve 2) bu 4'ü paylaşır, sonradan elle kırmızıya alınan 2 ana işindir.
      'J8 R4 M3 M2 B2': 'ana 1, kol 1',
    };
    for (const d of Object.keys(beklenen)) olan[d] = (await kos(lotlu, d)).ayrilan;
    assert.deepEqual(olan, beklenen);
  });
  // 5625: kolun parçasını kolun kendi kararı kaldırır; ret ana lotta, kolda ya da ikisinde olabilir. Adet işindir, sıra fark etmez.
  const KOLUN: Record<string, readonly (readonly [string, string, RegExp?])[]> = {
    'kolun ilk kabulü yalnız kolun payını kaldırır': [
      ['J8 R8 M3 mK3', '3/0/5 3'], ['J8 R8 M3 mK3 K5', '8/0/0 3,5'], ['J8 R8 M3 K5 mK3', '8/0/0 5,3'], ['J8 R8 M3 K5 Y5 mK3', '8/0/0 5,yok,3'], ['J8 R8 M3 mK3 mY3 Y5', '8/0/0 3,yok,5'],
      ['J8 R5 M3 mK3 K5', '8/0/0 0,5'], ['J8 R8 K8 M3 R5 mK3 K5', '8/0/0 8,0,5'], ['J8 R8 M3 K5 R5 mK3 K5', '8/0/0 5,3,5'],
      // Bölmeden sonraki ret kolun parçası değildir; ana lottaki başka kırmızı kolda uyarı olmaz.
      // Önceki operasyondan bölünen kolun ve rework kolunun parçası bu ret değildir.
      ['J20 R8 O12 mK12 K8', '8/0/0 0,8'], ['J8 R8 H2 dW2 mW mK2 K6', '8/0/0 0,6'],
      // Kaldırılamayanın nedeni yazılır; stoktan çıkmış hurda aranmaz.
      ['J8 B2 R6 M3 mK3 K5', '6/0/2 1,5', BASKA], ['J8 B2 R6 M3 K5 mK3', '6/0/2 5,1', BASKA], ['J8 R8 M3 C2 mK3 K5', '6/0/0 1,5'], ['J8 R8 M3 C2 K5 mK3', '6/0/0 5,1'],
      ['J8 M3 B2 R5 K5 mK3', '6/0/2 5,0'], ['J8 M3 R5 mK3 K5', '8/0/0 0,5'],
    ],
    'kol da reddedildiyse ana lotun reddiyle iki kez sayılmaz': [
      ['J8 R8 M3 mR3 K5 Y5 mK3', '8/0/0 5,yok,3'], ['J8 R8 M3 mR3 mK3 K5', '8/0/0 3,5'], ['J8 R8 M3 mK3 mR3 mK3 K5', '8/0/0 3,3,5'],
    ],
    'bir lotun reddi öteki lotun kabul edilmiş parçasını kızartmaz': [
      ['J8 R8 M3 K5 mR3', '5/0/3 5'], ['J8 R8 M3 K5 mR3 mK3', '8/0/0 5,3'], ['J8 R8 M3 mK3 R5', '3/0/5 3'], ['J8 R8 M3 mK3 R5 K5', '8/0/0 3,5'], ['J8 R5 M3 mR3 mK3 K5', '8/0/0 3,5'],
      ['J8 R8 M3 K5 mR3 R5 K5 mK3', '8/0/0 5,5,3'], ['J8 M3 mR3 R5 mK3 K5', '8/0/0 3,5'],
      ['J8 M5 mR5 H1 dK mK5', '8/0/0 5'], ['J8 R8 M3 mK3 mT3 K5', '8/0/0 3,5'], ['J8 R8 M3 K5 mK3 T5 mT3', '8/0/0 5,3'],
    ],
    'birden çok kol, kolun kolu ve partiler yalnız kendi adedini kaldırır': [
      ['J8 R8 M3 M2 mK2 K3', '5/0/3 2,3'], ['J8 R8 D5 mK5 mY5', '5/0/3 5,yok'], ['J8 R8 D5 mM2 mK2 mY2', '2/0/6 2,yok'], ['J8 R8 D5 mK5 mM2 mK2', '7/0/1 5,2'], ['J8 D5 mR5 mM2 mK2', '5/0/3 2'],
    ],
    'kol iptal edilince ya da ana işe katılınca payı ana lota döner': [
      ['J8 R8 M3 K5 MI Y8', '8/0/0 5,3'], ['J8 R8 M3 K5 MB Y8', '8/0/0 5,3'], ['J8 R8 M3 mR3 K5 MB Y8', '8/0/0 5,3'], ['J8 R8 M3 mK3 MB K8', '8/0/0 3,5'],
    ],
    'kolda ya da ana lotta ayrılan hatalı parça yalnız kendi kararıyla kalkar': [
      ['J8 R8 M3 mH1 dR1 K5 Y5 mK2', '7/0/1 5,yok,2'], ['J8 R8 M3 mH1 dK1 mK2 K5', '8/0/0 2,5'], ['J8 R8 H2 M3 K3 Y3 dK2 mK3', '8/0/0 3,yok,3'],
      ['J8 R6 M3 H2 dK2 mK3 K3', '8/0/0 1,3'], ['J8 R5 H2 M3 mK3 dR2 K3', '6/0/2 0,3'], ['J8 R8 M3 K5 H2 dK2', '5/0/3 5'], ['J8 R8 M3 K5 H2 dK2 mK3', '8/0/0 5,3'],
      // Ayrılan parça işin kendi kırmızısındandır, öteki lotun kabul edilmişinden değil; miktarı çok olan satır seçilmez.
      ['J8 R8 M3 K5 mH1 dK mK2', '8/0/0 5,2'], ['J8 R8 M3 K5 mH1 dR mK2', '7/0/1 5,2'], ['J8 R8 M3 mK3 H1 dK K4', '8/0/0 3,4'],
      // Önce ayrılan parça sonrakinin payından bir kez düşülür: kolun yeni reddi eksik kalmaz.
      ['J8 R8 M3 mK3 H2 H2 mR3', '0/0/8 3'], ['J8 R8 H2 M3 H2 mK3 mR3', '0/0/8 3'], ['J8 R8 H2 M3 H2 mK3 mR3 K1 Y1 dK2 dK2', '5/0/3 3,1,yok'],
    ],
  };
  for (const [ad, diziler] of Object.entries(KOLUN)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  test('ana lot ve kolu aynı anda kabul edilince kilitlenmez, toplam aynıdır (iki ayar)', async () => {
    for (const lotlu of [true, false]) for (const d of ['J8 R8 M3 mK3|K5', 'J8 R8 M3 K5|mK3', 'J8 R8 M3 mR3 mK3|K5']) {
      const r = await kos(lotlu, d);
      assert.deepEqual([r.serbest, r.sartli, r.red, [...r.kabuller].sort()], [8, 0, 0, [3, 5]], `${d}: ${r.lotlar}`);
    }
  });
  // 5597: kararın sayımı reddi kalkan parçanın kendisini alır, lotun kırmızısını değil; uygunsuzluğu kapanınca kırmızı kalmaz.
  const KARARLA: Record<string, readonly (readonly [string, string, RegExp?])[]> = {
    'açık uygunsuzlukta kabul edilen hatalı parça kapanışta bırakılır': [
      ['A3 R8 H2 dK2 K6 aK Y6 Y8', '8/0/0 0,5,yok', ACIK], ['A3 R8 H2 dS2 K6 aK Y6', '6/2/0 0,5', ACIK], ['A3 R8 H2 dK2 aK K6', '8/0/0 6', ACIK], ['A3 R8 H2 dK2 aH K6', '3/0/5 3', HURDA], ['B2 A2 R6 H2 dK2 aK K4', '6/0/2 4', ACIK],
      ['N2 B2 C2 R6 K6', '4/0/2 4', BASKA],
    ],
    'bölünmüş işte kabul edilen hatalı parça kırmızı kalmaz': [
      ['M3 R8 H2 dK2 K6', '8/0/0 6'], ['M3 R8 H2 dS2 K6', '6/2/0 6'], ['M3 R8 H2 dW2 K6', '8/0/0 6'], ['M3 R8 H2 dR2 K6', '6/0/2 6'], ['M3 B2 H2 dK2', '6/0/2'], ['M3 mR3 R5 H2 dK2 K3', '5/0/3 3'], ['M3 H2 dK2', '8/0/0'],
      ['M3 R8 H4 dK4 K4', '8/0/0 4'], ['M3 R8 H5 dK5 K3', '8/0/0 3'],
    ],
    'ayrıldıktan sonra reddedilen lotta kabul edilen parça lotun reddiyle karışmaz': [
      ['M3 H3 R5 dK3 K5', '8/0/0 5'], ['M3 H4 R4 dK4 K4', '8/0/0 4'], ['M4 H2 R4 dK2 K4', '8/0/0 4'], ['M3 H2 R6 dS2 K6', '6/2/0 6'], ['M3 H2 R6 dS2', '0/2/6'], ['M3 H3 R2 dK3 K2', '8/0/0 2'], ['M3 H2 R3 dS2', '3/2/3'],
      ['M3 B2 H3 R3 dS3 K3', '3/3/2 3'], ['M3 A2 H3 R5 dS3 K5 aK', '2/3/3 0', ACIK],
    ],
    'reddedilen lottan iki kez ayrılan parça': [['R6 H4 H4 dK4 dK4', '8/0/0'], ['R5 H3 dS3 K5', '5/3/0 2']],
  };
  // Başka nedenle kırmızının adedi hatalı ayırmayla azalmaz da çoğalmaz da; iki ayarda sonuç aynıdır, uyarı farklı olabilir.
  for (const lotlu of [true, false]) test(`başka nedenle kırmızı parçası da ayrılan lot (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const [dizi, beklenen] of [
      ['B2 R6 H8 dK8 K8', '6/0/2'], ['B2 R6 H4 H4 dK4 dK4', '6/0/2'], ['B4 R4 H4 H4 dK4 dK4', '4/0/4'], ['B4 R4 H4 H4 dR4 dK4', '4/0/4'], ['B3 R5 H5 H3 dK5 dK3', '5/0/3'], ['B2 R6 H4 H4 dS4 dW4', '2/4/2'],
    ] as const) {
      const r = await kos(lotlu, dizi);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${dizi}: ${r.lotlar}`);
      assert.ok(!r.uyarilar.some((u) => /eksiye düştü/.test(u)), dizi);
    }
  });
  for (const [ad, diziler] of Object.entries(KARARLA)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // 5620: kapanış, kararını bekleyen ayrılmış parçaya dokunmaz; parça karardan sonra kaydın kararıyla döner.
  test('ayrılan parça kararını beklerken kapanan uygunsuzluk onu da bırakır', async () => {
    const DURUR = /dışında bir nedenle red/;
    for (const d of [
      ['A5 H1 aK dK1', '8/0/0'], ['A5 H1 aK dS1', '7/1/0'], ['A5 H1 aK dW1', '8/0/0'], ['A5 H1 aK dR1', '7/0/1'], ['A5 H1 aK dI', '8/0/0'],
      ['A5 H1 H1 aK dK1 dK1', '8/0/0'], ['A3 A2 H5 aK aK dK5', '8/0/0'], ['A3 A2 H5 aK dK5 aK', '8/0/0', DURUR], ['M3 A5 H2 aK dK2', '8/0/0'],
      ['A5 H3 aK R5 dK3 K5', '8/0/0 5'], ['M3 A2 H3 aK R5 dK3 K5', '8/0/0 5'], ['A5 H3 R5 aK dK3 K5', '8/0/0 5'], ['R8 AR5 H2 aK dK2 K6', '8/0/0 6'], ['B2 A2 H3 aK dK3', '6/0/2'],
      // Kararla gelenin kırmızı kalanı sayıma verilmez.
      ['M4 mR2 H1 R8 H2 dW1 K5 dS2', '5/1/2 5', DURUR],
      ['A5 H1 aH dK1', '3/0/5', DURUR], ['A5 H1 aH dI', '3/0/5'], ['A8 H8 aH dK8', '0/0/8', DURUR], ['A8 H8 aK dK8', '8/0/0'], ['A8 H8 dK8', '0/0/8', DURUR], ['P8 AP8 H8 aK dK8', '0/0/8', DURUR], ['A5 H1 aH C4 dK1', '3/0/1', DURUR], ['A3 A3 H4 aH C1 aK dK4', '4/0/3', DURUR],
      // Kapanışta bırakılmamış parça varsa ayrılan da kalır; kapalı ayarda da böyledir.
      ['A5 H1 aK0 dK1', '3/0/5', DURUR], ['A5 H1 aK0 dI', '3/0/5'], ['A5 H3 A2 aK dK3', '1/0/7', DURUR], ['A5 H3 A2 aK dK3 aK', '8/0/0', DURUR],
    ] as const) await olcul(true, d);
  });
  test('bölünmüş işte ayrılan hatalı parça işin kendi satırından alınır', async () => {
    for (const d of [
      ['J8 R8 M3 mK3 mH1', '2/0/6 3'], ['J8 R8 M3 mK3 mH1 dK K5', '8/0/0 3,5'], ['J8 R8 M3 mK3 mH1 dR K5', '7/0/1 3,5'], ['J8 M3 R5 mH1 dK K5', '8/0/0 5'], ['J8 M3 mR3 mH1', '5/0/3'], ['J8 R8 M3 K5 mH1', '5/0/3 5'],
      ['J8 M5 mR5 H1', '2/0/6'],
    ] as const) await olcul(true, d);
  });
  test('lot numarası değişmeyen ayarda kapanan uygunsuzluğun parçası sonraki reddin kabulünü eksiltmez', async () => {
    for (const d of [['H3 A8 dK3 aK R8 K8', '8/0/0 5'], ['H3 A8 dS3 aK R8 K8', '5/3/0 5'], ['H3 A8 dK3 aK B2 R8 K8', '6/0/2 3', BASKA]] as const) await olcul(false, d);
  });
  // 5574: uygunsuzluk karardan önce açıldıysa kapalı ayarda parça kırmızıdan kırmızıya sayılır; şartlı kararı kapanışta korunur.
  const SARTLI: Record<string, readonly (readonly [string, string, RegExp?])[]> = {
    'şartlı kabul açık uygunsuzlukta kaybolmaz': [
      ['H3 dS3 A5 aK', '5/3/0'], ['H3 A5 dS3 aK', '5/3/0'], ['H3 A3 dS3 aK', '5/3/0'], ['H3 A5 dK3 aK', '8/0/0'], ['H3 A5 dW3 aK', '8/0/0'], ['H3 H2 A3 dS3 dK2 aK', '5/3/0'], ['H3 H2 A3 dK3 dS2 aK', '6/2/0'],
      ['H3 A5 dS3 aH', '0/3/5'], ['H3 A5 dS3 aK A2 aK', '5/3/0'], ['H3 A5 R5 dS3 aK K5', '5/3/0 5'],
    ],
  };
  test('lot numarası değişmeyen ayarda kayıt ayrılan parçayı da tutar: yalnız şartlı kabul edilen adet şartlı döner, ürüne de geçer', async () => {
    for (const [dizi, beklenen, urun, uyari] of [
      ['H3 A8 dS3 aK', '5/3/0', '0/0/0'], ['H3 A8 dS3 aH', '0/0/8', '0/0/0'], ['H3 A8 dK3 aK', '8/0/0', '0/0/0'], ['H3 A8 dW3 aK', '8/0/0', '0/0/0'],
      ['H3 H2 A8 dS3 dK2 aK', '5/3/0', '0/0/0'], ['H3 H2 A8 dK3 dS2 aK', '6/2/0', '0/0/0'], ['H3 A6 dS3 aK', '5/3/0', '0/0/0'],
      ['H3 A8 dS3 U3 aK', '5/0/0', '0/3/0'], ['H3 A8 dS3 U2 aK', '5/1/0', '0/2/0'], ['H3 A8 dS3 U3 U-1 aK', '5/1/0', '0/2/0'], ['H3 A8 dS3 aK U3', '5/0/0', '0/3/0'], ['H3 A8 dK3 U3 aK', '5/0/0', '3/0/0'],
      ['H3 A5 A2 dS3 aK aK', '5/3/0', '0/0/0'],
      ['R8 H3 AR8 dS3 aK', '0/0/8', '0/0/0', ACIK], ['R8 H3 AR8 dS3 aK K5', '5/0/3 5', '0/0/0', ACIK],
    ] as readonly (readonly [string, string, string, RegExp?])[]) await olcul(false, [dizi, beklenen, uyari], { urun });
    // Kolda ayrılan parça; açık ayarda uygunsuzluğa sayılan ham maddenin uyarısı da gelir.
    for (const lotlu of [true, false]) await olcul(lotlu, lotlu ? ['M3 A5 mH2 dS2 aK', '6/2/0', /dışında bir nedenle red/] : ['M3 A5 mH2 dS2 aK', '6/2/0']);
  });
  for (const [ad, diziler] of Object.entries(SARTLI)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // Yalnız açık ayar: kapalıda uyuşmazlık yaratan eski kusur (R4 H3 R5 K5 dK3) bu işin dışındadır. Kurulamayan adım atlanır.
  test('rastgele dizilerde kabul ve karar istenenden çok parça bırakmaz, sonunda yalnız sağlam parça serbesttir', async () => {
    for (let tohum = 1; tohum <= 12; tohum += 1) {
      let x = tohum * 7919;
      const rast = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
      const yalin = tohum % 2 === 1, adlar = yalin ? ['R', 'H', 'd', 'K', 'R', 'H', 'd'] : ['R', 'H', 'd', 'K', 'S', 'A', 'AR', 'N', 'B', 'C', 'aK'];
      const adimlar = [`R${String(4 + rast(5))}`, ...Array.from({ length: 7 }, () => { const a = adlar[rast(adlar.length)]!; return a === 'd' ? `d${'KSWR'[rast(4)]!}` : a === 'aK' ? a : `${a}${String(1 + rast(a === 'R' || a === 'K' ? 8 : 3))}`; })];
      await rastgele(adimlar, yalin, tohum);
    }
  });
  test('bölünmüş lotta birden çok ret: yalnız sunulanın adedi kalkar, torun lotta da izlenir', async () => {
    for (const d of [
      ['R4 R4 H3 K4:1', '4/0/4 4'], ['R4 R4 H3 K4:1 dK3', '7/0/1 4'], ['R4 R4 H3 K8:1 dK3', '7/0/1 4', BASKA], ['R4 R4 H2 K4:1 K4:0 dK2', '8/0/0 4,2'], ['R4 R4 H2 K4:0 K4:1 dK2', '8/0/0 4,2'],
      ['R8 H4 H2 dK4 dK2 K2', '8/0/0 2'], ['R8 H4 H2 K2 dK4 dK2', '8/0/0 2'], ['R4 H3 dK3', '4/0/4'], ['R4 H3 R5 K5 dK3', '8/0/0 5'], ['R8 H4 dK4 H2 dK2 K8', '8/0/0 2'],
      ['R8 L3 K8', '8/0/0 8'], ['L3 R8 K8', '8/0/0 8'], ['L3 R8 H2 K6 dK2', '8/0/0 6'], ['L3 R5 H2 dK2 K3', '8/0/0 3'], ['R8 L3 Z K8', '5/0/3 5'],
      ['A2 R8 H2 K6 aK dK2', '4/0/4 0', ACIK], ['B8 H2 dK2', '0/0/8', /lot reddi dışında/], ['B8 H2 dW2', '0/0/8', /lot reddi dışında/],
    ] as const) await olcul(true, d);
    // Kırmızının nedeni lotundadır: kalkan, başka nedenle kırmızı duran öteki lottan alınmaz. İlk satırlar bölünen lotun, sonuncusu yeni lotundur.
    for (const [dizi, beklenen] of [['L3 B5 R3 K3', ['red 5', 'serbest 3']], ['L3 B3 R5 K5', ['red 3', 'serbest 2', 'serbest 3']]] as const) {
      const { lotlar } = await kos(true, dizi), satirlar = lotlar.split(', ').map((s) => s.split(' '));
      assert.deepEqual(satirlar.map(([, kalite, adet]) => `${kalite!} ${adet!}`), beklenen, `${dizi}: ${lotlar}`);
      assert.deepEqual([new Set(satirlar.slice(0, -1).map(([lot]) => lot)).size, new Set(satirlar.map(([lot]) => lot)).size], [1, 2], lotlar);
    }
  });
  test('aynı lotta aynı anda karar ve kabul: kilitlenmez, toplam aynıdır', async () => {
    for (let i = 0; i < 6; i += 1) {
      const r = await kos(true, i % 2 === 0 ? 'R8 H3 dK3|K5' : 'R8 H3 K5|dK3');
      assert.deepEqual([r.serbest, r.sartli, r.red, r.uyarilar.length], [8, 0, 0, 0], r.lotlar);
    }
  });
});
