import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TelafiAcCevabi, TelafiAcYazimi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Bant, Dugme, DurumKutusu, FormHucre, FormIzgara, Girdi, IsaretKutusu, KayitHatasi, Rozet, useBildirim } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { kuruldakiMetni, telafiNedeni, useTelafiDurumu } from '../Telafi.tsx';
import { AltDugmeler, hataliAlanaGit } from './ortak.tsx';

interface Ozellikler { alt: HTMLElement | null; kapat: () => void; yenile?: (() => void) | undefined }

// Telafi kök emre açılır: partiden ya da koldan gelinse de kaynağı sunucu bulur, alan o emri yazar.
export function TelafiAlani({ emirId, ...o }: Ozellikler & { emirId: number }) {
  const d = useTelafiDurumu(emirId);
  if (d.data === undefined) return d.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(d.error, 'Telafi hesabı alınamadı.')} yenile={() => { void d.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
  const neden = telafiNedeni(d.data);
  return neden === null ? <TelafiFormu d={d.data} {...o} /> : <Bant ton="uyari" rol="note">{neden}</Bant>;
}

function TelafiFormu({ d, alt, kapat, yenile }: Ozellikler & { d: TelafiDurumuCevabi }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kok = useRef<HTMLDivElement>(null);
  const [adet, setAdet] = useState(d.onerilen > 0 ? String(d.onerilen) : '');
  const [teslim, setTeslim] = useState(d.teslim ?? '');
  const [fazlaOnay, setFazlaOnay] = useState(false);
  const [eksik, setEksik] = useState<string | null>(null);
  const komut = useKorumaliKomut<TelafiAcYazimi, TelafiAcCevabi>({
    gonder: (g, deneme) => api.post<TelafiAcCevabi>(`/adimli-emirler/${String(d.kaynak.id)}/telafi-ac`, g, deneme),
    onSuccess: async (c) => {
      bildir('tamam', `Telafi emri açıldı: ${c.emirNo}.`);
      kapat();
      yenile?.();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
  });
  const sayi = Number(adet);
  const gecerli = adet.trim() !== '' && Number.isInteger(sayi) && sayi >= 1;
  const fazla = gecerli && sayi > d.onerilen;
  // Sunucu önerilen adedi açılış anında yeniden sayar; arada başka telafi açıldıysa onay ister, kutu o zaman da görünür.
  const sunucuOnayIstedi = komut.error instanceof ApiHatasi && komut.error.govde.alan === 'fazlaOnay';
  const reddet = (metin: string) => { setEksik(metin); hataliAlanaGit(kok.current); };
  const onayla = () => {
    if (!gecerli) { reddet('Adet en az 1 olan tam sayı olmalı.'); return; }
    if ((fazla || sunucuOnayIstedi) && !fazlaOnay) { reddet('Önerilenden fazla adet için onay kutusunu işaretleyin.'); return; }
    setEksik(null);
    komut.mutate({ adet: sayi, teslim: teslim === '' ? null : teslim, fazlaOnay });
  };
  return (
    <div ref={kok} className="tc-isa-alan">
      <p className="tc-emir-not">{`${d.kaynak.emirNo} emrinde hurda ve redle (fason dönüşü dahil) eksik kalan adet için aynı ürün ve rotayla, bu emre bağlı yeni emir açılır; yeni hammadde kullanılır. Sipariş miktarı değişmez.`}</p>
      <p className="tc-emir-not">
        <Rozet ton="hata" gorunum="cizgi">{`Hurda ${String(d.hurda)}`}</Rozet>{' '}
        <Rozet ton="uyari" gorunum="cizgi">{`Red ${String(d.red)}`}</Rozet>{' '}
        {d.fazla > 0 && <><Rozet ton="pasif" gorunum="cizgi">{`Fazla üretilen ${String(d.fazla)}`}</Rozet>{' '}</>}
        <Rozet ton="pasif" gorunum="cizgi">{`Önceki telafi ${String(d.onceki)}`}</Rozet>
      </p>
      {d.kuruldaki > 0 && <p className="tc-emir-not">{`${kuruldakiMetni(d.kuruldaki)}. İmzalar tamamlanınca önerilen adede girer; karar geri dönerse açtığınız telafi emri kalır.`}</p>}
      <FormIzgara>
        <FormHucre genislik="yarim">
          <Girdi etiket="Adet" inputMode="numeric" value={adet} onChange={(e) => { setAdet(e.target.value); setFazlaOnay(false); setEksik(null); komut.reset(); }}
            hata={eksik ?? undefined}
            ipucu={fazla ? `Önerilenden (${String(d.onerilen)}) fazla; açmak için onay gerekir.` : `Önerilen ${String(d.onerilen)} (hurda + red${d.fazla > 0 ? ' − fazla üretilen' : ''} − önceki telafiler).`} />
        </FormHucre>
        <FormHucre genislik="yarim">
          <Girdi etiket="Teslim" type="date" value={teslim} onChange={(e) => { setTeslim(e.target.value); komut.reset(); }} ipucu="Kaynak emrin teslimi; değiştirilebilir." />
        </FormHucre>
      </FormIzgara>
      {(fazla || sunucuOnayIstedi) && (
        <IsaretKutusu etiket={`Önerilenden (${String(d.onerilen)}) fazla adetle açılacağını onaylıyorum`} checked={fazlaOnay}
          onChange={(e) => { setFazlaOnay(e.target.checked); setEksik(null); }} />
      )}
      <KayitHatasi ileti={komut.isError && !sunucuOnayIstedi ? hataIletisi(komut.error, 'Telafi emri açılamadı.') : null} />
      <AltDugmeler alt={alt}>
        <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="plus" yukleniyor={komut.isPending} onClick={onayla}>Telafi emrini aç</Dugme>
      </AltDugmeler>
    </div>
  );
}
