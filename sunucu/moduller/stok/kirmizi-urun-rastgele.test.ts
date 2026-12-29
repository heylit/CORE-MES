import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotlarinRedPaylari } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5398 U32, 5414: aynı malzeme lotundan ürün yapan iki işte sayım, azaltma, ilk parça kararı, malzemeye ve ürüne uygunsuzluk açma, üç ayrı kararla
// kapatma ve hurdaya çıkarma rastgele sırayla. Beklenen denemenin kendi sayaçlarındandır.
describe('Uygunsuz malzemeden yapılmış ürün rastgele sırayla (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = uygunsuzlukKarariOrtami('kirmizi_rastgele');
  const { ac, alindi, basla, bekler, denge, emirAc, gonder, ilkParca, isEmriNo, istek, kapat, kapatmayiDene, makineEkle, o, olur, op10, say, tx, yeniFreze, yer } = t;
  const TAMIR = 'Tamir (müşteri onaylı)', YENIDEN = 'Yeniden işle', LOT = 40, IS_BASINA = 20;
  // hurda: Hurda denmiş ya da o karardan sonra sayılmış olabilecek en çok adet; onu hiçbir kapanış bırakmaz.
  interface Is { e: Emir; adim: number; urun: number | null; saglam: number; bekleyen: number; ret: number; cikan: number; hurda: number }
  const topla = (l: readonly number[]): number => l.reduce((n, m) => n + m, 0);
  const kalite = async (parti: number | null): Promise<[number, number, number]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]);
    const m = (q: string): number => l.find((x) => x.q === q)?.m ?? 0;
    return [m('serbest'), m('karar_bekliyor'), m('red')];
  };
  const sayilan = (i: Is): number => i.saglam + i.bekleyen + i.ret;

  const yurut = async (tohum: number, izin: { hurda: boolean; fire: boolean; yeniden?: false }): Promise<void> => {
    let x = tohum * 7919;
    const zar = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
    await yeniFreze();
    const isAc = async (g: Parameters<typeof emirAc>[1] = {}): Promise<Is> => {
      const e = await emirAc(IS_BASINA, { adimlar: 2, ...g });
      await op10(e, IS_BASINA);
      await alindi(await gonder(e, IS_BASINA), IS_BASINA);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, await makineEkle(yer.freze.id)]);
      await basla(e.id);
      return { e, adim: await isEmriNo(e.id, 20), urun: null, saglam: 0, bekleyen: 0, ret: 0, cikan: 0, hurda: 0 };
    };
    const ilk = await isAc(), isler = [ilk, await isAc({ ist: ilk.e.ist, parti: ilk.e.parti })], malzeme = ilk.e.parti;
    const acik: string[] = [], urunun = new Map<string, Is>(), yapilan: string[] = [];
    let hurdali = false;
    const lotlar = (): number[] => [malzeme, ...isler.flatMap((i) => i.urun ?? [])];
    const urunuOku = async (i: Is): Promise<void> => { i.urun ??= (await o().vt.tek<{ id: number | null }>('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [i.e.id, malzeme]))!.id; };
    // Sorulan lotlara `adet` ile yazar; pencere sormuyorsa kayıt o an kapanır.
    const kapatan = async (kimlik: string, mrb: string, adet: (enCok: number) => number): Promise<string> => {
      const c = await kapatmayiDene(kimlik, mrb);
      if (c.durum === 200) return 'sormadı';
      const l = c.govde.ayrinti!.karantinaPartileri!.map((p) => ({ partiId: p.partiId, miktar: String(adet(Number(p.redMiktar))) }));
      await kapat(kimlik, mrb, l);
      return l.map((p) => `${String(lotlar().indexOf(p.partiId))}:${p.miktar}`).join(' ');
    };
    const enCok = (n: number): number => n;
    // Öteki işin de aynı istasyonda kırmızı ürünü varsa azaltma sayılandan azına izin verebilir (5345); o zaman hiçbir şey yazılmaz.
    const azaltilir = (azalt: () => Promise<unknown>): Promise<boolean> => azalt().then(() => true, (h: unknown) => {
      if (h instanceof Error && /bu istasyondan (en çok|ayrıldı)/.test(h.message)) return false;
      throw h;
    });
    const olaylar: Record<string, (i: Is) => Promise<string | null>> = {
      say: async (i) => { const n = 1 + zar(4); if (sayilan(i) + n > IS_BASINA) return null; await say(i.e.id, n); i.saglam += n; if (hurdali) i.hurda += n; await urunuOku(i); return `say ${n}`; },
      bekler: async (i) => { const n = 1 + zar(4); if (sayilan(i) + n > IS_BASINA) return null; await bekler(i.e, n); i.bekleyen += n; if (hurdali) i.hurda += n; await urunuOku(i); return `bekler ${n}`; },
      azalt: async (i) => { if (i.saglam === 0 || i.cikan > 0) return null; const n = 1 + zar(i.saglam); if (!(await azaltilir(() => say(i.e.id, -n)))) return null; i.saglam -= n; return `azalt ${n}`; },
      bekleyeniAzalt: async (i) => { if (i.bekleyen === 0 || i.cikan > 0) return null; const n = 1 + zar(i.bekleyen); if (!(await azaltilir(() => bekler(i.e, -n)))) return null; i.bekleyen -= n; return `bekleyeni azalt ${n}`; },
      onay: async (i) => { if (i.bekleyen === 0) return null; await ilkParca(i.e, 'onay', i.adim); i.saglam += i.bekleyen; i.bekleyen = 0; return 'onay'; },
      ret: async (i) => { if (i.bekleyen === 0) return null; await ilkParca(i.e, 'ret', i.adim); i.ret += i.bekleyen; i.bekleyen = 0; return 'ret'; },
      acMalzeme: async () => {
        const [s, b] = await kalite(malzeme);
        if (acik.length >= 3 || s + b === 0) return null;
        const k = `orn-kr-${String(tohum)}-${String(yapilan.length)}`, adet = zar(2) === 0 ? undefined : 1 + zar(s + b);
        await ac(k, malzeme, adet);
        acik.push(k);
        return `malzemeye aç ${String(adet ?? 'tam')}`;
      },
      acUrun: async (i) => {
        if (acik.length >= 3 || i.urun === null || topla(await kalite(i.urun)) === 0) return null;
        const k = `orn-kr-${String(tohum)}-${String(yapilan.length)}`;
        await ac(k, i.urun);
        acik.push(k);
        urunun.set(k, i);
        return 'ürüne aç';
      },
      kapat: async () => {
        if (acik.length === 0) return null;
        const [k] = acik.splice(zar(acik.length), 1), mrb = zar(3) === 0 && izin.yeniden !== false ? YENIDEN : TAMIR;
        return `${mrb} ${await kapatan(k!, mrb, (n) => (zar(3) === 0 ? zar(n + 1) : n))}`;
      },
      hurda: async () => { if (!izin.hurda || acik.length === 0) return null; const [k] = acik.splice(zar(acik.length), 1), u = urunun.get(k!); await kapat(k!, 'Hurda'); if (u === undefined) hurdali = true; else u.hurda += (await kalite(u.urun))[2]; return u === undefined ? 'hurda' : `hurda, ürünü ${String(isler.indexOf(u))}`; },
      fire: async (i) => {
        const red = (await kalite(i.urun))[2];
        if (!izin.fire || red === 0) return null;
        const n = 1 + zar(Math.min(3, red));
        const s = (await o().vt.tek<{ m: number; k: number }>('SELECT malzeme_id::int AS m, konum_id::int AS k FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = \'red\' AND miktar >= $2', [i.urun, n]))!;
        await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: s.m, konumId: s.k, partiId: i.urun, miktar: String(n), cikisNedeni: 'fire', kaliteDurumu: 'red', aciklama: 'ORN' }));
        i.cikan += n;
        return `fire ${n}`;
      },
    };

    const denetim = async (): Promise<void> => {
      const paylar = await tx((db) => lotlarinRedPaylari(db, lotlar()));
      for (const parti of lotlar()) {
        const pay = (paylar.get(parti)?.paylar ?? []).reduce((n, p) => n + p.miktar, 0n);
        assert.equal(Number(pay) / 1000, (await kalite(parti))[2], `lot ${String(lotlar().indexOf(parti))}: payların toplamı kırmızı bakiye`);
      }
      assert.equal(topla(await kalite(malzeme)), LOT - topla(isler.map(sayilan)), 'malzemenin toplamı');
      for (const [n, i] of isler.entries()) {
        const [serbest, bekleyen, red] = await kalite(i.urun);
        assert.equal(serbest + bekleyen + red, sayilan(i) - i.cikan, `iş ${String(n)}: ürünün toplamı`);
        assert.ok(serbest <= i.saglam && bekleyen <= i.bekleyen && red >= i.ret - i.cikan, `iş ${String(n)}: reddedilmiş ya da bekleyen ürün serbest`);
      }
      await denge();
    };
    const SECENEKLER = ['say', 'say', 'say', 'bekler', 'bekler', 'azalt', 'bekleyeniAzalt', 'onay', 'ret', 'acMalzeme', 'acMalzeme', 'acUrun', 'kapat', 'kapat', 'hurda', 'fire'];
    let siradaki = '';
    try {
      for (let kalan = 12 + zar(6), deneme = 0; kalan > 0 && deneme < 200; deneme += 1) {
        const n = zar(2);
        siradaki = `${SECENEKLER[zar(SECENEKLER.length)]!}`;
        const yapildi = await olaylar[siradaki]!(isler[n]!);
        if (yapildi === null) continue;
        yapilan.push(`${String(n)} ${yapildi}`);
        await denetim();
        kalan -= 1;
      }
      // Açıklar en çok adetle kapanır, sonra her lota son bir uygunsuzluk açılıp yine en çok adetle kapanır.
      siradaki = 'hepsi tamir';
      for (const k of acik.splice(0)) await kapatan(k, TAMIR, enCok);
      // 5471: malzemenin son kapanışı, onu hangi uygunsuzluk almış olursa olsun ondan yapılan ürünü de sorar; kendi uygunsuzluğu hiç açılmamış ürün kırmızı kalmaz.
      if (izin.yeniden === false && topla(await kalite(malzeme)) > 0) {
        siradaki = 'malzemenin son kapanışı';
        await ac(`orn-kr-${String(tohum)}-malzeme`, malzeme);
        await kapatan(`orn-kr-${String(tohum)}-malzeme`, TAMIR, enCok);
        for (const [n, i] of isler.entries()) if (![...urunun.values()].includes(i)) assert.equal((await kalite(i.urun))[2], i.ret, `iş ${String(n)}: sorulmamış ürün kırmızı kaldı`);
      }
      for (const [n, parti] of lotlar().entries()) {
        if (topla(await kalite(parti)) === 0) continue;
        const k = `orn-kr-${String(tohum)}-son-${String(n)}`;
        await ac(k, parti);
        await kapatan(k, TAMIR, enCok);
      }
      yapilan.push('hepsi tamir');
      await denetim();
      if (!hurdali) assert.deepEqual(await kalite(malzeme), [LOT - topla(isler.map(sayilan)), 0, 0], 'malzemede kırmızı kalmaz');
      for (const [n, i] of isler.entries()) {
        const urun = await kalite(i.urun);
        if (!hurdali && i.hurda === 0 && i.cikan === 0) assert.deepEqual(urun, [i.saglam, i.bekleyen, i.ret], `iş ${String(n)}: uygunsuzluk hiç açılmamış gibi`);
        else assert.ok(urun[2] <= i.ret + i.hurda, `iş ${String(n)}: sağlam ürün kırmızıda kaldı`);
      }
    } catch (h) {
      const duran = await Promise.all(lotlar().map(kalite));
      const sayaclar = isler.map((i) => [i.saglam, i.bekleyen, i.ret, i.cikan, i.hurda]);
      throw new Error(`tohum ${String(tohum)}: ${yapilan.join(', ')} (${siradaki}); sayaç ${JSON.stringify(sayaclar)}, duran ${JSON.stringify(duran)}: ${h instanceof Error ? h.message : String(h)}`, { cause: h });
    }
  };

  const [ilk, son] = (process.env.ORN_TOHUM ?? '').split('-').map(Number);
  for (const [ad, izin, bas] of [
    ['hurda kararı ve çıkış yokken sonunda ürün sayaçlarla aynıdır', { hurda: false, fire: false }, 1],
    ['kırmızı ürün hurdaya çıkarken', { hurda: false, fire: true }, 1001],
    ['Hurda kararı ve çıkış varken', { hurda: true, fire: true }, 2001],
    ['bütün uygunsuzluklar Tamir ile kapanırken', { hurda: false, fire: false, yeniden: false }, 3021],
  ] as const) {
    for (let n = ilk || 1; n <= (son ?? 4); n += 1) test(`U32 ${ad}, sıra ${String(bas + n - 1)}`, () => yurut(bas + n - 1, izin));
  }
});
