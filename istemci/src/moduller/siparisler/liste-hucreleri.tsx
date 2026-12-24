import type { ReactNode } from 'react';
import { aramaEslesir, aramaMetni } from '#paylasilan/kayit-aramasi.ts';

// Sipariş ve teklif listesinin ortak hücreleri (5045).
interface Proje { id: number; kod: string; ad: string }
type Projeli = { proje?: Proje | null | undefined };

// Belgenin projesi başlıktakidir; başka projeye bağlı kalemi varsa sayısı altında yazar (hangisi olduğu kalem satırındadır).
const oburProjeler = (baslik: Proje | null | undefined, kalemler: readonly Projeli[]): number =>
  new Set(kalemler.flatMap((k) => (k.proje && k.proje.id !== baslik?.id ? [k.proje.id] : []))).size;

export const projeAdi = (p: Proje | null | undefined): string => (p ? `${p.kod} · ${p.ad}` : '');
// `gorunen`: satırda zaten yazan metinler (kendiliğinden açılan proje adını konudan ya da sipariş numarasından alır); ad bunlardan biriyse yalnız kod yazılır.
export function projeHucresi(p: Proje | null | undefined, kalemler: readonly Projeli[] = [], gorunen: readonly (string | null)[] = []): ReactNode {
  const obur = oburProjeler(p, kalemler);
  const kalemde = obur > 0 ? `${p ? '+' : ''}${String(obur)} proje kalemlerde` : null;
  if (!p) return kalemde === null ? '—' : <span className="tc-sp-soluk">{kalemde}</span>;
  if (gorunen.some((m) => m?.trim() === p.ad.trim())) {
    return <span className="tc-sp-ad" title={projeAdi(p)}><span>{p.kod}</span>{kalemde !== null && <span className="tc-sp-soluk tc-sp-tek-satir">{kalemde}</span>}</span>;
  }
  return (
    <span className="tc-sp-ad" title={projeAdi(p)}>
      <span className="tc-sp-tek-satir">{p.ad}</span>
      <span className="tc-sp-soluk tc-sp-tek-satir">{[p.kod, kalemde].filter(Boolean).join(' · ')}</span>
    </span>
  );
}

// Çok kalemli belge "3 kalem" yazar; arama bir kalemi yakaladıysa hangisi olduğu altında görünür, yoksa satırın neden geldiği anlaşılmaz.
// `aranan` sunucunun kalemde ayrı ayrı aradığı metinlerdir (kod ile ad tek metindir); proje ayrıca eklenir.
export interface AranirKalem { ad: string; aranan: readonly (readonly (string | null | undefined)[])[]; proje?: Proje | null | undefined }
export function kalemSayisiHucresi(ara: string, kalemler: readonly AranirKalem[]): ReactNode {
  if (kalemler.length === 0) return null;
  const sayi = `${String(kalemler.length)} kalem`;
  const aranan = aramaMetni(ara);
  const uyan = aranan === null ? undefined : kalemler.find((k) => [...k.aranan, [k.proje?.kod, k.proje?.ad]].some((m) => aramaEslesir(aranan, ...m)));
  if (uyan === undefined) return sayi;
  return <span className="tc-sp-ad"><span>{sayi}</span><span className="tc-sp-soluk tc-sp-eslesen" title={uyan.ad}>{`Eşleşen: ${uyan.ad}`}</span></span>;
}
