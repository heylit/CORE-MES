import { ATOLYE_ROLLERI, DEPO, OPERATOR, PLANLAMA, Durdu, hataKos } from '../hata/atolye.ts';
import type { Atolye, Emir, IsEmri } from '../hata/atolye.ts';
import { birlikte, kilitGozcusuAc } from '../hata/kilit.ts';
import type { KilitGozcusu } from '../hata/kilit.ts';
import { alan, liste, sayi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';
import type { Cevap } from '../senaryo.ts';

// Y11 (4742, 4862; KURGU T29): aynı emre iki işlem, biri ötekini gerçekten beklerken, iki sırayla. Beklemenin kendisi veritabanından görülür;
// görülmezse sınanmış sayılmaz. Ad gönderme sırasını söyler; hangisinin önce yazdığı ölçülmez. Beklenen: 5xx yok; terminal sayımı ile elle giriş ikisi de yazılır (sıra fark etmez); Bitir ile elle girişte
// ya giriş önce yazılır ve bitişe katılır ya da reddedilir. Her hâlde işlenmiş parça sayılan kadardır.
const DENEME = 8;
type Is = readonly [string, () => Promise<Cevap>];

const kabul = (c: Cevap): boolean => c.durum === 200 && (alan(c.govde, 'reddedilen') === undefined || liste(c.govde, 'reddedilen').length === 0);

export default senaryo({
  ad: 'hata-ayni-anda',
  roller: ATOLYE_ROLLERI,
  sonAdim: () => 'Y11: önce Bitir, ardından elle giriş gönderilir',
  kos: (b) => hataKos(b, async (a) => {
    const gozcu = await kilitGozcusuAc();
    if (gozcu === null) { b.denenmedi(DEPO, 'Y11: aynı anda iki işlem', 'Denetçi kullanıcısı yok; bekleme görülemez.'); return; }
    try { await kosul(a, gozcu); } finally { await gozcu.kapat(); }
  }),
});

export async function kosul(a: Atolye, gozcu: Pick<KilitGozcusu, 'emirBekleyeni'>): Promise<void> {
  const ist = await a.istasyonlar(['torna', 'freze']);
  const p = await a.parca(ist);
  const e = await a.emirAc(p, ist, 60);
  await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 60));
  const op = e.isler[0] as IsEmri;
  await a.baslat(e, op);
  await a.ilkParca(e, op);
  const s = await a.tamam(PLANLAMA, 'elle giriş seçenekleri', 'GET', '/api/adimli-emirler/elle-hareket/secenekler');
  const operatorId = sayi(liste(s, 'operatorler')[0], 'id');
  let sayilan = 0;

  const say = (): Is => ['sayım', () => a.kayitIste(OPERATOR, 'counts', [a.satir(op, { kind: 'good', delta: 1 })])];
  const elle = (): Is => ['elle giriş', () => a.b.rol(PLANLAMA).istek('POST', `/api/adimli-emirler/${String(e.id)}/elle-hareket`,
    { isEmriId: op.id, baslangic: null, bitis: null, saglam: 1, hurda: 0, hurdaNedeniId: null, operatorId, makineId: null, not: null, engelOnayi: true })];
  const bitir = (): Is => ['Bitir', () => a.kayitIste(OPERATOR, 'events', [a.satir(op, { state: 'done' })])];

  const dene = async (ad: string, isler: () => readonly [Is, Is], sonra: (c: readonly Cevap[]) => Promise<void> | void): Promise<void> => {
    for (let i = 0; i < DENEME; i += 1) {
      let bekledi = false;
      const gecti = await a.b.adim(OPERATOR, `${ad} (${String(i + 1)}. deneme)`, async () => {
        const cift = isler();
        const r = await birlikte(gozcu, e.id, cift.map((x) => x[1]));
        bekledi = r.bekledi;
        await sonra(r.sonuclar);
        const g = await oku(a, e, op);
        const uygun = r.sonuclar.every((c) => c.durum < 500) && g.saglam === sayilan && g.islenmis === sayilan && g.ham === 60 - sayilan && g.eksi === 0;
        return { beklenen: `5xx yok; sağlam ${String(sayilan)}, işlenmiş ${String(sayilan)}, ham ${String(60 - sayilan)}, eksi 0`,
          gelen: `${r.sonuclar.map((c) => c.durum).join(', ')}; sağlam ${String(g.saglam)}, işlenmiş ${String(g.islenmis)}, ham ${String(g.ham)}, eksi ${String(g.eksi)}; ${bekledi ? 'biri bekledi' : 'bekleme görülmedi'}`,
          ileti: JSON.stringify(r.sonuclar.map((c) => c.govde)).slice(0, 500), ...(uygun ? {} : { sonuc: 'dustu' as const }) };
      });
      if (!gecti) throw new Durdu(ad);
      if (bekledi) {
        await a.sayilar(DEPO, ad, `elle hesap; bekleme ${String(i + 1)}. denemede görüldü`, { saglam: sayilan, islenmis: sayilan, ham: 60 - sayilan, eksi: 0 }, () => oku(a, e, op));
        return;
      }
    }
    a.b.denenmedi(OPERATOR, ad, `${String(DENEME)} denemede kilitte bekleme görülmedi; çakışma sınanmadı.`);
  };

  const ikisiDe = (c: readonly Cevap[]): void => {
    sayilan += c.filter(kabul).length;
    if (!c.every(kabul)) throw new Error(`Biri reddedildi: ${JSON.stringify(c)}`.slice(0, 600));
  };
  await dene('Y11: önce sayım, ardından elle giriş gönderilir', () => [say(), elle()], ikisiDe);
  await dene('Y11: önce elle giriş, ardından sayım gönderilir', () => [elle(), say()], ikisiDe);

  const bitiste = (girisSirasi: number) => async (c: readonly Cevap[]): Promise<void> => {
    if (kabul(c[girisSirasi] as Cevap)) sayilan += 1;
    if (!kabul(c[1 - girisSirasi] as Cevap)) throw new Error(`Bitir reddedildi: ${JSON.stringify(c)}`.slice(0, 600));
    // Sonraki deneme açık işle başlar: bitiş "Devam et" ile geri alınır.
    await a.tamam(OPERATOR, 'bitişi geri al', 'POST', `/api/adimli-emirler/${String(e.id)}/is-emirleri/${String(op.id)}/bitisi-geri-al`);
    await a.baslat(e, op);
  };
  await dene('Y11: önce elle giriş, ardından Bitir gönderilir', () => [elle(), bitir()], bitiste(0));
  await dene('Y11: önce Bitir, ardından elle giriş gönderilir', () => [bitir(), elle()], bitiste(1));
}

async function oku(a: Atolye, e: Emir, op: IsEmri): Promise<{ saglam: number | null; islenmis: number; ham: number; eksi: number }> {
  const d = await a.duran(e.parca.hammaddeNo, `IST-${String(op.ist.id)}`);
  return { saglam: (await a.sayim(e, op.id)).saglam, islenmis: d.islenmis, ham: d.ham, eksi: d.eksi };
}
