import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Rozet, Simge, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from './gorunum.ts';

// 4322 a, 4923: hurda ve redle eksik kalan adet için Telafi emri. Kural sunucudadır (kaynak kök emir, önerilen adet, engel);
// ekran yalnız sunucunun saydığını gösterir. Önerilenden fazlası "Uyarıyla geç"tir: onay kutusu işaretlenince açılır.
export const TELAFI_YETKISI = 'uretim-emirleri.emir-ac';
// Emir sayfasında iş açma penceresinin telafi seçili açıldığı adres; kaynak kök emri sunucu bulur (koldan ya da partiden gelinse de).
export const telafiAdresi = (emirId: number): string => `/uretim-emirleri/${String(emirId)}?islem=telafi`;

interface EmirOzu { id: number; durum: string; arsiv?: boolean; malzemeNo?: number | null }

function useIslemler(): readonly string[] {
  return (useOturum().data?.islemler ?? []) as readonly string[];
}

// Emir sayfasındaki satır, menü ve pencere aynı okumayı paylaşır.
export function useTelafiDurumu(emirId: number | undefined) {
  const islemler = useIslemler();
  const okur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  return useQuery({
    queryKey: anahtarlar.telafi(emirId ?? 0),
    queryFn: () => api.get<TelafiDurumuCevabi>(`/adimli-emirler/${String(emirId)}/telafi`),
    enabled: okur && emirId !== undefined,
  });
}
// Malzemesiz (eski) emirde kaynak yoktur, okunmaz.
const okunacak = (emir: EmirOzu | undefined): number | undefined => (emir?.malzemeNo == null ? undefined : emir.id);

// Hurda ve redle eksik kalıp telafisi açılmamış adet; okunamadıysa ya da yoksa 0.
export const useTelafiEksigi = (emir: EmirOzu | undefined): number => useTelafiDurumu(okunacak(emir)).data?.onerilen ?? 0;

// 4877: karar kurul imzasındayken adet hurdaya sayılmamıştır; telafi yine de açılabilir (onay kutusuyla).
export const kuruldakiMetni = (adet: number): string => `${String(adet)} adedin hurda ya da red kararı kurul imzasında`;

// Önerilen 0 iken neden: hurda hiç yok, fazla üretimle karşılandı ya da telafisi açıldı.
export function telafiGerekmez(d: Pick<TelafiDurumuCevabi, 'hurda' | 'red' | 'fazla' | 'onceki'>): string {
  if (d.hurda + d.red <= 0) return 'Telafi edilecek adet yok: üretimde yazılmış hurda ya da red yok.';
  const nasil = [d.fazla > 0 ? 'fazla üretimle' : null, d.onceki > 0 ? 'önceki telafiyle' : null].filter(Boolean).join(' ve ');
  return `Telafi edilecek adet yok: hurda ve red ${nasil} karşılandı.`;
}

// Telafi bu emirde neden açılmaz (rotasız, iptal, telafi edilecek adet yok); açılıyorsa null.
export const telafiNedeni = (d: TelafiDurumuCevabi): string | null => d.engel ?? (d.onerilen <= 0 && d.kuruldaki === 0 ? telafiGerekmez(d) : null);

// "İşlemler" menüsündeki "Telafi emri aç": emir açabilen kişide, iptal ve arşivde olmayan emirde. Açılamıyorsa madde pasiftir ve nedeni yazılıdır.
export function useTelafiOgesi(emir: EmirOzu | undefined, ac: () => void): MenuOgesi[] {
  const yazar = useIslemler().includes(TELAFI_YETKISI);
  const d = useTelafiDurumu(okunacak(emir));
  if (!yazar || emir === undefined || emir.durum === 'iptal' || emir.arsiv === true || d.data === undefined) return [];
  const neden = telafiNedeni(d.data);
  return [{
    anahtar: 'telafi', baslik: 'Telafi emri aç', simge: 'rotate',
    ...(neden === null ? {} : { pasif: true, pasifNedeni: neden }),
    sec: ac,
  }];
}

function gereksizNedeni(d: Pick<TelafiDurumuCevabi, 'fazla' | 'onceki'>, kayip: number): string {
  if (kayip === 0) return 'hurda ya da red kalmadı';
  if (d.fazla > 0 && d.onceki <= kayip) return 'eksik zaten üretildi';
  return `hurda ve red ${String(kayip)}${d.fazla > 0 ? `, fazla üretilen ${String(d.fazla)}` : ''}`;
}

// Kaynak emirde açılmış telafiler, telafi emrinde kaynağı. İkisi de yoksa satır yoktur.
export function TelafiBagi({ emir }: { emir: EmirOzu }) {
  const d = useTelafiDurumu(okunacak(emir)).data;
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
