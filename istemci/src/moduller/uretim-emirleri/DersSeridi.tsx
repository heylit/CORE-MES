import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Ders, DersOnaylaGovdesi, DersSeridiCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { Bant, Dugme, IsaretKutusu } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { DERS_KATEGORI_ADI, useParcaOgrenilenleri } from './Ogrenilenler.tsx';

// 4320 D3: "uygulanmalı" not emri durdurmaz (Uyarıyla geç); okuyan "Okudum" der, kişi ve zaman izde kalır. Okunmayan not emir
// sayfasında uyarı olarak durur. Bilgi notları yalnız sayılır, ayrıntısı Kayıtlar sekmesinde, parçanın önceki emirlerindedir. D4: Üretim Terminali'nde aynı
// şerit iş emrinin OP'sine (ve OP'siz notlara) daralır; orada onay o işi üretenindir.
export const dersSeridiAnahtari = (emirId: number, isEmriId: number | null = null) => ['uretim-emirleri', 'ders-seridi', emirId, isEmriId] as const;
const seritAdresi = (emirId: number, isEmriId: number | null): string =>
  `/uretim-emirleri/${String(emirId)}${isEmriId === null ? '' : `/is-emirleri/${String(isEmriId)}`}`;

const dersBasligi = (d: Ders): string => `${DERS_KATEGORI_ADI[d.kategori]}${d.opNo === null ? '' : ` · OP ${String(d.opNo)}`}`;
const notSayisi = (n: number): string => `Önceki üretimden ${String(n)} not`;

async function dersleriOnayla(emirId: number, dersIdler: number[], isEmriId: number | null = null): Promise<DersSeridiCevabi> {
  const govde: DersOnaylaGovdesi = { dersIdler };
  return api.post<DersSeridiCevabi>(`${seritAdresi(emirId, isEmriId)}/ders-onayla`, govde, { istekKimligi: yeniIstekKimligi() });
}

