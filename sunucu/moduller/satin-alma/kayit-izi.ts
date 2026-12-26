import type { Db } from '#cekirdek/db.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { AcilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { defterIzleri } from '../denetim/disari.ts';
import { kayitIzleri } from '../kisiler/disari.ts';

type TeklifIzi = NonNullable<AcilisCevabi['teklifIzleri']>[number];

// 5047: siparişin açanı ve son düzenleyeni satırda tutulmaz, defterden okunur. Logo eşitleme sütunları deftere girmez, teslim stokta tutulur:
// ikisi de siparişi düzenlemiş saymaz.
export async function siparisIzleri(
  db: Db, talepler: AcilisCevabi['talepler'],
): Promise<NonNullable<AcilisCevabi['siparisIzleri']>> {
  const siparisler = talepler.flatMap((t) => (t.karar?.siparisler ?? []).map((s) => ({ talepId: t.id, teklifId: s.teklifId })));
  const ham = await defterIzleri(db, 'satin_alma_siparis', siparisler.map((s) => ({ talep_id: s.talepId, teklif_id: s.teklifId })));
  return (await kayitIzleri(db, ham)).map((iz, i) => ({ ...siparisler[i]!, iz }));
}

export async function teklifIzleri(db: Db, talepler: AcilisCevabi['talepler']): Promise<TeklifIzi[]> {
  const teklifler = talepler.flatMap((t) => t.teklifler.map((q) => ({ talepId: t.id, teklifId: q.id })));
  const ham = await defterIzleri(db, 'satin_alma_teklif', teklifler.map((q) => ({ talep_id: q.talepId, id: q.teklifId })));
  return (await kayitIzleri(db, ham)).map((iz, i) => ({ ...teklifler[i]!, iz }));
}

// Açan ve açılış anı talebin kendi satırındadır (defterden eski talepte de bilinir, ayrılan talepte açan kaynağınkidir); düzenleyen defterdendir.
export async function talepIzleri(db: Db, talepler: readonly { id: string; acanKisiId: number | null; olusturma: string }[]): Promise<KayitIzi[]> {
  const ham = await defterIzleri(db, 'satin_alma_talep', talepler.map((t) => ({ id: t.id })));
  return kayitIzleri(db, ham.map((h, i) => ({ ...h, acanId: talepler[i]!.acanKisiId, acilis: h.acilis ?? talepler[i]!.olusturma })));
}
