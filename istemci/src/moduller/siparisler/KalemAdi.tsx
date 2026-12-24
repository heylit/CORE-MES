import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';

// Teklif kaleminin tanımı; altında kalemde yazılan müşteri kodu ve açıklama.
export function KalemAdi({ s }: { s: TeklifAyrintiCevabi['satirlar'][number] }) {
  const ek = [s.musteriKodu ? `Müşteri kodu: ${s.musteriKodu}` : null, s.aciklama].filter(Boolean).join(' · ');
  return ek === '' ? s.tanim : <span className="tc-sp-ad"><span>{s.tanim}</span><span className="tc-sp-soluk">{ek}</span></span>;
}
