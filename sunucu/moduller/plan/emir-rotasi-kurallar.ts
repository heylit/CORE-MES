import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';

// 5528 (1609 a, ADR 0027): açık emir açıldığı rotayla planlanır. Motor işi ürünün tek rotasıyla dizer; revizyonu ürünün yürürlükteki standart
// revizyonu olmayan emir (ve çok katmanlı emrin düğümü) motora giden kopyada kendi revizyonunun kaydına bağlanır: "<ürün>~<revizyon>".
// Kaydın `asil` alanı ürünün kendisidir: ağırlık, aile, öğrenme ve toplamlar ona bakar, ürün listeleri kaydı göstermez. Adımın `asilSeq` alanı
// aynı operasyonun ürünün yürürlükteki rotasındaki sırasıdır; orada yoksa alan yoktur. Biten ve iptal emir plana girmez, dokunulmaz.
type Emirler = NonNullable<DurumCevabi['emirler']>;
type Emir = Emirler['orders'][number];
type Kalem = NonNullable<DurumCevabi['items']>[number];
type Rota = NonNullable<DurumCevabi['routes']>[string];
type Adim = Rota['steps'][number];
export type RotaKaydi = Kalem & { asil?: string };

export const dugumAnahtari = (emirId: string, dugum: string): string => `${emirId}|${dugum}`;

// dugumRevizyonlari: dugumAnahtari -> düğümün patlatmada donmuş revizyonu; bilinmeyen düğüm ürününün yürürlükteki rotasında kalır.
// Kalemi ya da revizyonu okunamayan (adımı olmayan) emir de olduğu gibi kalır (uyarısını plan yazar).
export function emirRotalariniAyir<T extends Pick<DurumCevabi, 'items' | 'routes' | 'routeRevs' | 'emirler'>>(
  d: T, dugumRevizyonlari: ReadonlyMap<string, number> = new Map(),
): T {
  const { items, routes, routeRevs, emirler } = d;
  if (items == null || routes == null || routeRevs == null || emirler == null) return d;
  const revizyonlar = new Map(routeRevs.map((r) => [r.id, r]));
  const yururlukte = new Map(routeRevs.flatMap((r) => (r.status === 'yururlukte' && r.rotaStandart ? [[r.itemId, r.id] as const] : [])));
  const kalemler = new Map(items.map((i) => [i.id, i]));
  const ekKalemler = new Map<string, RotaKaydi>(), ekRotalar: Record<string, Rota> = {}, ekRevizyonlar: typeof routeRevs = [];
  const kayda = (itemId: string, revizyon: string | null): string => {
    if (revizyon === null || yururlukte.get(itemId) === revizyon) return itemId;
    const r = revizyonlar.get(revizyon), kalem = kalemler.get(itemId);
    if (r === undefined || kalem === undefined || r.itemId !== itemId || r.data.steps.length === 0) return itemId;
    const id = `${itemId}~${revizyon}`;
    if (!ekKalemler.has(id)) {
      const asilSirasi = new Map((routes[itemId]?.steps ?? []).flatMap((s) => (s.operasyonId === undefined ? [] : [[s.operasyonId, s.seq] as const])));
      const data = { ...r.data, steps: r.data.steps.map((s): Adim & { asilSeq?: number } => {
        const seq = s.operasyonId === undefined ? undefined : asilSirasi.get(s.operasyonId);
        return seq === undefined ? s : { ...s, asilSeq: seq };
      }) };
      ekKalemler.set(id, { ...kalem, id, asil: itemId });
      ekRotalar[id] = data;
      ekRevizyonlar.push({ ...r, id: `${r.id}~`, itemId: id, data });
    }
    return id;
  };
  const orders = emirler.orders.map((o): Emir => {
    if (o.status === 'tamam' || o.status === 'iptal') return o;
    const itemId = kayda(o.itemId, o.rev);
    if (o.dugumler === undefined) return itemId === o.itemId ? o : { ...o, itemId };
    return { ...o, itemId, dugumler: o.dugumler.map((x) => {
      const r = dugumRevizyonlari.get(dugumAnahtari(o.id, x.dugum));
      return r === undefined ? x : { ...x, itemId: kayda(x.itemId, String(r)) };
    }) };
  });
  if (ekKalemler.size === 0) return d;
  return {
    ...d, items: [...items, ...ekKalemler.values()], routes: { ...routes, ...ekRotalar }, routeRevs: [...routeRevs, ...ekRevizyonlar], emirler: { ...emirler, orders },
  };
}