export function EmirDersSeridi({ emirId, isEmriId = null, gecmisAc }: { emirId: number; isEmriId?: number | null; gecmisAc?: () => void }) {
  const istemci = useQueryClient();
  const seritSorgusu = useQuery({
    queryKey: dersSeridiAnahtari(emirId, isEmriId),
    queryFn: () => api.get<DersSeridiCevabi>(`${seritAdresi(emirId, isEmriId)}/ders-seridi`),
    retry: false,
  });
  const [mesgul, mesgulYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const veri = seritSorgusu.data;
  // Şerit okunamazsa emir sayfası onsuz çalışır; notlar Kayıtlar sekmesinde yine görünür.
  if (veri === undefined) return null;
  const toplam = veri.uygulanmali.length + veri.bilgiSayisi;
  if (toplam === 0) return null;
  const bekleyen = veri.uygulanmali.filter((d) => d.onay === null);
  const onayla = async () => {
    mesgulYaz(true); hataYaz(null);
    try {
      istemci.setQueryData(dersSeridiAnahtari(emirId, isEmriId), await dersleriOnayla(emirId, bekleyen.map((d) => d.id), isEmriId));
    } catch (h) {
      hataYaz(hataIletisi(h, 'Onay yazılamadı.'));
    } finally {
      mesgulYaz(false);
    }
  };
  return (
    <section aria-label="Önceki üretimden notlar">
      <Bant
        ton={bekleyen.length > 0 ? 'uyari' : 'bilgi'} baslik={notSayisi(toplam)}
        eylem={(
          <>
            {bekleyen.length > 0 && veri.onaylayabilir && (
              <Dugme tur="birincil" simge="check" yukleniyor={mesgul} onClick={() => { void onayla(); }}>Okudum, uygulanacak</Dugme>
            )}
            {gecmisAc !== undefined && <Dugme simge="clock" onClick={gecmisAc}>Önceki emirler</Dugme>}
          </>
        )}
      >
        {veri.uygulanmali.length > 0 && (
          <ul aria-label="Uygulanmalı notlar">
            {veri.uygulanmali.map((d) => (
              <li key={d.id}>
                <b>{dersBasligi(d)}:</b> {d.metin}{' '}
                <small>{d.onay === null ? '· Okunmadı' : `· Okudu: ${d.onay.kisi} · ${tarihSaatMetni(d.onay.zaman)}`}</small>
              </li>
            ))}
          </ul>
        )}
        {veri.bilgiSayisi > 0 && <p><small>{`${String(veri.bilgiSayisi)} bilgi notu emrin Kayıtlar sekmesinde, bu parçanın önceki emirlerinde.`}</small></p>}
        {hata !== null && <p role="alert">{hata}</p>}
      </Bant>
    </section>
  );
}

// Emir açma formu için: seçilen ürünün uygulanmalı notları işaretlenir, emir açılınca işaretliler o emrin onayı olarak yazılır.
export function useAcilisDersleri(malzemeNo: number | null) {
  const sorgu = useParcaOgrenilenleri(malzemeNo);
  const [secili, seciliYaz] = useState<ReadonlySet<number>>(new Set());
  const dersler = sorgu.data?.malzemeNo === malzemeNo ? sorgu.data.dersler : [];
  const uygulanmali = dersler.filter((d) => d.etki === 'uygulanmali');
  const degistir = (id: number, isaretli: boolean) => {
    seciliYaz((s) => { const y = new Set(s); if (isaretli) y.add(id); else y.delete(id); return y; });
  };
  // İşaretli not yoksa istek atılmaz. Yazılamazsa emir açılmış kalır; notlar emir sayfasında okunmamış görünür.
  const onayla = async (emirId: number): Promise<boolean> => {
    const idler = uygulanmali.filter((d) => secili.has(d.id)).map((d) => d.id);
    if (idler.length === 0) return true;
    try { await dersleriOnayla(emirId, idler); return true; } catch { return false; }
  };
  return { uygulanmali, bilgiSayisi: dersler.length - uygulanmali.length, secili, degistir, onayla };
}
export type AcilisDersleri = ReturnType<typeof useAcilisDersleri>;

export function AcilisDersSeridi({ dersler }: { dersler: AcilisDersleri }) {
  const { uygulanmali, bilgiSayisi, secili, degistir } = dersler;
  const toplam = uygulanmali.length + bilgiSayisi;
  if (toplam === 0) return null;
  const eksik = uygulanmali.filter((d) => !secili.has(d.id)).length;
  return (
    <section aria-label="Önceki üretimden notlar">
      <Bant ton={eksik > 0 ? 'uyari' : 'bilgi'} baslik={notSayisi(toplam)}>
        {uygulanmali.length > 0 && <p>Okuduğunuz notu işaretleyin; işaretli not açılan emirde okundu olarak yazılır.</p>}
        {/* Not metni ayrı satırda, kutu kısa etiketle altında: uzun etiket telefonda kutuyu metnin ortasına itiyordu (Arayüz D3). */}
        {uygulanmali.map((d) => (
          <div key={d.id}>
            <p><b>{dersBasligi(d)}:</b> {d.metin}</p>
            <IsaretKutusu etiket="Okudum, uygulanacak" aria-label={`Okudum: ${dersBasligi(d)}: ${d.metin}`} checked={secili.has(d.id)}
              onChange={(o) => { degistir(d.id, o.target.checked); }} />
          </div>
        ))}
        {eksik > 0 && <p><small>İşaretlenmeyen not emri durdurmaz; emir sayfasında okunmamış uyarısı olarak kalır.</small></p>}
        {bilgiSayisi > 0 && <p><small>{`${String(bilgiSayisi)} bilgi notu emrin Kayıtlar sekmesinde, bu parçanın önceki emirlerinde.`}</small></p>}
      </Bant>
    </section>
  );
}
