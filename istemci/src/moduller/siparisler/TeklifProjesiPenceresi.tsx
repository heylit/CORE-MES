import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TeklifAyrintiCevabi, TeklifProjeSecenegi, TeklifProjeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { Dugme, Girdi, KayitHatasi, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { surumCakismasiMi } from './yazma.ts';

const secimler = (t: TeklifAyrintiCevabi) => {
  const baslikId = t.proje?.id ?? null;
  return {
    proje: baslikId === null ? '' : String(baslikId), ad: '',
    kalemler: Object.fromEntries(t.satirlar.map((s) => [s.id, s.proje === null || s.proje === undefined || s.proje.id === baslikId ? '' : String(s.proje.id)])) as Record<number, string>,
  };
};
const projeMetni = (p: TeklifProjeSecenegi): string => `${p.kod} · ${p.ad}`;

// 4612 a: teklifin ve kalemlerinin projesi siparişe dönene kadar buradan değişir; seçenekler müşterinin açık projeleridir.
// Kalemde "Teklifin projesi" seçilirse kalem başlıkla aynı projeye geçer.
export function TeklifProjesiPenceresi({ teklif, acik, kapat }: { teklif: TeklifAyrintiCevabi; acik: boolean; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // Teklifin başka yeri değişirse seçilen proje durur; projesi ya da kalemleri değiştiyse üstüne yazılmaz.
  const { kayit: t, yeni, al } = useAcilisParcasi(teklif, (x) => [x.proje?.id, x.satirlar.map((s) => [s.id, s.proje?.id])]);
  const [{ proje, ad, kalemler }, secimYaz] = useState(() => secimler(t));
  const [hata, hataYaz] = useState<string | null>(null);
  const secenekler = useQuery({
    queryKey: anahtarlar.teklifProjeSecenekleri(t.firmaId),
    queryFn: () => api.get<TeklifProjeSecenekleriCevabi>(`/siparisler/teklifler/proje-secenekleri?firmaId=${String(t.firmaId)}`),
    enabled: acik,
  });
  const liste = [...(secenekler.data?.projeler ?? [])];
  for (const p of [t.proje, ...t.satirlar.map((s) => s.proje)]) if (p !== null && p !== undefined && !liste.some((x) => x.id === p.id)) liste.unshift(p);
  const projeler = liste.map((p) => ({ deger: String(p.id), baslik: projeMetni(p) }));

  const kaydet = useMutation({
    mutationFn: () => api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(t.id)}/proje`, {
      surum: t.surum,
      projeId: Number(proje),
      projeAdi: ad.trim() === '' ? null : ad.trim(),
      satirlar: t.satirlar.map((s) => ({ satirId: s.id, projeId: Number((kalemler[s.id] ?? '') === '' ? proje : kalemler[s.id]) })),
    }),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.teklif(t.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifListeleri });
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifProjeleri });
      bildir('tamam', 'Teklifin projesi güncellendi.');
      kapat();
    },
    onError: (h) => {
      hataYaz(hataIletisi(h, 'Proje değiştirilemedi.'));
      if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.teklif(t.id) });
    },
  });

  return (
    <Pencere
      acik={acik}
      kapat={kapat}
      baslik="Teklifin projesi"
      alt={(
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={proje === ''} yukleniyor={kaydet.isPending} onClick={() => { hataYaz(null); kaydet.mutate(); }}>Kaydet</Dugme>
        </>
      )}
    >
      <div className="tc-sp-yigin">
        <Secim etiket="Proje" required bosSecenek="Seçin" secenekler={projeler} value={proje} onChange={(o) => secimYaz((x) => ({ ...x, proje: o.target.value }))} />
        <Girdi etiket="Proje adı" autoComplete="off" maxLength={200} placeholder="Boşsa ad değişmez" value={ad} onChange={(o) => secimYaz((x) => ({ ...x, ad: o.target.value }))} />
        {t.satirlar.length > 1 && t.satirlar.map((s, i) => (
          <Secim
            key={s.id}
            etiket={`Kalem ${String(i + 1)} · ${s.tanim}`}
            bosSecenek="Teklifin projesi"
            secenekler={projeler}
            value={kalemler[s.id] ?? ''}
            onChange={(o) => secimYaz((x) => ({ ...x, kalemler: { ...x.kalemler, [s.id]: o.target.value } }))}
          />
        ))}
        <p className="tc-sp-ipucu">Siparişe dönen teklifin projesi siparişin kalemlerinden değişir. Yeni proje teklif kaydında açılır; burada var olan proje seçilir.</p>
        <KayitHatasi ileti={hata} yazilanDurur yenile={yeni ? () => { al(yeni); secimYaz(secimler(yeni)); hataYaz(null); } : undefined} />
      </div>
    </Pencere>
  );
}
