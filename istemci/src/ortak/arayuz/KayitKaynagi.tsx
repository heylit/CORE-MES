import type { KayitKaynagi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { FiltreCipleri } from './FiltreCipleri.tsx';
import type { Sutun } from './Tablo.tsx';
import './kayit-kaynagi.css';

// 5050: kaydın nereden geldiği. Logo'dan alınan ya da Logo'da bekleyen kayıt her listede numaranın yanındaki "Kaynak" sütununda, kaydın
// içinde başlığın altında aynı işaretle durur. Logo'ya gidiş durumu ayrı bilgidir (LogoRozeti).
export const KAYNAK_ADI: Record<KayitKaynagi, string> = { logo: 'Logo\'dan', core: 'CORE' };

export function LogodanIsareti() {
  return <span className="tc-kaynak-logo" title="Kayıt Logo'dan geldi">{KAYNAK_ADI.logo}</span>;
}

// `kaynagi` null dönerse hücre boştur (kalem satırı, ön talep).
export function kaynakSutunu<S>(kaynagi: (s: S) => KayitKaynagi | null): Sutun<S> {
  return {
    anahtar: 'kaynak', baslik: 'Kaynak', kirilmaz: true, kartta: true,
    csv: (s) => { const k = kaynagi(s); return k === null ? '' : KAYNAK_ADI[k]; },
    hucre: (s) => { const k = kaynagi(s); return k === null ? null : k === 'logo' ? <LogodanIsareti /> : <span className="tc-kaynak-core">{KAYNAK_ADI.core}</span>; },
  };
}

const SECENEKLER = [{ deger: 'core', baslik: 'CORE\'da açılan' }, { deger: 'logo', baslik: 'Logo\'dan gelen' }] as const;
export const kaynakMi = (d: unknown): d is KayitKaynagi => d === 'core' || d === 'logo';
// Basılı çipe yeniden basmak süzgeci kaldırır. `dardaPencerede`: telefonda kart kipindeki tabloda Kaynak zaten "Süzgeç" penceresindedir; çip
// satırı yalnız basılıyken çizilir ki etkin süzgeç görünmez kalmasın.
export function KaynakSuzgeci({ secili, sec, dardaPencerede = false }: { secili: KayitKaynagi | ''; sec: (k: KayitKaynagi | '') => void; dardaPencerede?: boolean }) {
  return <div className="tc-kaynak-suzgec" data-darda-gizli={dardaPencerede && secili === '' ? '' : undefined}><FiltreCipleri<KayitKaynagi | ''> etiket="Kaynak" secenekler={SECENEKLER} secili={secili} sec={(k) => { sec(k === secili ? '' : k); }} /></div>;
}
