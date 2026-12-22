import type { Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import type { ArkonDeposu } from '../veri/depo.ts';
import { geriCekilebilir, topluGeriCekilebilir } from './kurallar.ts';

// "Operatörden geri çek" yazması: Hazırlık ve Üretim tablosu (4714) aynı işlevi çağırır. Yetkiyi çağıran sorar, sunucu da denetler.
export interface GeriCekmeSonucu { cekilen: Pkg[]; hata: number; atlanan: number }

// `yalnizBaslamamis`: bu arada başlayan iş atlanır (toplu çekme ve tablodaki çekme). `acikKopya`: ekranda düzenlenen paketin kopyası;
// verilirse sunucudaki yerine o yazılır ki kaydedilmemiş alan kaybolmasın.
export async function paketleriGeriCek(depo: ArkonDeposu, l: readonly Pkg[], yalnizBaslamamis: boolean, acikKopya: (id: string) => Pkg | null = () => null): Promise<GeriCekmeSonucu> {
  const s: GeriCekmeSonucu = { cekilen: [], hata: 0, atlanan: 0 };
  for (const x of l.filter(geriCekilebilir)) {
    const taze = ((await depo.DB.get('pkgs', x.id).catch(() => undefined)) as Pkg | undefined) ?? x;
    const r = (await depo.DB.get('results', x.id).catch(() => undefined)) as Result | undefined;
    if (!geriCekilebilir(taze) || (yalnizBaslamamis && !topluGeriCekilebilir(taze, r))) { s.atlanan++; continue; }
    const g: Pkg = { ...(acikKopya(x.id) ?? taze), status: 'draft', dirty: true };
    try { await depo.DB.put('pkgs', g); } catch { s.hata++; continue; }
    depo.Bus.send({ type: 'pkg-removed', id: g.id });
    s.cekilen.push(g);
  }
  return s;
}
export function geriCekMetni(istenen: number, s: GeriCekmeSonucu): string {
  const n = s.cekilen.length;
  return (istenen === 1 && n === 1 ? 'Operatörden geri çekildi' : `${String(n)} iş geri çekildi`)
    + (s.atlanan ? ` · ${String(s.atlanan)} iş bu arada başladığı için atlandı` : '') + (s.hata ? ` · ${String(s.hata)} iş çekilemedi, sayfayı yenileyip tekrar dene` : '');
}
