import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FirmaCevabi, LogoCariCevabi, LogoCariSatiri, LogoyaBaglaGovdesi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Dugme, OnayPenceresi, useBildirim, type FirmaLogoCariEylemOzellikleri } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useTekGonderim } from '../../ortak/veri/korumali-komut.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { AlmaPenceresi as Alma } from './FirmaLogoParcalari.tsx';
import { ESLESME_NEDENI } from './LogoCariArama.tsx';
import { cevabiYaz } from './yazma.ts';
import './musteri-tedarikci.css';

// 4552: Logo'dan gelen belgede CORE'da olmayan cari (tedarikçi ya da müşteri) satırdan alınır ya da CORE'daki eşine bağlanır.
// Uçlar firma kartındakilerdir: cari Logo'dan koduyla okunur (aynı kişinin bu okuması alma ve bağlamada kullanılır), "CORE'a al" firma
// formunu Logo bilgileriyle açar, "Eşleştir" kod, vergi no ya da Logo kaydıyla bulunan CORE firmasına bağlar. Yalnız musteri-tedarikci.yaz.
async function cariOku(kod: string): Promise<LogoCariSatiri> {
  const c = await api.get<LogoCariCevabi>(`/musteri-tedarikci/logo-cari?${new URLSearchParams({ kod }).toString()}`);
  if (c.durum !== 'tamam') throw new Error(c.ileti ?? 'Logo\'ya ulaşılamadı.');
  if (c.cari === null) throw new Error(`Logo'da ${kod} kodlu cari bulunamadı.`);
  if (c.cari.alinamaz !== null) throw new Error(c.cari.alinamaz);
  return c.cari;
}

export const CARI_ILETILERI = {
  esiYok: (kod: string) => `CORE'da Logo cari ${kod} ile aynı kod ya da vergi no taşıyan firma yok; "CORE'a al" ile açın.`,
  coredaVar: (ad: string) => `CORE'da ${ad} firması var; "Eşleştir" ile bağlayın.`,
  baglanamaz: (ad: string) => `CORE'daki ${ad} başka bir Logo carisine bağlı; bağlanamaz.`,
} as const;

export function LogoCariEylemleri({ kod, tur, bitti }: FirmaLogoCariEylemOzellikleri) {
  const yazar = useYetki().var('musteri-tedarikci.yaz');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [hazirlanan, hazirlananYaz] = useState<'al' | 'eslestir' | null>(null);
  const [alinan, alinanYaz] = useState<LogoCariSatiri | null>(null);
  const [eslenen, eslenenYaz] = useState<LogoCariSatiri | null>(null);
  const bagla = useTekGonderim({
    mutationFn: (o: { firmaId: number; govde: LogoyaBaglaGovdesi }) => api.post<FirmaCevabi>(`/musteri-tedarikci/firmalar/${String(o.firmaId)}/logo-bagla`, o.govde),
    onSuccess: (c) => {
      cevabiYaz(istemci, c);
      eslenenYaz(null);
      bildir('tamam', `${c.firma.ad} Logo carisi ${kod} ile eşleşti.`);
      bitti?.({ id: c.firma.id, kod: c.firma.kod, ad: c.firma.ad });
    },
    onError: (e) => bildir('hata', hataIletisi(e, 'Eşleştirilemedi')),
  });
  if (!yazar) return null;
  const hazirla = async (ne: 'al' | 'eslestir') => {
    hazirlananYaz(ne);
    try {
      const c = await cariOku(kod);
      const e = c.eslesme;
      if (ne === 'al') {
        if (e === null) alinanYaz(c);
        else bildir('uyari', CARI_ILETILERI.coredaVar(e.kod ?? e.ad));
      } else if (e === null) bildir('uyari', CARI_ILETILERI.esiYok(kod));
      else if (!e.baglanabilir) bildir('hata', CARI_ILETILERI.baglanamaz(e.kod ?? e.ad));
      else eslenenYaz(c);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Logo carisi okunamadı'));
    } finally {
      hazirlananYaz(null);
    }
  };
  const e = eslenen?.eslesme ?? null;
  return (
    <span className="tc-mt-cari-eylem">
      <Dugme simge="download" aria-label={`Cari ${kod} CORE'a al`} yukleniyor={hazirlanan === 'al'} disabled={hazirlanan !== null}
        onClick={(o) => { o.stopPropagation(); void hazirla('al'); }}>Firmayı CORE'a al</Dugme>
      <Dugme simge="target" aria-label={`Cari ${kod} eşleştir`} yukleniyor={hazirlanan === 'eslestir'} disabled={hazirlanan !== null}
        onClick={(o) => { o.stopPropagation(); void hazirla('eslestir'); }}>Eşleştir</Dugme>
      {alinan && (
        <Alma secenek={{ logoKayitNo: alinan.logoKayitNo, kod: alinan.kod, ad: alinan.ad ?? alinan.kod, kaynak: alinan }} tur={tur}
          kapat={() => alinanYaz(null)} alindi={(f) => { alinanYaz(null); bitti?.(f); }} />
      )}
      <OnayPenceresi
        acik={eslenen !== null && e !== null}
        baslik="Logo carisini eşleştir"
        onayMetni="Eşleştir"
        yukleniyor={bagla.isPending}
        vazgec={() => eslenenYaz(null)}
        onayla={() => { if (eslenen !== null && e !== null) bagla.mutate({ firmaId: e.firmaId, govde: { logoKodu: eslenen.kod, surum: e.surum } }); }}
      >
        <p>{`Logo cari ${eslenen?.kod ?? ''} (${eslenen?.ad ?? '—'}) CORE'daki ${e?.ad ?? ''}${e?.kod ? ` (${e.kod})` : ''} firmasına bağlanır.`}</p>
        {e !== null && <p>{`Neden: ${ESLESME_NEDENI[e.neden]}. Bağlama yalnız Logo alanlarını yazar; firma kodu Logo koduna döner.`}</p>}
      </OnayPenceresi>
    </span>
  );
}
