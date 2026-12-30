import assert from 'node:assert/strict';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { fasonGidisleri } from './servis/fason-gidis.ts';
import { fasonaGidecekYerleri } from './servis/parca-yeri.ts';

// 5695: listenin gösterdiği hazır adet ile sunucunun gidişte kabul ettiği adet birdir. Gidişten hemen önce listeninkini okur (okuma işleminde:
// satır kilitlenemez); dönen işlev gidişin cevabını onunla karşılaştırır. Listede olmayan ya da gidecekten çok istenen gidiş karşılaştırılmaz.
let yarisan = 0;
// Eşzamanlı işlerde okunan ile yazılan arasına öteki iş girer; karşılaştırılmaz.
export async function yaristir<T extends readonly unknown[]>(isler: () => { [K in keyof T]: Promise<T[K]> }): Promise<T> {
  yarisan += 1;
  try { return await Promise.all(isler()) as unknown as T; } finally { yarisan -= 1; }
}
export async function listedekiHazir(vt: Pick<Veritabani, 'okumaTx'>, isEmriId: number, istenen: number): Promise<(c: { durum: number; govde: unknown }) => void> {
  if (yarisan > 0) return () => undefined;
  const hazir = await vt.okumaTx(async (db) => {
    const g = (await fasonGidisleri(db)).find((x) => x.isEmriId === isEmriId);
    return g === undefined || g.gidecek < istenen ? null : (await fasonaGidecekYerleri(db, [g])).get(isEmriId)!.hazir;
  });
  return (c) => {
    if (hazir === null) return;
    const kabulEdilen = (c.govde as { ayrinti?: { hazirAdet?: number } }).ayrinti?.hazirAdet;
    if (c.durum === 200) assert.ok(hazir >= istenen, `liste ${String(hazir)} diyor, ${String(istenen)} adet gitti`);
    else if (c.durum === 409 && kabulEdilen !== undefined) assert.equal(hazir, kabulEdilen, 'listenin hazır adedi gidişin kabul ettiği değil');
  };
}
// Okumanın sorgu sayısı: liste uzadıkça artmadığı bununla ölçülür.
export async function sorguSayisi<T>(vt: Pick<Veritabani, 'okumaTx'>, oku: (db: Db) => Promise<T>): Promise<{ n: number; sonuc: T }> {
  return vt.okumaTx(async (db) => {
    let n = 0;
    const sayan = new Proxy(db, { get: (h, ad) => { const f = Reflect.get(h, ad) as unknown; return typeof f !== 'function' ? f : (...a: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (f as (...x: unknown[]) => unknown).apply(h, a); }; } }) as Db;
    const sonuc = await oku(sayan);
    return { n, sonuc };
  });
}
