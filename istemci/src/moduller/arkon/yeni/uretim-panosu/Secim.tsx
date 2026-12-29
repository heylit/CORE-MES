import type { ReactNode } from 'react';
import { Dugme, Menu, type MenuOgesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { AZAMI_TOPLU_IS, type TopluIslem } from '../hazirlik/toplu.ts';
import type { Satir } from './kurallar.ts';
import { dalKutusu, secilemezNedeni, type SecimOzeti, type SecimYetkisi } from './secim.ts';
import { satirAdi } from './sutunlar.tsx';

interface SecimBaglami {
  secili: ReadonlySet<number>; secenek: ReadonlyMap<number, Satir>; altlar: ReadonlyMap<string, readonly Satir[]>; yetki: SecimYetkisi;
  isaretle: (isler: readonly number[], acik: boolean) => void; soyle: (metin: string) => void;
}
// Kutu satırın adının önünde durur: yana kayan tabloda adla birlikte sabit, telefon kartında başlıktadır. Dalın kutusu görünen
// işlerini birlikte seçer.
export const secimliSutunlar = (l: readonly Sutun<Satir>[], b: SecimBaglami): Sutun<Satir>[] =>
  l.map((s) => (s.anahtar !== 'ad' ? s : { ...s, csv: s.csv ?? false, hucre: (x: Satir) => <Secilen s={x} b={b}>{s.hucre(x)}</Secilen> }));

function Secilen({ s, b, children }: { s: Satir; b: SecimBaglami; children: ReactNode }) {
  const isler = (s.is !== null ? [s] : b.altlar.get(s.anahtar) ?? []).flatMap((x) => (b.secenek.has(x.is!.isEmriId) ? [x.is!.isEmriId] : []));
  const { hal, sayi } = dalKutusu(isler, b.secili);
  const neden = hal !== 'kapali' ? null : s.is === null ? 'Burada seçilebilir iş yok' : secilemezNedeni(s, b.yetki) ?? 'Bu iş seçilemez';
  return (
    <span className="tc-up-secilen">
      {/* Kapalı kutu da dokunulur: nedeni fare ipucusuz telefonda da okunsun. */}
      <label className="tc-up-sec" title={neden ?? undefined} onClick={(o) => o.stopPropagation()}>
        <input
          ref={(el) => { if (el !== null) el.indeterminate = hal === 'kismi'; }} type="checkbox" checked={hal === 'dolu'} aria-disabled={neden === null ? undefined : true}
          aria-label={s.is === null ? `${s.ust.kod}: görünen işleri seç` : `Seç: ${satirAdi(s)}`} onChange={() => { if (neden !== null) b.soyle(neden); else b.isaretle(isler, hal !== 'dolu'); }}
        />
      </label>
      <span className="tc-up-secilen-ad">{children}{s.is === null && sayi > 0 ? <small>{sayi} seçili</small> : null}</span>
    </span>
  );
}

const DOLDURMA: readonly { islem: TopluIslem; baslik: string; simge: MenuOgesi['simge'] & string }[] = [
  { islem: 'benzer', baslik: 'Benzer paketten al', simge: 'layers' }, { islem: 'km', baslik: 'Kalite Merkezi’nden doldur', simge: 'target' }, { islem: 'km-yenile', baslik: 'Kalite Merkezi’nden yenile', simge: 'rotate' },
];
export function SecimCubugu({ ozet: o, yetki, dar, suzulen, gonder, cek, doldur, bitir }: {
  ozet: SecimOzeti; yetki: SecimYetkisi; dar: boolean; suzulen: number; gonder: (l: readonly number[]) => void; cek: (l: readonly number[]) => void; doldur: (islem: TopluIslem, l: readonly number[]) => void; bitir: () => void;
}) {
  const fazla = o.fazla > 0;
  // Tek birincil işlem görünür: gönderilecek yoksa geri çek; gerisi menüdedir.
  const cekGorunur = o.gonder.length === 0 && o.cek.length > 0;
  const diger: MenuOgesi[] = [
    ...(o.cek.length > 0 && !cekGorunur ? [{ anahtar: 'cek', baslik: `${String(o.cek.length)} işi geri çek`, simge: 'rotate' as const, ton: 'tehlike' as const, sec: () => cek(o.cek) }] : []),
    ...(yetki.duzenle ? DOLDURMA.map((x): MenuOgesi => ({ anahtar: x.islem, baslik: x.baslik, simge: x.simge, sec: () => doldur(x.islem, o.taslak), ...(o.taslak.length > 0 ? {} : { pasif: true, pasifNedeni: 'Seçilenlerde taslak yok' }) })) : []),
  ];
  const bitirDugmesi = <Dugme simge="x" aria-label="Seçimi kaldır" title="Seçimi kaldır" onClick={bitir}>{dar ? undefined : 'Seçimi kaldır'}</Dugme>;
  return (
    <div className="tc-up-secim-cubugu" data-dar={dar ? '' : undefined} role="toolbar" aria-label="Seçilen işler">
      <span role="status">{fazla ? `En çok ${String(AZAMI_TOPLU_IS)} iş; ${String(o.fazla)} işi bırakın` : `${String(o.sayi)} iş seçili`}{suzulen === 0 ? null : <small>{suzulen} iş süzgeç dışında kaldı, seçimden çıktı</small>}</span>
      {/* Telefonda sayının yanında durur ki gönder düğmesiyle tek satıra sığsın. */}
      {dar ? bitirDugmesi : null}
      {o.gonder.length === 0 ? null : <Dugme tur="birincil" {...(dar ? {} : { simge: 'next' as const })} disabled={fazla} onClick={() => gonder(o.gonder)}>{o.gonder.length} işi gönder</Dugme>}
      {cekGorunur ? <Dugme tur="tehlike" simge="rotate" disabled={fazla} onClick={() => cek(o.cek)}>{o.cek.length} işi geri çek</Dugme> : null}
      {diger.length === 0 ? null : <Menu etiket="Seçilen işler için diğer işlemler" ipucu="Diğer işlemler" pasif={fazla} ogeler={diger} />}
      {dar ? null : bitirDugmesi}
    </div>
  );
}
