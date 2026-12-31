// Ayıklanan ve bölünen lotun reddi testlerinin ortak adım dili (ayiklanan-lot-reddi, ayiklanan-lot-karari, bolunen-lot-reddi). Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { hataliKarariVer, isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, yenidenKabulDurumu, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kullanilabilirRezervler } from './servis/rezerv-emri.ts';
import { rezerveler } from './sorgular.ts';
import { BIRAK, type SoyIsi, soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

const KARARLAR = { H: 'hurda', K: 'kabul', S: 'sartli_kabul', W: 'rework', R: 'red' } as const;
interface Adim { o: string; oldu: boolean; once: number; sonra: number; acik: number }
// Mal alınınca, işe verilmeden çağrılır (lotun sahibini yazmak için).
export type Alinca = (isler: readonly Emir[], parti: number) => Promise<void>;
type Izleyici = (a: Adim) => void;
interface Sonuc { serbest: number; sartli: number; red: number; uyarilar: string[]; kabuller: (number | string)[]; lotlar: string; urun: string; ayrilan: string; stoksuz: boolean }
export const HURDA = /serbest bırakmayan bir kararla kapanmış/, ACIK = /açık uygunsuzluk/, BASKA = /başka nedenle red/;
// Sırayla adımlar, beklenen serbest/şartlı/kırmızı ve kabullerin bıraktığı, varsa uyarının parçası.
// Üretim lotu akışı açıkken bölünen işin payı kendi lotundadır (5500): bölmeden sonra ana lotun reddi ve kabulü yalnız ana lottakini kapsar.
export interface AyaraGore { acik: string; kapali: string; acikUyari?: RegExp }
export type Dizi = readonly [string, string | AyaraGore, RegExp?];

// describe içinde bir kez çağrılır.
export function ayiklamaOrtami(onek: string, { adimlar }: { adimlar?: 4 } = {}) {
  const t = soyOrtami(onek);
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
  // kabulü (5572: önce kalkacak sayılır; açık uygunsuzluk tutuyorsa "tutuyor", kalkacak yoksa "yok" yazılır, kabul yapılmaz); H3 hatalı ayır, dK3 sıradaki hatalının kararı, dK1k yalnız birine (K kabul,
  // S şartlı, W rework, R red, H hurda, I kaydın iptali); N2 ayır ve "Hurda" ile kapat, S2 reddedilenden say ve "Hurda" ile kapat, A2 açık kayıt (AR2 reddedilenden, AP2 bekleyenden), aK "Kullan" (aK0 hiç bırakmadan), aH "Hurda" ile
  // kapat; T4 lotun bu adımda sağlam sayılanı; X2 son sayımın sarf ettiği kırmızı yan malzeme; J8 işin adedi (OP 10 bitmiş; J20'de sürüyor), O12 OP 10'dan böl, mW kol rework'e verilen parçanın koludur, M3 işi böl, mH3 koldan hatalı ayır, mT3 kolda say, mR3, mK3, mY3 kolun lotunun kararı, D5 sekizi 5 ve 3 olarak partilere dağıt (kol ilk partidir), mM1 onu böl (sonraki kararlar yeni kolundur), MI kolun iptali, MB kolun ana işe katılması; B2 başka nedenle kırmızı, P2 kararını bekler; C2 kırmızıdan stok çıkışı, E3 hatalı lotundan; L3 lottan elle lot ayır, Z son ayrılanı başka işin yap; U3 son adımda say (U-1 azalt).
  const kos = async (lotlu: boolean, dizi: string, izle?: Izleyici, sonAdim = false, alinca?: Alinca): Promise<Sonuc> => {
    const x: SoyIsi = await t.kur(lotlu, { a: 8, sayilan: 8, b: 0, ...(adimlar === undefined ? {} : { adimlar }), ...(alinca === undefined ? {} : { alinca }) }), y = await t.kisi('yonetici'), isEmriId = await t.isEmriNo(x.a.id, 20), redler: string[] = [], hatalilar: number[] = [], kolunHatalilari = new Set<number>();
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
    let sonda = false, stoksuz = false, kol: typeof lotun | null = null, kolRed: string[] = [];
    // Bölme sırasıyla kollar; `@2` ikincisini etkin kol yapar. Her kolun ret numaraları kendisinindir.
    const kollar: { kol: typeof lotun; red: string[] }[] = [], baslayan = new Set<number>();
    const kolYap = async (id: number): Promise<void> => { kol = { ...lotun, uretimEmriId: id, isEmriId: await t.isEmriNo(id, 20) }; kolRed = []; kollar.push({ kol, red: kolRed }); };
    const opBitti = () => t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 8 WHERE uretim_emri_id = $1 AND op_no = 10", [x.a.id]);
    const surumu = (id: number) => t.ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [id]);
    const adet = async (k: string): Promise<number> => (await satirlar()).filter((s) => s.k === k).reduce((a, s) => a + s.m, 0);
    const bosta = async (): Promise<number> => await adet('serbest') + await adet('sartli');
    const adim = async (o: string): Promise<void> => {
      const n = Number(/^(?:@|[a-zA-Z]+)(-?\d*)/.exec(o)![1]), kolun = /^m[RKY]/.test(o), is = kolun ? kol! : lotun, kararlar = kolun ? kolRed : redler, ne = kolun ? o.slice(1) : o, yeniLot = `ORN-YENI-${String(is.uretimEmriId)}`;
      if (o.startsWith('@')) { const z = kollar[n - 1]!; kol = z.kol; kolRed = z.red; }
      else if (/^a[KH]0?$/.test(o)) { const a = aciklar.shift()!; await t.kapandi(a.k, a.g, a.surum, o === 'aH' ? 'Hurda' : BIRAK, o === 'aK0' ? '0' : undefined); }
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
        await kolYap(id);
      } else if (/^(m?M|O)\d/.test(o)) {
        const id = o.startsWith('m') ? kol!.uretimEmriId : x.a.id;
        const c = await t.olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/bol`, { adimSira: await t.ekle('SELECT sira AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, o.startsWith('O') ? 10 : 20]), adet: n, surum: await surumu(id), birlesmeOpNo: o.startsWith('m') || adimlar === undefined ? 30 : 40 }));
        await kolYap(c.altEmirId);
      } else if (o === 'MI') await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol!.uretimEmriId)}/iptal`, { surum: await surumu(kol!.uretimEmriId) }));
      else if (o.startsWith('D')) {
        const c = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(x.a.id)}/partilere-dagit`, { surum: await surumu(x.a.id), partiler: [{ adet: n }, { adet: 8 - n }] }));
        await kolYap(c.altEmirIdleri[0]!);
      }
      else if (o === 'MB') await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.a.id)}/birlestir`, { kaynakEmirId: kol!.uretimEmriId, surum: await surumu(x.a.id), kaynakSurum: await surumu(kol!.uretimEmriId) }));
      else if (/^m[HT]/.test(o)) {
        const { uretimEmriId: id, isEmriId: kolAdimi } = kol!;
        if (!baslayan.has(id)) {
          await opBitti();
          const makine = await t.makineEkle(x.a.ist.id);
          await t.tx((db) => isEmriKaynagiYaz(db, y, kolAdimi, { tur: 'makine', id: makine }));
          await t.adimaBasla({ ...x.a, id }, 20);
          baslayan.add(id);
        }
        if (o.startsWith('mT')) { await t.adimaSay({ ...x.a, id }, 20, n); return; }
        hatalilar.push((await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: Number(o.slice(2)), isEmriId: kolAdimi }))).kayitId);
        kolunHatalilari.add(hatalilar.at(-1)!);
      } else if (o === 'dI') {
        const kayitId = hatalilar.shift()!;
        await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(kolunHatalilari.has(kayitId) ? kol!.uretimEmriId : x.a.id)}/hatali-kayitlari/${String(kayitId)}/iptal`));
      }
      else if (o.startsWith('d')) {
        const kayitId = hatalilar.shift()!, beklenenAdet = (await t.o().sahip.sorgu<{ adet: number }>('SELECT adet FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayitId]))[0]!.adet;
        const s = await t.tx((db) => hataliKarariVer(db, y, kayitId, { karar: KARARLAR[o[1] as keyof typeof KARARLAR], not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(o.endsWith('k') ? { adet: Number.parseInt(o.slice(2), 10) } : {}) }));
        if (s.kalan !== null) hatalilar.unshift(s.kalan.kayitId);
        if (s.uyari !== null) uyarilar.push(s.uyari);
      } else if (/^A[RP]/.test(o)) await kayit(n, kirmizidan(n, o[1] === 'P' ? 'karar_bekliyor' : 'kirmizi'), null);
      else if (o.startsWith('A')) await kayit(n, t.isli(n), null);
      else if (o.startsWith('N')) await kayit(n, t.isli(n), 'Hurda');
      else if (o.startsWith('S')) await kayit(n, kirmizidan(n), 'Hurda');
      else if (ne.startsWith('R')) { kararlar.push(`ORN-${o}-${String(kararlar.length)}-${String(is.uretimEmriId)}`); await t.tx((db) => istasyonLotKarari(db, { ...is, adet: String(n), karar: 'ret', lotNo: kararlar.at(-1)!, redler: [...kararlar.slice(0, -1), yeniLot] })); }
      else if (ne.startsWith('K')) {
        const sira = o.split(':')[1], c = await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...is, adet: String(n), lotNo: yeniLot, redler: sira === undefined ? kararlar : [redler[Number(sira)]!] }));
        kabuller.push(Number(c.serbest));
        if (c.uyari !== null) uyarilar.push(c.uyari);
      } else if (ne.startsWith('Y')) {
        const g = { ...is, adet: String(n), redler: [...kararlar, yeniLot], sunulan: n }, once = JSON.stringify(await satirlar());
        const { kalkacak, engel } = await t.tx((db) => yenidenKabulDurumu(db, g));
        assert.equal(JSON.stringify(await satirlar()), once, 'yalnız okur');
        if (kalkacak === 0) { kabuller.push(engel === null ? 'yok' : 'tutuyor'); return; }
        assert.equal(engel, null);
        const c = await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...g, lotNo: yeniLot, kabulden: true }));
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
  const olcul = async (lotlu: boolean, [dizi, ayaraGore, ortakUyari]: Dizi, { sonAdim, urun, alinca }: { sonAdim?: boolean; urun?: string; alinca?: Alinca } = {}): Promise<void> => {
    const [beklenen, uyari] = typeof ayaraGore === 'string' ? [ayaraGore, ortakUyari] : lotlu ? [ayaraGore.acik, ayaraGore.acikUyari ?? ortakUyari] : [ayaraGore.kapali, ortakUyari];
    const r = await kos(lotlu, dizi, undefined, sonAdim, alinca), ad = `${lotlu ? 'açık' : 'kapalı'} ${dizi}: ${r.lotlar} ${r.uyarilar.join(' ')}`;
    assert.equal(`${[r.serbest, r.sartli, r.red].join('/')} ${r.kabuller.join(',')}`.trim(), beklenen, ad);
    if (urun !== undefined) assert.equal(r.urun, urun, ad);
    assert.ok(!r.uyarilar.some((u) => /eksiye düştü/.test(u)), ad);
    // Kolun bütün parçası reddedilince gelen "Emir durdu" emrin durumunu anlatır; kırmızının nedenine dair uyarı değildir.
    const kirmizili = r.uyarilar.filter((u) => /red/.test(u) && !u.startsWith('Emir durdu:')).join(' ');
    if (uyari === undefined) assert.equal(kirmizili, '', ad); else assert.match(kirmizili, uyari, ad);
    if (uyari === ACIK) assert.doesNotMatch(r.uyarilar.join(' '), /ayırt edilemedi/, `nedeni yazılan parça için ikinci uyarı yazılmaz: ${ad}`);
  };
  return { t, kos, rastgele, olcul };
}
