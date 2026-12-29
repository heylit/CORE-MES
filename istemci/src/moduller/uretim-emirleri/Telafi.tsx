import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { TelafiAcCevabi, TelafiAcYazimi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Girdi, IsaretKutusu, OnayPenceresi, Rozet, Simge, useBildirim, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from './gorunum.ts';

// 4322 a, 4923: hurda ve redle eksik kalan adet için Telafi emri. Kural sunucudadır (kaynak kök emir, önerilen adet, engel);
// ekran yalnız sunucunun saydığını gösterir. Önerilenden fazlası "Uyarıyla geç"tir: onay kutusu işaretlenince açılır.
export const TELAFI_YETKISI = 'uretim-emirleri.emir-ac';
// Emir sayfasında telafi penceresi açık adres; kaynak kök emri sunucu bulur (koldan ya da partiden gelinse de).
export const telafiAdresi = (emirId: number): string => `/uretim-emirleri/${String(emirId)}?islem=telafi`;

interface EmirOzu { id: number; durum: string; arsiv?: boolean; malzemeNo?: number | null }

function useIslemler(): readonly string[] {
  return (useOturum().data?.islemler ?? []) as readonly string[];
}

// Emir sayfasındaki satır, menü ve pencere aynı okumayı paylaşır. Malzemesiz (eski) emirde kaynak yoktur, okunmaz.
function useTelafiDurumu(emir: EmirOzu | undefined) {
  const islemler = useIslemler();
  const okur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  return useQuery({
    queryKey: anahtarlar.telafi(emir?.id ?? 0),
    queryFn: () => api.get<TelafiDurumuCevabi>(`/adimli-emirler/${String(emir?.id)}/telafi`),
    enabled: okur && emir !== undefined && emir.malzemeNo != null,
  });
}

// Hurda ve redle eksik kalıp telafisi açılmamış adet; okunamadıysa ya da yoksa 0.
export const useTelafiEksigi = (emir: EmirOzu | undefined): number => useTelafiDurumu(emir).data?.onerilen ?? 0;

// 4877: karar kurul imzasındayken adet hurdaya sayılmamıştır; telafi yine de açılabilir (onay kutusuyla).
export const kuruldakiMetni = (adet: number): string => `${String(adet)} adedin hurda ya da red kararı kurul imzasında`;

// Önerilen 0 iken neden: hurda hiç yok, fazla üretimle karşılandı ya da telafisi açıldı.
export function telafiGerekmez(d: Pick<TelafiDurumuCevabi, 'hurda' | 'red' | 'fazla' | 'onceki'>): string {
  if (d.hurda + d.red <= 0) return 'Telafi edilecek adet yok: üretimde yazılmış hurda ya da red yok.';
  const nasil = [d.fazla > 0 ? 'fazla üretimle' : null, d.onceki > 0 ? 'önceki telafiyle' : null].filter(Boolean).join(' ve ');
  return `Telafi edilecek adet yok: hurda ve red ${nasil} karşılandı.`;
}

// "İşlemler" menüsündeki "Telafi emri aç": emir açabilen kişide, iptal ve arşivde olmayan emirde. Açılamıyorsa (rotasız) ya da
// telafi edilecek adet yoksa madde pasiftir ve nedeni yazılıdır.
export function useTelafiOgesi(emir: EmirOzu | undefined): MenuOgesi[] {
  const yazar = useIslemler().includes(TELAFI_YETKISI);
  const d = useTelafiDurumu(emir);
  const [, yaz] = useSearchParams();
  if (!yazar || emir === undefined || emir.durum === 'iptal' || emir.arsiv === true || d.data === undefined) return [];
  const neden = d.data.engel ?? (d.data.onerilen <= 0 && d.data.kuruldaki === 0 ? telafiGerekmez(d.data) : null);
  return [{
    anahtar: 'telafi', baslik: 'Telafi emri aç', simge: 'plus',
    ...(neden === null ? {} : { pasif: true, pasifNedeni: neden }),
    sec: () => { yaz((a) => { const n = new URLSearchParams(a); n.set('islem', 'telafi'); return n; }, { replace: true }); },
  }];
}

function gereksizNedeni(d: Pick<TelafiDurumuCevabi, 'fazla' | 'onceki'>, kayip: number): string {
  if (kayip === 0) return 'hurda ya da red kalmadı';
  if (d.fazla > 0 && d.onceki <= kayip) return 'eksik zaten üretildi';
  return `hurda ve red ${String(kayip)}${d.fazla > 0 ? `, fazla üretilen ${String(d.fazla)}` : ''}`;
}

// Kaynak emirde açılmış telafiler, telafi emrinde kaynağı. İkisi de yoksa satır yoktur.
export function TelafiBagi({ emir }: { emir: EmirOzu }) {
  const d = useTelafiDurumu(emir).data;
  if (d === undefined || (d.telafiKaynagi === null && d.telafiler.length === 0 && d.kuruldaki === 0)) return null;
  // Telafi açıldıktan sonra hurda düzeltilir ya da emir fazla üretimle biterse telafinin bir bölümü gereksiz kalır; emir kendiliğinden küçülmez.
  const kayip = Math.max(0, d.hurda + d.red);
  const asan = d.onceki - Math.max(0, kayip - d.fazla);
  const baglanti = (x: { id: number; emirNo: string }) => <Link to={`/uretim-emirleri/${String(x.id)}`} className="tc-emir-kod">{x.emirNo}</Link>;
  return (
    <p className="tc-emir-teslim-bagi" aria-label="Telafi bağı">
      <Simge ad="rotate" />
      {d.telafiKaynagi !== null && <span>Telafi emri, kaynağı {baglanti(d.telafiKaynagi)}</span>}
      {d.telafiler.length > 0 && (
        <span>
          {d.kaynak.id === emir.id ? 'Telafi emirleri: ' : <>Ana emir {baglanti(d.kaynak)} telafileri: </>}
          {d.telafiler.map((t, i) => (
            <span key={t.id}>
              {i > 0 && ', '}
              {baglanti(t)} {`${String(t.adet)} adet`}
              {t.durum === 'iptal' && <> <Rozet ton="pasif" gorunum="cizgi">İptal</Rozet></>}
            </span>
          ))}
          {asan > 0 && <> <Rozet ton="uyari" gorunum="cizgi">{`Telafinin ${String(asan)} adedi gereksiz: ${gereksizNedeni(d, kayip)}`}</Rozet></>}
        </span>
      )}
      {d.kuruldaki > 0 && <Rozet ton="uyari" gorunum="cizgi">{kuruldakiMetni(d.kuruldaki)}</Rozet>}
    </p>
  );
}

export function TelafiPenceresi({ emir }: { emir: EmirOzu }) {
  const [adres, yaz] = useSearchParams();
  const acik = adres.get('islem') === 'telafi';
  const d = useTelafiDurumu(emir).data;
  if (!acik || d === undefined) return null;
  return <TelafiFormu d={d} kapat={() => { yaz((a) => { const n = new URLSearchParams(a); n.delete('islem'); return n; }, { replace: true }); }} />;
}

function TelafiFormu({ d, kapat }: { d: TelafiDurumuCevabi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [adet, setAdet] = useState(d.onerilen > 0 ? String(d.onerilen) : '');
  const [teslim, setTeslim] = useState(d.teslim ?? '');
  const [fazlaOnay, setFazlaOnay] = useState(false);
  const [eksik, setEksik] = useState<string | null>(null);
  const komut = useMutation({
    mutationFn: (g: TelafiAcYazimi) => api.post<TelafiAcCevabi>(`/adimli-emirler/${String(d.kaynak.id)}/telafi-ac`, g, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async (c) => {
      bildir('tamam', `Telafi emri açıldı: ${c.emirNo}.`);
      kapat();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
  });
  const sayi = Number(adet);
  const gecerli = adet.trim() !== '' && Number.isInteger(sayi) && sayi >= 1;
  const fazla = gecerli && sayi > d.onerilen;
  // Sunucu önerilen adedi açılış anında yeniden sayar; arada başka telafi açıldıysa onay ister, kutu o zaman da görünür.
  const sunucuOnayIstedi = komut.error instanceof ApiHatasi && komut.error.govde.alan === 'fazlaOnay';
  const onayla = () => {
    if (!gecerli) { setEksik('Adet en az 1 olan tam sayı olmalı.'); return; }
    if ((fazla || sunucuOnayIstedi) && !fazlaOnay) { setEksik('Önerilenden fazla adet için onay kutusunu işaretleyin.'); return; }
    setEksik(null);
    komut.mutate({ adet: sayi, teslim: teslim === '' ? null : teslim, fazlaOnay });
  };
  return (
    <OnayPenceresi acik baslik={`${d.kaynak.emirNo} için telafi emri`} onayMetni="Telafi emrini aç" yukleniyor={komut.isPending} vazgec={kapat} onayla={onayla}>
      <div className="tc-fpencere-form">
        <p className="tc-emir-not">Hurda ve redle (fason dönüşü dahil) eksik kalan adet için aynı ürün ve rotayla yeni emir açılır; emir türü Telafi, kaynağı bu emir. Sipariş miktarı değişmez.</p>
        <p className="tc-emir-not">
          <Rozet ton="hata" gorunum="cizgi">{`Hurda ${String(d.hurda)}`}</Rozet>{' '}
          <Rozet ton="uyari" gorunum="cizgi">{`Red ${String(d.red)}`}</Rozet>{' '}
          {d.fazla > 0 && <><Rozet ton="pasif" gorunum="cizgi">{`Fazla üretilen ${String(d.fazla)}`}</Rozet>{' '}</>}
          <Rozet ton="pasif" gorunum="cizgi">{`Önceki telafi ${String(d.onceki)}`}</Rozet>
        </p>
        {d.kuruldaki > 0 && <p className="tc-emir-not">{`${kuruldakiMetni(d.kuruldaki)}. İmzalar tamamlanınca önerilen adede girer; karar geri dönerse açtığınız telafi emri kalır.`}</p>}
        <Girdi etiket="Adet" inputMode="numeric" value={adet} onChange={(e) => { setAdet(e.target.value); setFazlaOnay(false); }}
          hata={eksik ?? undefined}
          ipucu={fazla ? `Önerilenden (${String(d.onerilen)}) fazla; açmak için onay gerekir.` : `Önerilen ${String(d.onerilen)} (hurda + red${d.fazla > 0 ? ' − fazla üretilen' : ''} − önceki telafiler).`} />
        {(fazla || sunucuOnayIstedi) && (
          <IsaretKutusu etiket={`Önerilenden (${String(d.onerilen)}) fazla adetle açılacağını onaylıyorum`} checked={fazlaOnay}
            onChange={(e) => { setFazlaOnay(e.target.checked); }} />
        )}
        <Girdi etiket="Teslim" type="date" value={teslim} onChange={(e) => { setTeslim(e.target.value); }} ipucu="Kaynak emrin teslimi; değiştirilebilir." />
        {komut.isError && !sunucuOnayIstedi && <p className="tc-emir-hurda" role="alert">{hataIletisi(komut.error, 'Telafi emri açılamadı.')}</p>}
      </div>
    </OnayPenceresi>
  );
}
