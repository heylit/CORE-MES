import type { Db } from '#cekirdek/db.ts';
import type { LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { logoProjeDurumlari } from '../siparisler/disari.ts';
import { belgeProjeNotu } from './kurallar.ts';
import * as s from './sorgular.ts';
import { belgeProjeleri, projeYazimiAcik } from './teklif-projesi.ts';

// 5126: Logo'da projesiz ya da eski projeli duran satış siparişi ve teklifinin notu. Yalnız okur, Logo'ya istek atmaz. Proje kodu
// yazımı kapalıyken not da yoktur.
export async function projeNotlari(
  db: Db, tur: 'siparis' | 'teklif', rozetler: LogoRozetCevabi['durumlar'], simdi: Date,
): Promise<Map<number, { metin: string; sorun: boolean }>> {
  const haller = new Map(rozetler.flatMap((r) => (r.durum === 'logoda' ? [[r.id, r.logodaki?.hal ?? null] as const] : [])));
  const notlar = new Map<number, { metin: string; sorun: boolean }>();
  if (haller.size === 0 || !(await projeYazimiAcik(db))) return notlar;
  const projeli = await belgeProjeleri(db, await logoProjeDurumlari(db, tur, [...haller.keys()]));
  const projeler = [...new Set(projeli.map((x) => x.projeId))];
  if (projeler.length === 0) return notlar;
  const kodlar = await projeKodAdlari(db, projeler);
  const logoda = new Set((await s.logodakiProjeler(db, projeler)).map((x) => x.belgeNo));
  for (const { a, projeId } of projeli) {
    const kod = kodlar.get(projeId)?.kod;
    const not = kod === undefined ? null : belgeProjeNotu({ ...a, kod, projeLogoda: logoda.has(projeId), hal: haller.get(a.belgeId) ?? null }, simdi);
    if (not !== null) notlar.set(a.belgeId, not);
  }
  return notlar;
}
